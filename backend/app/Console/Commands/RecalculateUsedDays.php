<?php

namespace App\Console\Commands;

use App\Models\Inspection;
use App\Models\SpaceLease;
use App\Models\TemporaryRental;
use Carbon\Carbon;
use Illuminate\Console\Command;

/**
 * 重算所有 active 租约的 used_days。
 * 规则：与该租约关联的每个车牌在租约有效期内出现过的去重天数（按天去重）。
 * 临时出租授权日期内的同车位同车牌不计入（这些天不消耗租户额度）。
 */
class RecalculateUsedDays extends Command
{
    protected $signature = 'leases:recalculate-used-days {--lease-id= : 单条租约}';
    protected $description = '按实际巡检记录重算租约的 used_days';

    public function handle(): int
    {
        $q = SpaceLease::where('status', 'active');
        if ($id = $this->option('lease-id')) {
            $q->where('lease_id', $id);
        }

        $count = 0;
        $q->chunkById(50, function ($leases) use (&$count) {
            foreach ($leases as $lease) {
                $plates = $lease->normalizedPlateNumbers();
                $start = $lease->lease_start_date?->toDateString();
                if (! $start || empty($plates)) {
                    continue;
                }

                // B-04 口径统一：车位集合与车牌集合必须通过 SpaceLease::allSpaceIds() /
                // normalizedPlateNumbers() 获取，与在线扣减（InspectionController）和
                // RemainingDaysCalculator 三处共用同一实现，保证重算结果与日常扣减收敛。
                // 口径：租约覆盖车位 × 租约车牌，按自然日去重，排除临时巡检；
                // end_date 仅为合同参考日，不作为巡检记录上界（额度制）。
                $used = Inspection::whereIn('space_id', $lease->allSpaceIds())
                    ->whereIn('plate_number', $plates)
                    ->where('is_temporary', false)
                    ->whereDate('inspect_time', '>=', $start)
                    ->selectRaw('DATE(inspect_time) as inspect_date')
                    ->distinct()
                    ->pluck('inspect_date')
                    ->count();

                $lease->used_days = $used;
                $lease->save();
                $count++;
            }
        });

        $this->info("已重算 {$count} 条租约的使用天数");
        return 0;
    }
}
