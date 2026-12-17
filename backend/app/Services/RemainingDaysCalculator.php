<?php

namespace App\Services;

use App\Models\Inspection;
use App\Models\SpaceLease;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class RemainingDaysCalculator
{
    /**
     * 计算已使用天数（基于巡检记录，按天去重）
     *
     * B-04 口径统一：必须与在线扣减（InspectionController）和重算命令
     * （RecalculateUsedDays）共用 SpaceLease::allSpaceIds() / normalizedPlateNumbers()，
     * 口径：租约覆盖车位 × 租约车牌 × 自然日去重，排除临时巡检记录。
     *
     * @param SpaceLease $lease 租赁合同
     * @return int 已使用天数
     */
    public function calculateUsedDays(SpaceLease $lease): int
    {
        // 获取租赁开始日期
        $startDate = $lease->lease_start_date;

        if (! $startDate) {
            return 0;
        }

        $plates = $lease->normalizedPlateNumbers();
        if (empty($plates)) {
            return 0;
        }

        // 查询租约覆盖车位在租赁期间的非临时巡检记录，按天去重
        return Inspection::whereIn('space_id', $lease->allSpaceIds())
            ->whereIn('plate_number', $plates)
            ->where('is_temporary', false)
            ->where('inspect_time', '>=', $startDate)
            ->whereNotNull('inspect_time')
            ->select(DB::raw('DATE(inspect_time) as inspect_date'))
            ->distinct()
            ->pluck('inspect_date')
            ->count();
    }

    /**
     * 计算剩余天数（统一口径：total_days - used_days）
     * 业务规则：签约 N 天使用额度可跨不连续日期使用，剩余天数按已使用天数扣减。
     * @param SpaceLease $lease 租赁合同
     * @return int 剩余天数
     */
    public function calculateRemainingDays(SpaceLease $lease): int
    {
        return $lease->remaining_days;
    }

    /**
     * 更新单个租赁的状态（额度口径：剩余额度用尽时把 active 翻转为 expired）
     *
     * @param SpaceLease $lease 租赁合同
     * @return bool 是否更新成功
     */
    public function updateLeaseRemainingDays(SpaceLease $lease): bool
    {
        try {
            // remaining_days 是模型计算的 append 属性，表里没有该列，不能写入；
            // 这里只负责按合同到期日翻转状态
            if ($lease->isExpired() && $lease->status === 'active') {
                $lease->status = 'expired';
                return $lease->save();
            }

            return true;
        } catch (\Exception $e) {
            Log::error('更新租赁剩余天数失败', [
                'lease_id' => $lease->lease_id,
                'error' => $e->getMessage(),
            ]);

            return false;
        }
    }

    /**
     * 更新所有租赁的剩余天数
     *
     * @return array 处理结果统计
     */
    public function updateAllLeases(): array
    {
        $stats = [
            'total' => 0,
            'updated' => 0,
            'failed' => 0,
            'expired' => 0,
        ];

        // 只处理 active 租约：到期翻转状态由本方法负责（与 UpdateExpiredLeases 口径一致）
        $leases = SpaceLease::where('status', 'active')->get();

        $stats['total'] = $leases->count();

        foreach ($leases as $lease) {
            $oldStatus = $lease->status;

            if ($this->updateLeaseRemainingDays($lease)) {
                $stats['updated']++;

                // 检查是否变为过期状态
                if ($oldStatus === 'active' && $lease->status === 'expired') {
                    $stats['expired']++;
                }
            } else {
                $stats['failed']++;
            }
        }

        Log::info('批量更新租赁剩余天数完成', $stats);

        return $stats;
    }

    /**
     * 获取即将到期的租赁列表
     *
     * @param int $days 提前天数
     * @return array
     */
    public function getExpiringLeases(int $days = 7): array
    {
        // 额度口径：剩余可用额度 (total_days - used_days) 落在 (0, days] 区间
        // 不使用 end_date，避免与模型 isExpired() 的额度口径冲突
        return SpaceLease::where('status', 'active')
            ->where('total_days', '>', 0)
            ->notExhausted()
            ->expiringWithin($days)
            ->get()
            ->toArray();
    }

    /**
     * 获取已过期但未标记的租赁列表
     *
     * @return array
     */
    public function getExpiredButNotMarkedLeases(): array
    {
        // 额度口径：额度已用尽但状态仍为 active
        return SpaceLease::where('status', 'active')
            ->where('total_days', '>', 0)
            ->exhausted()
            ->get()
            ->toArray();
    }

    /**
     * 计算租赁使用率
     *
     * @param SpaceLease $lease 租赁合同
     * @return float 使用率（0-100）
     */
    public function calculateUsageRate(SpaceLease $lease): float
    {
        $totalDays = $lease->total_days ?? 0;

        if ($totalDays <= 0) {
            return 0;
        }

        $usedDays = $this->calculateUsedDays($lease);

        return round(($usedDays / $totalDays) * 100, 2);
    }

    /**
     * 获取租赁统计信息
     *
     * @param SpaceLease $lease 租赁合同
     * @return array 统计信息
     */
    public function getLeaseStatistics(SpaceLease $lease): array
    {
        $totalDays = $lease->total_days ?? 0;
        $usedDays = $this->calculateUsedDays($lease);
        $remainingDays = $this->calculateRemainingDays($lease);
        $usageRate = $this->calculateUsageRate($lease);

        // 计算预计到期日期
        $expectedEndDate = null;
        if ($lease->lease_start_date && $totalDays > 0) {
            $expectedEndDate = Carbon::parse($lease->lease_start_date)
                ->addDays($totalDays)
                ->format('Y-m-d');
        }

        return [
            'lease_id' => $lease->lease_id,
            'total_days' => $totalDays,
            'used_days' => $usedDays,
            'remaining_days' => $remainingDays,
            'usage_rate' => $usageRate,
            'start_date' => $lease->lease_start_date?->format('Y-m-d'),
            'expected_end_date' => $expectedEndDate,
            'status' => $lease->status,
        ];
    }
}
