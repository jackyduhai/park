<?php

namespace App\Console\Commands;

use App\Models\SpaceLease;
use App\Services\NotificationService;
use App\Services\RemainingDaysCalculator;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

class SendExpiryReminders extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'reminders:send-expiry
                            {--days=7 : 提前多少天提醒}
                            {--specific-days= : 只在指定剩余天数时发送（如3,1表示只在剩余3天和1天时发送）}
                            {--dry-run : 仅预览，不实际发送}
                            {--force : 跳过确认（用于 cron 定时任务）}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = '发送车位租赁到期提醒';

    /**
     * 通知服务
     */
    protected NotificationService $notificationService;

    /**
     * 剩余天数计算器
     */
    protected RemainingDaysCalculator $daysCalculator;

    public function __construct(
        NotificationService $notificationService,
        RemainingDaysCalculator $daysCalculator
    ) {
        parent::__construct();
        $this->notificationService = $notificationService;
        $this->daysCalculator = $daysCalculator;
    }

    /**
     * Execute the console command.
     */
    public function handle(): int
    {
        $isDryRun = $this->option('dry-run');
        $remindDays = (int) $this->option('days');
        $specificDaysOption = $this->option('specific-days');

        // 解析特定天数
        $specificDays = [];
        if ($specificDaysOption) {
            $specificDays = array_map('intval', explode(',', $specificDaysOption));
        }

        if ($isDryRun) {
            $this->warn('【预览模式】不会实际发送提醒');
            $this->newLine();
        }

        $this->info("开始检查到期提醒（提前 {$remindDays} 天）...");
        $this->newLine();

        // 获取即将到期的租赁
        $expiringLeases = $this->getExpiringLeases($remindDays);

        if (empty($expiringLeases)) {
            $this->info('没有需要提醒的租赁');

            return Command::SUCCESS;
        }

        $this->info("找到 " . count($expiringLeases) . " 条即将到期的租赁");
        $this->newLine();

        // 筛选需要发送提醒的
        $leasesToRemind = [];
        foreach ($expiringLeases as $leaseData) {
            $lease = SpaceLease::with(['customer', 'space'])->find($leaseData['lease_id']);

            if (! $lease || ! $lease->customer) {
                continue;
            }

            $remainingDays = $leaseData['remaining_days'];

            // 如果指定了特定天数，只在这些天数发送
            if (! empty($specificDays) && ! in_array($remainingDays, $specificDays)) {
                continue;
            }

            $leasesToRemind[] = [
                'lease' => $lease,
                'remaining_days' => $remainingDays,
            ];
        }

        if (empty($leasesToRemind)) {
            $this->info('没有符合发送条件的提醒');

            return Command::SUCCESS;
        }

        $this->info("将发送 {$this->getSendFrequencyText($specificDays)} 提醒，共 " . count($leasesToRemind) . " 条");
        $this->newLine();

        // 显示预览表格
        $this->showPreviewTable($leasesToRemind);

        if ($isDryRun) {
            return Command::SUCCESS;
        }

        // 确认发送（--force 用于 cron 跳过交互确认）
        if (! $isDryRun && ! $this->option('force')) {
            if (! $this->confirm('确认发送以上提醒吗？')) {
                $this->info('已取消发送');
                return Command::SUCCESS;
            }
        }

        // 执行发送
        return $this->sendReminders($leasesToRemind);
    }

    /**
     * 获取即将到期的租赁
     */
    protected function getExpiringLeases(int $days): array
    {
        $leases = SpaceLease::where('status', 'active')
            ->with(['customer', 'space'])
            ->get();

        $result = [];
        foreach ($leases as $lease) {
            $remainingDays = $this->daysCalculator->calculateRemainingDays($lease);

            // 只获取在提醒范围内的
            if ($remainingDays > 0 && $remainingDays <= $days) {
                $result[] = [
                    'lease_id' => $lease->lease_id,
                    'space_no' => $lease->space_id,
                    'customer_name' => $lease->customer?->name ?? '未知',
                    'customer_phone' => $lease->customer?->phone ?? '',
                    'remaining_days' => $remainingDays,
                ];
            }
        }

        // 按剩余天数排序
        usort($result, function ($a, $b) {
            return $a['remaining_days'] <=> $b['remaining_days'];
        });

        return $result;
    }

    /**
     * 显示预览表格
     */
    protected function showPreviewTable(array $leasesToRemind): void
    {
        $rows = [];
        foreach ($leasesToRemind as $item) {
            $lease = $item['lease'];
            $rows[] = [
                $lease->lease_id,
                $lease->space_id,
                $lease->customer?->name ?? '未知',
                $lease->customer?->phone ?? '',
                $item['remaining_days'] . '天',
            ];
        }

        $this->table(
            ['租赁ID', '车位编号', '客户姓名', '手机号', '剩余天数'],
            $rows
        );
    }

    /**
     * 发送提醒
     */
    protected function sendReminders(array $leasesToRemind): int
    {
        $this->newLine();
        $this->info('开始发送提醒...');
        $this->newLine();

        $stats = [
            'total' => count($leasesToRemind),
            'success' => 0,
            'failed' => 0,
            'wechat_sent' => 0,
            'sms_sent' => 0,
            'message_sent' => 0,
        ];

        $progressBar = $this->output->createProgressBar(count($leasesToRemind));
        $progressBar->start();

        foreach ($leasesToRemind as $item) {
            $lease = $item['lease'];
            $remainingDays = $item['remaining_days'];

            $result = $this->notificationService->sendExpiryReminder($lease, $remainingDays);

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
                Log::warning('发送到期提醒失败', [
                    'lease_id' => $lease->lease_id,
                    'message' => $result['message'],
                ]);
            }

            $progressBar->advance();

            // 避免发送过快
            usleep(100000); // 100ms
        }

        $progressBar->finish();
        $this->newLine(2);

        // 显示统计
        $this->info('发送完成！');
        $this->newLine();

        $this->table(
            ['统计项', '数值'],
            [
                ['总记录数', $stats['total']],
                ['发送成功', $stats['success']],
                ['发送失败', $stats['failed']],
                ['微信消息', $stats['wechat_sent']],
                ['短信', $stats['sms_sent']],
                ['站内消息', $stats['message_sent']],
            ]
        );

        // 记录日志
        Log::info('定时任务：发送到期提醒完成', $stats);

        return Command::SUCCESS;
    }

    /**
     * 获取发送频率文本
     */
    protected function getSendFrequencyText(array $specificDays): string
    {
        if (empty($specificDays)) {
            return '所有';
        }

        sort($specificDays);
        $daysText = implode('、', array_map(fn ($d) => $d . '天', $specificDays));

        return "剩余{$daysText}";
    }
}
