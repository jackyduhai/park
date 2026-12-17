<?php

namespace App\Console\Commands;

use App\Models\Inspection;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Models\Vehicle;
use App\Services\LeaveRequestService;
use Carbon\Carbon;
use Illuminate\Console\Command;

/**
 * 车位闲置自动识别。
 *
 * 判定口径：某个存在有效租约的车位，在最近 N 天内始终没有出现该租户关联车辆的巡检记录，
 * 视为疑似闲置，自动生成一条 reporter_type=system 的待审批申报单。
 *
 * 为避免「整个区域压根没人巡」导致的误判，要求该车位所属区域在同样的时间窗内
 * 确实产生过巡检记录，否则判定为数据不足、跳过。
 *
 * 幂等性：依赖 LeaveRequestService 内部的重叠检测，重复执行不会产生重复单据。
 * 建议每日巡检数据落库后执行（crontab）。
 */
class DetectIdleSpaces extends Command
{
    protected $signature = 'idle:detect
                            {--days=3 : 连续未出现租户车辆的天数阈值}
                            {--window=7 : 生成申报单的闲置窗口天数（自今日起）}
                            {--dry-run : 仅输出识别结果，不落库}';

    protected $description = '根据巡检记录自动识别疑似闲置车位并生成待审批申报单';

    public function handle(): int
    {
        $days = max(1, (int) $this->option('days'));
        $window = max(1, (int) $this->option('window'));
        $dryRun = (bool) $this->option('dry-run');

        $today = Carbon::now('Asia/Shanghai')->startOfDay();
        $since = $today->copy()->subDays($days);

        $this->info("扫描起始日：{$since->toDateString()}（阈值 {$days} 天），申报窗口 {$window} 天" . ($dryRun ? ' [演练模式]' : ''));

        $created = 0;
        $skipped = 0;
        $checked = 0;

        SpaceLease::where('status', 'active')
            ->orderBy('lease_id')
            ->chunkById(50, function ($leases) use ($since, $days, $window, $today, $dryRun, &$created, &$skipped, &$checked) {
                foreach ($leases as $lease) {
                    $plates = $this->extractPlates($lease);
                    if (empty($plates)) {
                        $skipped++;
                        continue;
                    }

                    $spaceIds = array_values(array_filter(array_merge([$lease->space_id], $lease->space_ids ?? [])));
                    if (empty($spaceIds)) {
                        $skipped++;
                        continue;
                    }

                    foreach ($spaceIds as $spaceId) {
                        $checked++;

                        // 该区域近期是否有巡检活动，没有则视为数据不足
                        if (! $this->areaWasInspected($spaceId, $since)) {
                            $this->line("  跳过 {$spaceId}：所属区域近 {$days} 天无巡检记录，数据不足");
                            continue;
                        }

                        // 租户车辆是否在窗口内出现过
                        $tenantAppeared = Inspection::where('space_id', $spaceId)
                            ->whereIn('plate_number', $plates)
                            ->whereDate('inspect_time', '>=', $since->toDateString())
                            ->exists();
                        if ($tenantAppeared) {
                            continue;
                        }

                        $startDate = $today->copy();
                        $endDate = $today->copy()->addDays($window - 1);

                        // 不超出额度可用上界（额度制：end_date 仅为合同参考日，剩余额度顺延可用）
                        $horizon = LeaveRequestService::resolveQuotaHorizon($lease);
                        if ($horizon && $startDate->gt($horizon)) {
                            continue;
                        }
                        if ($horizon && $endDate->gt($horizon)) {
                            $endDate = $horizon->copy();
                        }

                        $evidence = "连续 {$days} 天未检出租户车辆停放";
                        $this->line("  识别 {$spaceId}：{$evidence}（{$startDate->toDateString()} ~ {$endDate->toDateString()}）");

                        if ($dryRun) {
                            continue;
                        }

                        $result = LeaveRequestService::submit([
                            'space_id' => $spaceId,
                            'start_date' => $startDate->toDateString(),
                            'end_date' => $endDate->toDateString(),
                            'reason' => '系统自动识别疑似闲置',
                            'evidence' => $evidence,
                            'reporter_type' => 'system',
                            'reporter_id' => 'system',
                            'reporter_name' => '自动识别',
                        ]);

                        if ($result['ok']) {
                            $created++;
                        } else {
                            // 常见于已存在重叠的未处理单据，属正常跳过
                            $this->line("    未创建：{$result['message']}");
                        }
                    }
                }
            });

        $this->info("完成：检查 {$checked} 个车位，新建申报 {$created} 条，跳过 {$skipped} 条租约");
        return self::SUCCESS;
    }

    /**
     * 判断该车位所属区域在给定时间窗内是否产生过巡检记录
     */
    private function areaWasInspected(string $spaceId, Carbon $since): bool
    {
        $area = ParkingSpace::where('space_id', $spaceId)->value('area');
        if (! $area) {
            return false;
        }

        $spaceIdsInArea = ParkingSpace::where('area', $area)->pluck('space_id');

        return Inspection::whereIn('space_id', $spaceIdsInArea)
            ->whereDate('inspect_time', '>=', $since->toDateString())
            ->exists();
    }

    /**
     * 提取租约关联的车牌
     */
    private function extractPlates(SpaceLease $lease): array
    {
        $raw = $lease->plate_numbers;

        if (is_string($raw)) {
            $raw = array_map('trim', explode(',', $raw));
        }
        if (! is_array($raw)) {
            $raw = [];
        }

        $vehicle = $lease->vehicle_id ? Vehicle::find($lease->vehicle_id) : null;
        if ($vehicle && $vehicle->plate_number) {
            $raw[] = $vehicle->plate_number;
        }

        return array_values(array_unique(array_filter(array_map('strtoupper', $raw))));
    }
}
