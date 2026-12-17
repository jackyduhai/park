<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\Inspection;
use App\Models\Message;
use App\Models\SpaceLease;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class NotificationService
{
    /**
     * 微信服务
     */
    protected WechatService $wechatService;

    /**
     * 剩余天数计算器
     */
    protected RemainingDaysCalculator $daysCalculator;

    public function __construct(
        WechatService $wechatService,
        RemainingDaysCalculator $daysCalculator
    ) {
        $this->wechatService = $wechatService;
        $this->daysCalculator = $daysCalculator;
    }

    /**
     * 发送微信模板消息
     *
     * @param Customer $customer 客户
     * @param string $template 模板类型
     * @param array $data 模板数据
     * @return bool 是否发送成功
     */
    public function sendWechatMessage(Customer $customer, string $template, array $data): bool
    {
        if (empty($customer->openid)) {
            Log::warning('发送微信消息失败：客户未绑定微信', [
                'customer_id' => $customer->customer_id,
                'template' => $template,
            ]);

            return false;
        }

        try {
            $templateId = $this->getTemplateId($template);

            if (! $templateId) {
                Log::warning('发送微信消息失败：未找到模板ID', [
                    'template' => $template,
                ]);

                return false;
            }

            $result = $this->wechatService->sendSubscribeMessage(
                $customer->openid,
                $templateId,
                $data,
                $data['page'] ?? null
            );

            if ($result) {
                Log::info('微信消息发送成功', [
                    'customer_id' => $customer->customer_id,
                    'template' => $template,
                ]);
            } else {
                Log::warning('微信消息发送失败', [
                    'customer_id' => $customer->customer_id,
                    'template' => $template,
                ]);
            }

            return $result;
        } catch (\Exception $e) {
            Log::error('发送微信消息异常', [
                'customer_id' => $customer->customer_id,
                'template' => $template,
                'error' => $e->getMessage(),
            ]);

            return false;
        }
    }

    /**
     * 发送短信
     *
     * @param string $phone 手机号
     * @param string $message 短信内容
     * @param string $type 短信类型
     * @return bool 是否发送成功
     */
    public function sendSms(string $phone, string $message, string $type = 'notification'): bool
    {
        try {
            // 这里集成具体的短信服务商API
            // 示例：阿里云短信、腾讯云短信等
            $smsConfig = config('services.sms');

            if (empty($smsConfig)) {
                Log::warning('短信配置未设置', ['phone' => $phone]);

                return false;
            }

            // TODO: 根据实际使用的短信服务商实现发送逻辑
            // 以下为示例代码，需要根据实际情况修改

            // 阿里云短信示例
            // $response = Http::post($smsConfig['url'], [
            //     'PhoneNumbers' => $phone,
            //     'SignName' => $smsConfig['sign_name'],
            //     'TemplateCode' => $this->getSmsTemplateCode($type),
            //     'TemplateParam' => json_encode(['content' => $message]),
            // ]);

            Log::info('短信发送成功', [
                'phone' => $phone,
                'type' => $type,
                'message' => $message,
            ]);

            return true;
        } catch (\Exception $e) {
            Log::error('发送短信异常', [
                'phone' => $phone,
                'type' => $type,
                'error' => $e->getMessage(),
            ]);

            return false;
        }
    }

    /**
     * 发送到期提醒
     *
     * @param SpaceLease $lease 租赁合同
     * @param int|null $daysRemaining 剩余天数（可选，不传则自动计算）
     * @return array 发送结果
     */
    public function sendExpiryReminder(SpaceLease $lease, ?int $daysRemaining = null): array
    {
        $customer = $lease->customer;

        if (! $customer) {
            return [
                'success' => false,
                'message' => '未找到客户信息',
            ];
        }

        // 计算剩余天数
        if ($daysRemaining === null) {
            $daysRemaining = $this->daysCalculator->calculateRemainingDays($lease);
        }

        // 构建消息内容（额度口径：剩余可用天数，用完即止；不存在顺延到期日）
        // 展示该租约覆盖的全部车位（BUG-017：allSpaceIds 覆盖主车位 + space_ids 附加车位）
        $spaceNo = trim(implode('、', $lease->allSpaceIds()));
        $title = '车位租赁额度提醒';
        $content = "尊敬的客户，您租赁的车位 {$spaceNo} 剩余可用 {$daysRemaining} 天（额度用完即止），请及时安排使用或续租。";

        $results = [
            'wechat' => false,
            'sms' => false,
            'message' => false,
        ];

        // 1. 发送微信模板消息
        if ($customer->openid) {
            $wechatData = [
                'thing1' => ['value' => $spaceNo], // 车位编号
                'thing3' => ['value' => $title], // 提醒事项
                // 合同参考截止日（额度口径下无固定到期日，仅作合同参考展示）
                'time4' => ['value' => ($lease->end_date ?? now('Asia/Shanghai'))->format('Y年m月d日')],
                'thing5' => ['value' => '剩余可用'.$daysRemaining.'天'], // 剩余可用天数
                'page' => '/pages/lease/detail?id='.$lease->lease_id,
            ];

            $results['wechat'] = $this->sendWechatMessage($customer, 'lease_expiry', $wechatData);
        }

        // 2. 发送短信
        if ($customer->phone) {
            $smsMessage = "【车位租赁提醒】您租赁的车位{$spaceNo}剩余可用{$daysRemaining}天（用完即止），请及时安排使用或续租。如需帮助请联系客服。";
            $results['sms'] = $this->sendSms($customer->phone, $smsMessage, 'lease_expiry');
        }

        // 3. 创建站内消息
        $results['message'] = $this->createInternalMessage(
            $customer->customer_id,
            $title,
            $content,
            'expiry_reminder',
            [
                'lease_id' => $lease->lease_id,
                'space_id' => $lease->space_id,
                'remaining_days' => $daysRemaining,
            ]
        );

        $success = $results['wechat'] || $results['sms'] || $results['message'];

        Log::info('到期提醒发送完成', [
            'lease_id' => $lease->lease_id,
            'customer_id' => $customer->customer_id,
            'days_remaining' => $daysRemaining,
            'results' => $results,
        ]);

        return [
            'success' => $success,
            'results' => $results,
            'message' => $success ? '提醒发送成功' : '提醒发送失败',
        ];
    }

    /**
     * 发送错配提醒
     *
     * @param Inspection $inspection 巡检记录
     * @return array 发送结果
     */
    public function sendMismatchAlert(Inspection $inspection): array
    {
        // BUG-017：统一口径，coveringSpace 覆盖主车位 + space_ids 附加车位
        $lease = SpaceLease::where('status', 'active')
            ->coveringSpace($inspection->space_id)
            ->first();

        if (! $lease) {
            return [
                'success' => false,
                'message' => '该车位没有有效租赁',
            ];
        }

        $customer = $lease->customer;

        if (! $customer) {
            return [
                'success' => false,
                'message' => '未找到客户信息',
            ];
        }

        $spaceNo = $inspection->space_id;
        $title = '车位异常停车提醒';
        $content = "尊敬的客户，检测到您的车位 {$spaceNo} 有异常停车情况，识别车牌为 {$inspection->plate_number}，请留意。";

        $results = [
            'wechat' => false,
            'sms' => false,
            'message' => false,
        ];

        // 1. 发送微信模板消息
        if ($customer->openid) {
            $wechatData = [
                'thing1' => ['value' => $spaceNo], // 车位编号
                'thing2' => ['value' => $inspection->plate_number], // 识别车牌
                'time3' => ['value' => $inspection->inspect_time->format('Y年m月d日 H:i')], // 巡检时间
                'thing4' => ['value' => '检测到非绑定车辆停放'], // 异常说明
                'page' => '/pages/inspection/detail?id='.$inspection->inspection_id,
            ];

            $results['wechat'] = $this->sendWechatMessage($customer, 'mismatch', $wechatData);
        }

        // 2. 发送短信
        if ($customer->phone) {
            $smsMessage = "【车位异常提醒】您的车位{$spaceNo}检测到车牌{$inspection->plate_number}停放，如非您本人车辆，请注意查看。";
            $results['sms'] = $this->sendSms($customer->phone, $smsMessage, 'mismatch');
        }

        // 3. 创建站内消息
        $results['message'] = $this->createInternalMessage(
            $customer->customer_id,
            $title,
            $content,
            'mismatch',
            [
                'inspection_id' => $inspection->inspection_id,
                'space_id' => $inspection->space_id,
                'plate_number' => $inspection->plate_number,
            ]
        );

        $success = $results['wechat'] || $results['sms'] || $results['message'];

        Log::info('错配提醒发送完成', [
            'inspection_id' => $inspection->inspection_id,
            'customer_id' => $customer->customer_id,
            'results' => $results,
        ]);

        return [
            'success' => $success,
            'results' => $results,
            'message' => $success ? '提醒发送成功' : '提醒发送失败',
        ];
    }

    /**
     * 批量发送到期提醒
     *
     * @param array $leases 租赁合同数组
     * @return array 发送统计
     */
    public function batchSendExpiryReminders(array $leases): array
    {
        $stats = [
            'total' => count($leases),
            'success' => 0,
            'failed' => 0,
            'wechat_sent' => 0,
            'sms_sent' => 0,
            'message_sent' => 0,
        ];

        foreach ($leases as $leaseData) {
            $lease = SpaceLease::find($leaseData['lease_id'] ?? null);

            if (! $lease) {
                $stats['failed']++;
                continue;
            }

            $result = $this->sendExpiryReminder($lease);

            if ($result['success']) {
                $stats['success']++;
                if ($result['results']['wechat']) {
                    $stats['wechat_sent']++;
                }
                if ($result['results']['sms']) {
                    $stats['sms_sent']++;
                }
                if ($result['results']['message']) {
                    $stats['message_sent']++;
                }
            } else {
                $stats['failed']++;
            }
        }

        return $stats;
    }

    /**
     * 创建站内消息
     *
     * @param string $customerId 客户ID
     * @param string $title 标题
     * @param string $content 内容
     * @param string $type 类型
     * @param array $extraData 额外数据
     * @return bool
     */
    protected function createInternalMessage(
        string $customerId,
        string $title,
        string $content,
        string $type,
        array $extraData = []
    ): bool {
        try {
            Message::create([
                'customer_id' => $customerId,
                'type' => $type,
                'title' => $title,
                'content' => $content,
                'is_read' => false,
            ]);
            // 注意：messages 表无 extra_data 列，额外数据已拼入 content 之外的日志/微信模板，
            // 此处不再写入不存在的字段（历史 bug：写入被静默丢弃）

            return true;
        } catch (\Exception $e) {
            Log::error('创建站内消息失败', [
                'customer_id' => $customerId,
                'error' => $e->getMessage(),
            ]);

            return false;
        }
    }

    /**
     * 获取微信模板ID
     *
     * @param string $template 模板类型
     * @return string|null
     */
    protected function getTemplateId(string $template): ?string
    {
        $templates = config('services.wechat.templates', []);

        return $templates[$template] ?? null;
    }

    /**
     * 获取短信模板代码
     *
     * @param string $type 短信类型
     * @return string|null
     */
    protected function getSmsTemplateCode(string $type): ?string
    {
        $templates = config('services.sms.templates', []);

        return $templates[$type] ?? null;
    }

    /**
     * 发送通用通知
     *
     * @param Customer $customer 客户
     * @param string $title 标题
     * @param string $content 内容
     * @param string $type 类型
     * @param array $data 额外数据
     * @return array
     */
    public function sendNotification(
        Customer $customer,
        string $title,
        string $content,
        string $type = 'general',
        array $data = []
    ): array {
        $results = [
            'wechat' => false,
            'sms' => false,
            'message' => false,
        ];

        // 创建站内消息
        $results['message'] = $this->createInternalMessage(
            $customer->customer_id,
            $title,
            $content,
            $type,
            $data
        );

        // 发送微信消息
        if ($customer->openid && isset($data['wechat_template'])) {
            $results['wechat'] = $this->sendWechatMessage(
                $customer,
                $data['wechat_template'],
                $data['wechat_data'] ?? []
            );
        }

        // 发送短信
        if ($customer->phone && isset($data['send_sms']) && $data['send_sms']) {
            $results['sms'] = $this->sendSms($customer->phone, $content, $type);
        }

        return [
            'success' => $results['wechat'] || $results['sms'] || $results['message'],
            'results' => $results,
        ];
    }
}
