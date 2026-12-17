<?php

namespace App\Http\Controllers\Api;

use App\Models\Inspection;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use Illuminate\Http\Request;

class LeaseController extends Controller
{
    /**
     * 获取当前用户的租赁列表
     */
    public function myLeases(Request $request): \Illuminate\Http\JsonResponse
    {
        try {
            // P3-2: 不再记录 Authorization 头（含 token）
            \Log::info('LeaseController.myLeases accessed');

            // 从 Sanctum 获取当前认证用户
            $customer = $request->user();

            if (! $customer) {
                return $this->error('未登录', 401);
            }

            $request->validate([
                'status' => 'nullable|in:active,expired,all',
            ]);

            $query = SpaceLease::with(['space', 'vehicle'])
                ->where('customer_id', $customer->customer_id)
                ->orderBy('lease_start_date', 'desc');

            $status = $request->input('status', 'all');

            // 状态口径必须与管理端 Admin\LeaseController::index 一致：
            // 额度制（total_days - used_days），end_date 仅为合同参考日，不作为过期依据。
            // 历史口径（end_date >= today）导致两端状态互相矛盾：
            //   额度用完但 end_date 未到的租约，管理端已过期、小程序仍显示使用中；
            //   end_date 为 NULL 的租约在两端筛选中凭空消失。
            if ($status === 'active') {
                $query->where('status', 'active')
                    ->effectiveOrNoQuota();
            } elseif ($status === 'expired') {
                $query->where(function ($q) {
                    $q->where('status', 'expired')
                      ->orWhere(function ($q2) {
                          $q2->where('total_days', '>', 0)
                             ->exhausted();
                      });
                });
            }

            $leases = $query->get();
            // ===== 性能专项（2026-09-14）：原实现「每条租约查一次车位 + 每个车位查一次申报」，
            // 实测 6 条租约耗 22 条 SQL。现收敛为固定 3 条：车位一次、申报一次，其余在内存归并。 =====
            $today = \Carbon\Carbon::today('Asia/Shanghai')->toDateString();

            // 先展开每条租约的车位（口径与原实现一致：主车位 → space_ids 附加车位，去重）
            $leaseSpaceMap = [];
            $allSpaceIds = [];
            foreach ($leases as $lease) {
                $ids = [];
                if ($lease->space_id) {
                    $ids[] = $lease->space_id;
                }
                if (is_array($lease->space_ids)) {
                    foreach ($lease->space_ids as $sid) {
                        if ($sid && !in_array($sid, $ids)) {
                            $ids[] = $sid;
                        }
                    }
                }
                $leaseSpaceMap[$lease->lease_id] = $ids;
                foreach ($ids as $sid) {
                    $allSpaceIds[$sid] = true;
                }
            }
            $allSpaceIds = array_keys($allSpaceIds);

            // ① 车位：一次取回
            $spaceMap = empty($allSpaceIds)
                ? collect()
                : ParkingSpace::whereIn('space_id', $allSpaceIds)->get()->keyBy('space_id');

            // ② 进行中的闲置申报：一次取回后按车位分组（排序口径与原实现一致）
            //    end_date 改用范围比较而非 whereDate()：语义等价，且能命中 (space_id, start_date, end_date) 索引
            $idleMap = collect();
            if (!empty($allSpaceIds)) {
                $idleMap = \App\Models\LeaveRequest::whereIn('space_id', $allSpaceIds)
                    ->whereIn('status', ['pending', 'approved'])
                    ->where('end_date', '>=', $today)
                    ->orderByRaw("case when status = 'pending' then 0 else 1 end")
                    ->orderByDesc('start_date')
                    ->get(['space_id', 'status', 'start_date', 'end_date'])
                    ->groupBy('space_id')
                    ->map(fn ($rows) => $rows->first());
            }

            $data = collect();
            foreach ($leases as $lease) {
                $leaseSpaceIds = $leaseSpaceMap[$lease->lease_id] ?? [];
                if (empty($leaseSpaceIds)) {
                    continue;
                }

                // 获取对应的车牌号（循环使用）
                $plateNumbers = $lease->plate_numbers ?? [];

                foreach ($leaseSpaceIds as $index => $spaceId) {
                    $space = $spaceMap->get($spaceId);
                    // 车位号即 parking_spaces.space_id（如 A区-001）
                    $spaceNo = $space?->space_id ?? $spaceId;
                    $area = $space?->area ?? '-';

                    // 闲置申报状态同步（车主端卡片展示）：
                    //   pending  = 已申报·待审核（管理员未处理）
                    //   approved = 闲置中（窗口生效期间，期间额度不扣减）
                    //   null     = 无进行中的申报（窗口结束或已驳回，可重新申报）
                    $idleRequest = $idleMap->get($spaceId);

                    $plateNumber = '';
                    if (!empty($plateNumbers)) {
                        $plateIndex = $index % count($plateNumbers);
                        $plateNumber = $plateNumbers[$plateIndex] ?? '';
                        // 处理可能包含多个车牌号的字符串
                        if (str_contains($plateNumber, ',')) {
                            $plates = array_map('trim', explode(',', $plateNumber));
                            $plateNumber = $plates[$index % count($plates)] ?? $plates[0];
                        }
                    }

                    $data->push([
                        'id' => $lease->lease_id . '_' . $spaceId,
                        'lease_id' => $lease->lease_id,
                        'space_id' => $spaceId,
                        'space_no' => $spaceNo,
                        'area' => $area,
                        'plate_number' => $plateNumber,
                        'plate_number_formatted' => $this->formatPlateNumber($plateNumber),
                        'start_date' => $lease->lease_start_date?->format('Y-m-d'),
                        'end_date' => $lease->end_date?->format('Y-m-d'),
                        'expiry_date' => $lease->end_date?->format('Y-m-d'),
                        'total_days' => (int) ($lease->total_days ?? 0),
                        'used_days' => (int) ($lease->used_days ?? 0),
                        'remaining_days' => $lease->remaining_days,
                        'total_amount' => $lease->total_amount !== null ? (float) $lease->total_amount : null,
                        'is_expired' => $lease->isExpired(),
                        'is_expiring_soon' => $lease->isExpiringSoon(),
                        // 闲置申报状态：pending=已申报待审核 / approved=闲置中 / null=无
                        'idle_status' => $idleRequest?->status,
                        'idle_until' => $idleRequest?->end_date?->format('Y-m-d'),
                        'space' => [
                            'space_id' => $spaceId,
                            'space_no' => $spaceNo,
                            'area' => $area,
                            'location_desc' => $space?->location_desc,
                        ],
                        'vehicle' => [
                            'plate_number' => $plateNumber,
                            'plate_number_formatted' => $this->formatPlateNumber($plateNumber),
                        ],
                    ]);
                }
            }

            return $this->success($data->values());
        } catch (\Exception $e) {
            \Log::error('LeaseController.myLeases error: ' . $e->getMessage());
            return $this->error('服务器错误', 500);
        }
    }

    /**
     * 获取租赁详情
     */
    public function show(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $customer = $request->user('customer');

        $lease = SpaceLease::with(['space', 'vehicle', 'customer'])->find($id);

        if (! $lease) {
            return $this->error('租赁记录不存在', 404);
        }

        // 检查权限：Customer 主键是 customer_id（字符串），必须用 customer_id 比较；
        // 且未登录时一律拒绝，避免校验被跳过的越权风险
        if (! $customer || $lease->customer_id !== $customer->customer_id) {
            return $this->error('无权查看', 403);
        }

        // 获取最近巡检记录（表字段为 inspect_time）
        // 必须覆盖租约的全部车位（主车位 + space_ids 附加车位），
        // 否则多车位租约的附加车位巡检记录在详情页凭空消失
        $allSpaceIds = array_values(array_filter(array_unique(
            array_merge([$lease->space_id], $lease->space_ids ?? [])
        )));
        $recentInspections = ! empty($allSpaceIds)
            ? Inspection::with(['inspector'])
                ->whereIn('space_id', $allSpaceIds)
                ->orderBy('inspect_time', 'desc')
                ->take(5)
                ->get()
            : collect();

        return $this->success([
            'id' => $lease->lease_id,
            'space' => [
                'space_id' => $lease->space?->space_id,
                'space_no' => $lease->space?->space_id,
                'area' => $lease->space?->area,
                'location_desc' => $lease->space?->location_desc,
            ],
            'vehicle' => [
                'vehicle_id' => $lease->vehicle?->vehicle_id,
                'plate_number' => $lease->vehicle?->plate_number,
                'plate_number_formatted' => $this->formatPlateNumber($lease->vehicle?->plate_number),
                'color' => $lease->vehicle?->color,
            ],
            'plate_numbers' => $lease->plate_numbers ?? [],
            'customer' => [
                'customer_id' => $lease->customer?->customer_id,
                'name' => $lease->customer?->name,
                'phone' => $lease->customer?->phone,
            ],
            'start_date' => $lease->lease_start_date?->format('Y-m-d'),
            'end_date' => $lease->end_date?->format('Y-m-d'),
            'total_days' => $lease->total_days,
            'remaining_days' => $lease->remaining_days,
            'is_expired' => $lease->isExpired(),
            'is_expiring_soon' => $lease->isExpiringSoon(),
            'recent_inspections' => $recentInspections->map(function ($inspection) {
                return [
                    'inspection_id' => $inspection->inspection_id,
                    'plate_number' => $inspection->plate_number,
                    'plate_number_formatted' => $this->formatPlateNumber($inspection->plate_number),
                    'is_mismatch' => $inspection->is_mismatch,
                    'inspect_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
                ];
            }),
        ]);
    }

    /**
     * 获取租赁统计
     */
    public function statistics(Request $request): \Illuminate\Http\JsonResponse
    {
        $customer = $request->user('customer');

        if (! $customer) {
            return $this->error('未登录', 401);
        }

        // Customer 主键是 customer_id（历史 bug：误用 ->id 导致统计恒为 0）
        // 口径与 myLeases / 管理端一致：额度制，end_date 仅为合同参考日
        $totalLeases = SpaceLease::where('customer_id', $customer->customer_id)->count();

        $activeQuery = SpaceLease::where('customer_id', $customer->customer_id)
            ->where('status', 'active')
            ->effectiveOrNoQuota();
        $activeLeases = (clone $activeQuery)->count();

        $expiringSoonLeases = (clone $activeQuery)
            ->where('total_days', '>', 0)
            ->expiringWithin(7)
            ->count();

        return $this->success([
            'total' => $totalLeases,
            'active' => $activeLeases,
            'expired' => $totalLeases - $activeLeases,
            'expiring_soon' => $expiringSoonLeases,
        ]);
    }

    /**
     * 格式化车牌号显示
     */
    private function formatPlateNumber(?string $plateNumber): ?string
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
