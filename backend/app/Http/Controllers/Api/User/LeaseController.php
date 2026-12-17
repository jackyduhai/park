<?php

namespace App\Http\Controllers\Api\User;

use App\Http\Controllers\Api\Controller;
use App\Models\Inspection;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class LeaseController extends Controller
{
    /**
     * 获取客户的所有租赁车位（含剩余天数计算）
     */
    public function index(Request $request): \Illuminate\Http\JsonResponse
    {
        $customer = $request->user('customer');

        if (! $customer) {
            return $this->error('未登录', 401);
        }

        $request->validate([
            'status' => 'nullable|in:active,expired,all',
        ]);

        $status = $request->input('status', 'active');

        $query = SpaceLease::with(['space'])
            ->where('customer_id', $customer->customer_id)
            ->orderBy('lease_start_date', 'desc');

        if ($status === 'active') {
            $query->where('status', 'active');
        } elseif ($status === 'expired') {
            $query->where('status', 'expired');
        }

        $leases = $query->get();

        $data = $leases->map(function ($lease) {
            $remainingDays = $lease->remaining_days;

            return [
                'id' => $lease->lease_id,
                'space' => [
                    'id' => $lease->space?->space_id,
                    'area' => $lease->space?->area,
                    'location_desc' => $lease->space?->location_desc,
                ],
                'total_days' => $lease->total_days,
                'used_days' => (int) ($lease->used_days ?? 0),
                'lease_start_date' => $lease->lease_start_date?->format('Y-m-d'),
                // 剩余可用天数（额度口径，非距到期天数）
                'remaining_days' => $remainingDays,
                // 合同参考截止日，仅作展示
                'contract_end_date' => $lease->contract_end_date,
                'status' => $lease->status,
                'status_text' => $this->getStatusText($lease->status, $remainingDays),
                'is_expired' => $lease->isExpired(),
                'is_expiring_soon' => $lease->isExpiringSoon(),
            ];
        });

        return $this->success($data);
    }

    /**
     * 获取车位详细信息（含本月巡检统计）
     */
    public function show(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $customer = $request->user('customer');

        if (! $customer) {
            return $this->error('未登录', 401);
        }

        $lease = SpaceLease::with(['space', 'customer'])
            ->where('lease_id', $id)
            ->where('customer_id', $customer->customer_id)
            ->first();

        if (! $lease) {
            return $this->error('租赁记录不存在', 404);
        }

        $remainingDays = $lease->remaining_days;

        // 巡检统计必须覆盖租约全部车位（BUG-017：allSpaceIds 覆盖主车位 + space_ids 附加车位）
        $allSpaceIds = $lease->allSpaceIds();

        // 获取本月巡检统计
        $currentMonthStart = now()->startOfMonth();
        $currentMonthEnd = now()->endOfMonth();

        $monthlyInspections = ! empty($allSpaceIds)
            ? Inspection::whereIn('space_id', $allSpaceIds)
                ->where('is_temporary', false)  // 第五轮审计: 排除临时出租车辆，仅统计租户车辆
                ->whereBetween('inspect_time', [$currentMonthStart, $currentMonthEnd])
                ->get()
            : collect();

        $inspectionStats = [
            'total_count' => $monthlyInspections->count(),
            'normal_count' => $monthlyInspections->where('is_mismatch', false)->count(),
            'mismatch_count' => $monthlyInspections->where('is_mismatch', true)->count(),
        ];

        // 获取最近5条巡检记录
        $recentInspections = (! empty($allSpaceIds)
            ? Inspection::whereIn('space_id', $allSpaceIds)
                ->with('inspector')
                ->orderBy('inspect_time', 'desc')
                ->take(5)
                ->get()
            : collect())
            ->map(function ($inspection) {
                return [
                    'id' => $inspection->inspection_id,
                    'plate_number' => $inspection->plate_number,
                    'plate_number_formatted' => $this->formatPlateNumber($inspection->plate_number),
                    'is_mismatch' => $inspection->is_mismatch,
                    'mismatch_reason' => $inspection->mismatch_reason,
                    'inspector_name' => $inspection->inspector_name,
                    'inspect_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
                    'photo_url' => $inspection->photo_url,
                ];
            });

        return $this->success([
            'id' => $lease->lease_id,
            'space' => [
                'id' => $lease->space?->space_id,
                'area' => $lease->space?->area,
                'location_desc' => $lease->space?->location_desc,
                'status' => $lease->space?->status,
            ],
            'customer' => [
                'id' => $lease->customer?->customer_id,
                'name' => $lease->customer?->name,
                'phone' => $lease->customer?->phone,
            ],
            'total_days' => $lease->total_days,
            'used_days' => (int) ($lease->used_days ?? 0),
            'lease_start_date' => $lease->lease_start_date?->format('Y-m-d'),
            // 剩余可用天数（额度口径，非距到期天数）
            'remaining_days' => $remainingDays,
            // 合同参考截止日，仅作展示
            'contract_end_date' => $lease->contract_end_date,
            'status' => $lease->status,
            'status_text' => $this->getStatusText($lease->status, $remainingDays),
            'is_expired' => $lease->isExpired(),
            'is_expiring_soon' => $lease->isExpiringSoon(),
            'inspection_stats' => $inspectionStats,
            'recent_inspections' => $recentInspections,
        ]);
    }

    /**
     * 通过space_id获取车位租赁详情（车主端）
     */
    public function getBySpaceId(Request $request, string $spaceId): \Illuminate\Http\JsonResponse
    {
        $customer = $request->user('customer');

        if (! $customer) {
            return $this->error('未登录', 401);
        }

        // 优先查当前有效租约；额度已用完（isExpired）后 active 匹配不到，
        // 此时回退到本客户在该车位的最近一条租约，避免"列表能点进详情却 404"。
        // 车位匹配须与 grouped 端点一致：space_id 与 space_ids JSON 附加车位都要命中
        $lease = SpaceLease::with(['space', 'customer', 'vehicle'])
            ->where('customer_id', $customer->customer_id)
            ->where('status', 'active')
            ->coveringSpace($spaceId)
            ->orderByDesc('lease_start_date')
            ->first();

        if (! $lease) {
            $lease = SpaceLease::with(['space', 'customer', 'vehicle'])
                ->where('customer_id', $customer->customer_id)
                ->coveringSpace($spaceId)
                ->orderByDesc('lease_start_date')
                ->first();
        }

        if (! $lease) {
            return $this->error('未找到该车位的租赁记录', 404);
        }

        // 获取巡检统计（用于计算顺延日期）
        $inspectionCount = $lease->space ? $lease->space->inspections()->count() : 0;
        
        // 原始签约信息
        $totalDays = $lease->total_days;
        $originalStartDate = $lease->lease_start_date;
        // lease_start_date 为空时兜底，避免空指针
        $originalEndDate = $originalStartDate
            ? $originalStartDate->copy()->addDays((int) $totalDays)
            : null;
        
        // 已使用天数（统一使用租约字段，而非巡检次数）
        $usedDays = (int) ($lease->used_days ?? 0);
        
        // 剩余天数（统一使用模型额度口径）
        $remainingDays = $lease->remaining_days;
        
        // 顺延后的到期日期 = 今天 + 剩余天数（如果还未开始）或 原始开始日期 + 总天数 + (已使用天数 - 总天数)
        // 实际逻辑：顺延到期日 = 原始开始日期 + 总天数 + (总天数 - 已使用天数) = 原始开始日期 + 2*总天数 - 已使用天数
        // 正确的顺延逻辑：有效到期日 = 原始开始日期 + 已使用天数 + 剩余天数 = 原始开始日期 + 总天数
        // 但如果是动态顺延，应该是：有效到期日 = 今天 + 剩余天数
        // 更准确的计算：顺延日期 = 原始到期日期 + (原始到期日期 - 今天 - 剩余天数)
        
        // 计算顺延后的有效到期日期
        // 如果今天已经超过原始到期日期，则从今天算起
        // 不再虚构"顺延有效到期日"：额度不随时间消耗，把剩余额度加到今天
        // 得出的日期会被用户误读为"距到期天数"，与合同截止日自相矛盾。
        $contractEndDate = $lease->contract_end_date;
        
        // 获取本月巡检统计（按用户点击的车位统计，而非主车位；
        // 历史实现用 $lease->space，点附加车位时统计的是主车位数据）
        $currentMonthStart = now()->startOfMonth();
        $currentMonthEnd = now()->endOfMonth();

        $monthlyInspections = Inspection::where('space_id', $spaceId)
            ->whereBetween('inspect_time', [$currentMonthStart, $currentMonthEnd])
            ->get();

        // 获取最后一次巡检记录（同样按点击车位）
        $lastInspection = Inspection::where('space_id', $spaceId)
            ->with('inspector')
            ->orderBy('inspect_time', 'desc')
            ->first();

        // 展示用户点击的车位信息，而非租约主车位
        $space = ParkingSpace::find($spaceId);
        $plates = $lease->plate_numbers ?? [];

        return $this->success([
            'space_id' => $space?->space_id ?? $spaceId,
            'area' => $space?->area,
            'location_desc' => $space?->location_desc,
            'status' => $lease->status,
            'remaining_days' => $remainingDays,
            'total_days' => $totalDays,
            'used_days' => $usedDays,
            'customer_name' => $lease->customer?->name,
            // 优先取租约登记车牌，vehicle 关系仅兜底
            'plate_number' => $plates[0] ?? ($lease->vehicle?->plate_number ?? ''),
            // 签约时间（原始）
            'start_date' => $originalStartDate?->format('Y-m-d'),
            'expiry_date' => $originalEndDate?->format('Y-m-d'),
            // 合同参考截止日（仅展示，不作为过期依据）
            'contract_end_date' => $contractEndDate,
            'monthly_inspections' => $monthlyInspections->count(),
            'last_inspection_time' => $lastInspection?->inspect_time?->format('Y-m-d H:i:s'),
            'last_inspector' => $lastInspection?->inspector_name,
        ]);
    }

    /**
     * 计算剩余天数
     */
    private function calculateRemainingDays(SpaceLease $lease): int
    {
        if ($lease->status !== 'active') {
            return 0;
        }

        $endDate = $lease->lease_start_date->copy()->addDays($lease->total_days);
        $today = now()->startOfDay();

        return max(0, $today->diffInDays($endDate, false));
    }

    /**
     * 获取状态文本
     */
    private function getStatusText(string $status, int $remainingDays): string
    {
        if ($status === 'expired' || $status === 'terminated' || $remainingDays <= 0) {
            return '已用完';
        }

        if ($remainingDays <= 7) {
            return '即将用完';
        }

        return '使用中';
    }

    /**
     * 格式化车牌号显示
     * 存储格式: 辽A12345
     * 显示格式: 辽 A · 12345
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
