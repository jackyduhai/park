<?php

namespace App\Services;

use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * 车位租期可用性服务
 *
 * 全系统唯一的占用判定入口，写入校验与查询接口共用，避免前后端口径分裂。
 *
 * 业务口径：按「使用额度」计费，签约 N 天额度用完才结束，end_date 仅为合同参考截止日。
 * 因此一条 status=active 的租约，只要其开始日期不晚于目标区间的结束日，
 * 即视为占用对应车位（额度未用完前无法预知其让出时间）。
 *
 * 占用判定条件：
 *   1. 租约 status = active（terminated / expired 不再占用）
 *   2. 车位匹配 space_id 或 space_ids JSON 数组
 *   3. lease_start_date <= 目标区间结束日
 *   4. 占用未结束：end_date 为空，或 end_date 已过期但租约仍 active（持续占用），
 *      或 end_date >= 目标区间开始日（区间相交）
 *   5. 编辑场景排除自身 lease_id
 */
class LeaseAvailabilityService
{
    /**
     * 目标区间是否被占用
     */
    public function hasConflict(
        string $spaceId,
        string $startDate,
        string $endDate,
        ?string $excludeLeaseId = null
    ): bool {
        return $this->buildConflictQuery($startDate, $endDate, $spaceId, $excludeLeaseId)->exists();
    }

    /**
     * 车位是否被其他 active 租约占用（排除指定租约）
     *
     * 用于退租、删除后的车位释放判断。必须同时匹配 space_id 列与 space_ids JSON，
     * 否则通过附加车位（space_ids）占用的租约会被漏判，导致车位被错误释放为 vacant。
     * 这里不判断时间区间：车位占用是持续状态，且额度口径下无法预知让出时间。
     */
    public function isSpaceOccupiedByOther(string $spaceId, ?string $excludeLeaseId = null): bool
    {
        // BUG-017：统一口径，coveringSpace 覆盖主车位 + space_ids 附加车位
        $query = SpaceLease::where('status', 'active')
            ->coveringSpace($spaceId);

        if ($excludeLeaseId) {
            $query->where('lease_id', '!=', $excludeLeaseId);
        }

        return $query->exists();
    }

    /**
     * 获取首个冲突租约（含客户信息，用于提示占用方）
     */
    public function getConflict(
        string $spaceId,
        string $startDate,
        string $endDate,
        ?string $excludeLeaseId = null
    ): ?SpaceLease {
        return $this->buildConflictQuery($startDate, $endDate, $spaceId, $excludeLeaseId)
            ->with('customer')
            ->first();
    }

    /**
     * 批量校验多个车位，返回冲突车位与占用方信息
     *
     * @return array{conflicts: array<int, array{space_id: string, customer: string, start_date: string|null, end_date: string|null}>}
     */
    public function findConflicts(
        array $spaceIds,
        string $startDate,
        string $endDate,
        ?string $excludeLeaseId = null
    ): array {
        $spaceIds = array_values(array_unique(array_filter($spaceIds)));
        if ($spaceIds === []) {
            return ['conflicts' => []];
        }

        // 一次性取出覆盖这些车位的全部 active 租约（coveringAnySpace + 时间区间），
        // 替代原「逐车位调用 getConflict」的 N+1（BUG-017 性能项）。
        $today = Carbon::now('Asia/Shanghai')->toDateString();
        $leases = SpaceLease::where('status', 'active')
            ->coveringAnySpace($spaceIds)
            ->whereDate('lease_start_date', '<=', $endDate)
            ->where(function ($q) use ($startDate, $today) {
                $q->whereNull('end_date')
                    ->orWhereDate('end_date', '<', $today)
                    ->orWhereDate('end_date', '>=', $startDate);
            })
            ->when($excludeLeaseId, fn ($q) => $q->where('lease_id', '!=', $excludeLeaseId))
            ->with('customer')
            ->get();

        $conflicts = [];
        foreach ($spaceIds as $spaceId) {
            // 该车位被哪条租约覆盖（同车位多条时取 lease_start_date 最新，与 mapBySpace 口径一致）
            $lease = $leases
                ->filter(fn ($l) => in_array($spaceId, $l->allSpaceIds(), true))
                ->sortByDesc('lease_start_date')
                ->first();

            if ($lease) {
                $conflicts[] = [
                    'space_id' => $spaceId,
                    'customer' => $lease->customer?->name ?? '未知客户',
                    'start_date' => $lease->lease_start_date?->format('Y-m-d'),
                    'end_date' => $lease->end_date?->format('Y-m-d')
                        ?? $lease->contract_end_date,
                ];
            }
        }

        return ['conflicts' => $conflicts];
    }

    /**
     * 查询全部车位在指定区间的可用状态
     *
     * 状态取值：
     *   available 可租赁
     *   occupied  被其他租约占用
     *   self      被当前编辑的租约自身占用（排除项，仍可继续使用）
     *
     * @return array<int, array<string, mixed>>
     */
    public function getAvailability(
        string $startDate,
        string $endDate,
        ?string $excludeLeaseId = null
    ): array {
        $today = Carbon::now('Asia/Shanghai')->toDateString();

        // 一次性取出时间相关的 active 租约，避免逐车位查询造成 N+1
        $leases = SpaceLease::where('status', 'active')
            ->where(function ($q) use ($startDate, $endDate, $today) {
                $q->whereDate('lease_start_date', '<=', $endDate)
                    ->where(function ($q2) use ($startDate, $today) {
                        $q2->whereNull('end_date')
                            ->orWhereDate('end_date', '<', $today)
                            ->orWhereDate('end_date', '>=', $startDate);
                    });
            })
            ->with('customer')
            ->get();

        // 被排除租约（当前编辑对象）占用的车位
        $selfSpaceIds = [];
        if ($excludeLeaseId) {
            $selfLease = SpaceLease::find($excludeLeaseId);
            if ($selfLease) {
                $selfSpaceIds = array_values(array_filter(
                    array_merge([$selfLease->space_id], $selfLease->space_ids ?? [])
                ));
            }
        }

        // 车位 ID 到占用租约的映射
        $occupied = [];
        foreach ($leases as $lease) {
            if ($excludeLeaseId && $lease->lease_id === $excludeLeaseId) {
                continue;
            }

            $ids = $lease->allSpaceIds();
            foreach ($ids as $sid) {
                if ($sid && ! isset($occupied[$sid])) {
                    $occupied[$sid] = $lease;
                }
            }
        }

        $result = [];
        ParkingSpace::orderBy('space_id')
            ->chunk(500, function (Collection $spaces) use (&$result, $occupied, $selfSpaceIds) {
                foreach ($spaces as $space) {
                    $sid = $space->space_id;

                    // 车位自身状态：maintenance（维护中）/ disabled（停用）不参与可租赁判定。
                    // 原实现完全不看 $space->status，导致停用/维护车位也被报成"可租赁"。
                    if (in_array($space->status, ['maintenance', 'disabled'], true)) {
                        continue;
                    }

                    if (in_array($sid, $selfSpaceIds, true)) {
                        $status = 'self';
                    } elseif (isset($occupied[$sid])) {
                        $status = 'occupied';
                    } else {
                        $status = 'available';
                    }

                    $conflict = null;
                    if ($status === 'occupied') {
                        $lease = $occupied[$sid];
                        $conflict = [
                            'customer' => $lease->customer?->name ?? '未知客户',
                            'start_date' => $lease->lease_start_date?->format('Y-m-d'),
                            'end_date' => $lease->end_date?->format('Y-m-d')
                                ?? $lease->contract_end_date,
                            'lease_id' => $lease->lease_id,
                        ];
                    }

                    $result[] = [
                        'space_id' => $sid,
                        'space_no' => $sid,
                        'area' => $space->area,
                        'location_desc' => $space->location_desc,
                        'status' => $status,
                        'conflict' => $conflict,
                    ];
                }
            });

        return $result;
    }

    /**
     * 构建冲突查询
     */
    private function buildConflictQuery(
        string $startDate,
        string $endDate,
        ?string $spaceId = null,
        ?string $excludeLeaseId = null
    ) {
        $today = Carbon::now('Asia/Shanghai')->toDateString();

        $query = SpaceLease::where('status', 'active');

        if ($spaceId !== null) {
            // BUG-017：统一口径，coveringSpace 覆盖主车位 + space_ids 附加车位
            $query->coveringSpace($spaceId);
        }

        $query->whereDate('lease_start_date', '<=', $endDate)
            ->where(function ($q) use ($startDate, $today) {
                $q->whereNull('end_date')
                    ->orWhereDate('end_date', '<', $today)
                    ->orWhereDate('end_date', '>=', $startDate);
            });

        if ($excludeLeaseId) {
            $query->where('lease_id', '!=', $excludeLeaseId);
        }

        return $query;
    }
}
