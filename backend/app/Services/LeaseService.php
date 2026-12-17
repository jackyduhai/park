<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\Message;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Models\Vehicle;
use Carbon\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class LeaseService
{
    /**
     * 租期可用性服务（占用冲突统一判定）
     */
    protected LeaseAvailabilityService $availability;

    public function __construct(LeaseAvailabilityService $availability)
    {
        $this->availability = $availability;
    }

    /**
     * 创建租约（全项目唯一实现）
     *
     * 使用方：
     *   1. 管理员手工建租约 —— Api\Admin\LeaseController@store
     *   2. 一体化导入建租约 —— App\Imports\LeaseBundleImport
     *
     * 为什么要抽成单一实现：本项目历史上同一业务存在多处实现，产生过
     * 「三套 used_days 口径」这类不一致缺陷。建租约涉及并发锁、可用性校验、
     * 客户/车辆复用、车位状态翻转，属高风险路径，绝不允许出现第二份拷贝。
     *
     * @param  array  $data  customer_name, phone, plate_numbers[], space_ids[],
     *                       lease_start_date, lease_end_date, total_amount?
     * @return SpaceLease 已加载 customer 关系
     *
     * @throws \RuntimeException  车位在所选租期内已被占用
     * @throws \Illuminate\Contracts\Cache\LockTimeoutException  车位正在被其他操作处理
     * @throws \InvalidArgumentException  入参缺失或非法
     */
    public function create(array $data): SpaceLease
    {
        $customerName = trim((string) ($data['customer_name'] ?? ''));
        $phone = trim((string) ($data['phone'] ?? ''));
        $plateNumbers = array_values(array_filter(array_map(
            fn ($p) => strtoupper(trim((string) $p)),
            (array) ($data['plate_numbers'] ?? [])
        )));
        $spaceIds = array_values(array_filter(array_map(
            fn ($s) => trim((string) $s),
            (array) ($data['space_ids'] ?? [])
        )));
        $startDateRaw = (string) ($data['lease_start_date'] ?? '');
        $endDateRaw = (string) ($data['lease_end_date'] ?? '');

        // 入参校验放在服务内，保证手工建租约与导入两条入口的校验口径完全一致
        if ($customerName === '') {
            throw new \InvalidArgumentException('客户姓名不能为空');
        }
        if (! preg_match('/^1[3-9]\d{9}$/', $phone)) {
            throw new \InvalidArgumentException('手机号格式不正确');
        }
        if (empty($plateNumbers)) {
            throw new \InvalidArgumentException('至少需要一个车牌号');
        }
        if (empty($spaceIds)) {
            throw new \InvalidArgumentException('至少需要一个车位号');
        }
        if ($startDateRaw === '' || $endDateRaw === '') {
            throw new \InvalidArgumentException('租赁起止日期不能为空');
        }

        $startDate = Carbon::parse($startDateRaw)->startOfDay();
        $endDate = Carbon::parse($endDateRaw)->startOfDay();

        if ($endDate->lt($startDate)) {
            throw new \InvalidArgumentException('结束日期不能早于开始日期');
        }

        // 计算租赁天数：end_date 生成列为 start + total_days，
        // 因此 total_days = 起止日差值即可让 end_date 恰好等于用户选择的结束日期
        //（历史 bug：多加 1 天导致实际到期日比合同晚一天）
        $totalDays = (int) $startDate->diffInDays($endDate);

        // P2-8: 原子锁 + 事务 + 行锁，避免同一车位被同时创建两条 active 租约。
        // 注意：SQLite 不支持 SELECT ... FOR UPDATE（行锁失效），
        // 必须配合 Cache 原子锁在应用层串行化同一车位的并发租赁。
        $locks = [];
        // P3-1 修复：加锁前先对车位排序，避免交叉车位集合的并发请求互相等待
        $lockSpaceIds = array_values(array_unique($spaceIds));
        sort($lockSpaceIds);

        foreach ($lockSpaceIds as $spaceId) {
            $lock = Cache::lock('lease_create_'.$spaceId, 10);
            $locks[] = $lock;
            $lock->block(3);
        }

        try {
            return DB::transaction(function () use (
                $customerName, $phone, $plateNumbers, $spaceIds,
                $startDateRaw, $endDateRaw, $totalDays, $data
            ) {
                // MySQL 下锁定车位行进一步串行化（对不存在的租约行仅行锁无法阻止并发插入）
                ParkingSpace::whereIn('space_id', $spaceIds)
                    ->lockForUpdate()
                    ->get();

                // 检查车位在所选租期内是否被占用（统一走可用性服务，含时间区间校验）
                $conflicts = $this->availability->findConflicts(
                    $spaceIds,
                    $startDateRaw,
                    $endDateRaw
                );

                if (! empty($conflicts['conflicts'])) {
                    $first = $conflicts['conflicts'][0];
                    throw new \RuntimeException(
                        "车位 {$first['space_id']} 在所选租期内已被 {$first['customer']} 占用"
                        ."（{$first['start_date']} 至 {$first['end_date']}）"
                    );
                }

                // 创建或获取客户
                $customer = Customer::firstOrCreate(
                    ['phone' => $phone],
                    [
                        // P3-6: 使用 UUID 替代可预测的 rand() ID
                        'customer_id' => \App\Support\Ids::make('C'),
                        'name' => $customerName,
                        'status' => 'active',
                    ]
                );

                // 创建车辆记录；若车牌已登记在其他客户名下，改为绑定当前客户，
                // 避免 vehicle_id 归属与租约 plate_numbers 不一致
                $vehicleIds = [];
                foreach ($plateNumbers as $plateNumber) {
                    $vehicle = Vehicle::firstOrCreate(
                        ['plate_number' => $plateNumber],
                        [
                            // P3-6: UUID
                            'vehicle_id' => \App\Support\Ids::make('V'),
                            'customer_id' => $customer->customer_id,
                        ]
                    );
                    if ($vehicle->customer_id !== $customer->customer_id) {
                        $vehicle->customer_id = $customer->customer_id;
                        $vehicle->save();
                    }
                    $vehicleIds[] = $vehicle->vehicle_id;
                }

                // 使用第一个车位作为主车位，其余存入 space_ids
                $primarySpaceId = $spaceIds[0];
                $additionalSpaceIds = count($spaceIds) > 1
                    ? array_slice($spaceIds, 1)
                    : [];

                // 生成租赁ID - P3-6: UUID
                $leaseId = \App\Support\Ids::make('L');

                $lease = SpaceLease::create([
                    'lease_id' => $leaseId,
                    'customer_id' => $customer->customer_id,
                    'space_id' => $primarySpaceId,
                    'space_ids' => $additionalSpaceIds,
                    'plate_numbers' => $plateNumbers,
                    'vehicle_id' => $vehicleIds[0] ?? null,
                    'lease_start_date' => $startDateRaw,
                    'total_days' => $totalDays,
                    'used_days' => 0,
                    'total_amount' => $data['total_amount'] ?? null,
                    'status' => 'active',
                ]);

                // 更新所有车位状态为已租赁
                ParkingSpace::whereIn('space_id', $spaceIds)
                    ->update(['status' => 'leased']);

                return $lease->load('customer');
            });
        } finally {
            foreach ($locks as $lock) {
                try {
                    $lock->release();
                } catch (\Throwable $e) {
                    // 锁已过期或被释放，可安全忽略
                }
            }
        }
    }

    /**
     * 计算剩余天数（统一使用模型额度口径）
     */
    public function calculateRemainingDays(SpaceLease $lease): int
    {
        return $lease->remaining_days;
    }

    /**
     * 检查是否即将到期（统一使用模型额度口径）
     */
    public function isExpiringSoon(SpaceLease $lease, int $days = 7): bool
    {
        return $lease->isExpiringSoon($days);
    }

    /**
     * 检查是否已过期（统一使用模型额度口径）
     */
    public function isExpired(SpaceLease $lease): bool
    {
        return $lease->isExpired();
    }

    /**
     * 获取所有即将到期的租赁（基于额度口径，SQL 过滤避免全表加载）
     */
    public function getExpiringLeases(int $days = 7): array
    {
        return SpaceLease::where('status', 'active')
            ->where('total_days', '>', 0)
            ->notExhausted()
            ->expiringWithin($days)
            ->with(['customer', 'space', 'vehicle'])
            ->get()
            ->toArray();
    }

    /**
     * 获取所有已过期的租赁（基于额度口径）
     */
    public function getExpiredLeases(): array
    {
        // 性能专项（2026-09-14）：原实现 `->get()` 全表加载后在 PHP 里 filter(isExpired)，
        // 耗时与内存随租约总量线性放大（实测 6 条租约全取、实际命中 0 条）。
        // 现改为 SQL 层过滤，条件与 SpaceLease::isExpired() 逐条等价：
        //   status ∈ (expired, terminated)            —— 自然到期 / 人工退租
        //   或 (total_days > 0 且 used_days >= total_days) —— 额度已用尽（isUsageExhausted）
        return SpaceLease::with(['customer', 'space', 'vehicle'])
            ->where(function ($q) {
                $q->whereIn('status', ['expired', 'terminated'])
                    ->orWhere(function ($q2) {
                        $q2->where('total_days', '>', 0)->exhausted();
                    });
            })
            ->get()
            ->toArray();
    }

    /**
     * 发送到期提醒
     */
    public function sendExpiryReminder(SpaceLease $lease, int $daysRemaining): void
    {
        $customer = $lease->customer;

        if (! $customer) {
            return;
        }

        $title = '车位租赁额度提醒';
        // 展示该租约覆盖的全部车位（BUG-017：allSpaceIds 覆盖主车位 + space_ids 附加车位）
        $spaceList = trim(implode('、', $lease->allSpaceIds()));
        $content = "尊敬的客户，您租赁的车位 {$spaceList} 剩余可用 {$daysRemaining} 天（额度用完即止），请及时安排使用或续租。";

        // 同一租约同一提醒周期只发一次，避免手动重跑定时任务造成重复
        $alreadySent = Message::where('customer_id', $customer->customer_id)
            ->where('type', 'expiry_reminder')
            ->where('title', $title)
            ->whereDate('created_at', Carbon::today())
            ->exists();
        if ($alreadySent) {
            return;
        }

        // 创建站内消息（message_id 由模型 creating 钩子自动生成）
        Message::create([
            'customer_id' => $customer->customer_id,
            'title' => $title,
            'content' => $content,
            'type' => 'expiry_reminder',
            'is_read' => false,
        ]);

        // TODO: 发送微信模板消息
        // $this->sendWechatTemplateMessage($customer->openid, $title, $content);
    }

    /**
     * 检查并发送到期提醒（定时任务调用）
     */
    public function checkAndSendExpiryReminders(): void
    {
        // 提前7天提醒（getExpiringLeases 已返回 eager-load 的模型集合，无需逐条 re-find）
        $expiringLeases = $this->getExpiringLeases(7);

        foreach ($expiringLeases as $lease) {
            $remainingDays = $this->calculateRemainingDays($lease);

            // 在剩余3天、1天和到期当天发送提醒
            if (in_array($remainingDays, [3, 1, 0])) {
                $this->sendExpiryReminder($lease, $remainingDays);
            }
        }
    }

    /**
     * 格式化车牌号显示
     * 存储格式: 辽A12345
     * 显示格式: 辽 A · 12345
     */
    public function formatPlateNumber(?string $plateNumber): ?string
    {
        if (! $plateNumber || strlen($plateNumber) < 7) {
            return $plateNumber;
        }

        $province = mb_substr($plateNumber, 0, 1);
        $city = mb_substr($plateNumber, 1, 1);
        $number = mb_substr($plateNumber, 2);

        return "{$province} {$city} · {$number}";
    }
}
