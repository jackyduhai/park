<?php

namespace App\Http\Controllers\Api\User;

use App\Http\Controllers\Api\Controller;
use App\Models\Inspection;
use App\Models\SpaceLease;
use Illuminate\Http\Request;

class InspectionController extends Controller
{
    /**
     * 获取车位的巡检记录（支持月份筛选）
     */
    public function index(Request $request): \Illuminate\Http\JsonResponse
    {
        $customer = $request->user('customer');

        if (! $customer) {
            return $this->error('未登录', 401);
        }

        $request->validate([
            'space_id' => 'required|string',
            'month' => 'nullable|date_format:Y-m',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        // 解码URL编码的space_id
        $spaceId = urldecode($request->space_id);

        // 验证该车位是否属于当前客户
        // 须与 grouped 端点口径一致：space_id 与 space_ids JSON 附加车位都要命中，
        // 否则多车位租约（附加车位）在首页能看记录、在记录页却被 403
        // BUG-017：统一口径，coveringSpace 覆盖主车位 + space_ids 附加车位
        $hasLease = SpaceLease::where('customer_id', $customer->customer_id)
            ->coveringSpace($spaceId)
            ->exists();

        if (! $hasLease) {
            return $this->error('无权查看该车位的巡检记录', 403);
        }

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        $query = Inspection::with(['space', 'inspector'])
            ->where('space_id', $spaceId)
            ->orderBy('inspect_time', 'desc');

        // 月份筛选
        if ($request->has('month')) {
            $month = $request->month;
            $startOfMonth = \Carbon\Carbon::parse($month)->startOfMonth();
            $endOfMonth = \Carbon\Carbon::parse($month)->endOfMonth();
            $query->whereBetween('inspect_time', [$startOfMonth, $endOfMonth]);
        }

        $total = $query->count();
        $inspections = $query->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        // 闲置期间实际停放标记：巡检日期落在该车位闲置申报窗口内，且为登记车牌的正常
        // 记录（非临时、非错配）→ 前端显示「已申报闲置但实际停放」。
        // 口径与巡检端两段式确认、后台巡检记录完全一致：pending + approved
        // （申报一旦提交即成立，审批状态只影响是否放行临时车牌，不影响该标记）。
        $idleWindows = \App\Models\LeaveRequest::where('space_id', $spaceId)
            ->whereIn('status', ['pending', 'approved'])
            ->get(['start_date', 'end_date']);

        $data = $inspections->map(function ($inspection) use ($idleWindows) {
            $inIdleWindow = false;
            if ($inspection->is_temporary === false && $inspection->is_mismatch === false && $idleWindows->isNotEmpty()) {
                $d = $inspection->inspect_time?->toDateString();
                $inIdleWindow = $idleWindows->contains(fn ($w) => $d >= $w->start_date->toDateString() && $d <= $w->end_date->toDateString());
            }

            return [
                'id' => $inspection->inspection_id,
                'space' => [
                    'id' => $inspection->space?->space_id,
                    'area' => $inspection->space?->area,
                    'location_desc' => $inspection->space?->location_desc,
                ],
                'plate_number' => $inspection->plate_number,
                'plate_number_formatted' => $this->formatPlateNumber($inspection->plate_number),
                'is_mismatch' => $inspection->is_mismatch,
                'mismatch_reason' => $inspection->mismatch_reason,
                'is_temporary' => $inspection->is_temporary,
                // 已申报闲置但实际停放（登记车辆，已正常扣减）
                'idle_period' => $inIdleWindow,
                'photo_url' => $inspection->photo_url,
                'inspector' => [
                    'id' => $inspection->inspector?->inspector_id,
                    'name' => $inspection->inspector_name,
                ],
                'inspect_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
                'photo_status' => $inspection->photo_status,
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 按天分组的巡检记录
     * 用于车主首页"车位每天停了什么车"的核心展示：返回最近 N 天，每天一条聚合。
     * GET /api/user/inspections/grouped?space_id=xxx&days=30
     */
    public function grouped(Request $request): \Illuminate\Http\JsonResponse
    {
        $customer = $request->user('customer');
        if (! $customer) return $this->error('未登录', 401);

        // 性能专项（2026-09-14）：支持 space_ids 批量模式（逗号分隔），一次返回多车位分组结果；
        // 保留 space_id 单车位模式，响应结构不变，老前端不受影响。
        $request->validate([
            'space_id' => 'required_without:space_ids|string',
            'space_ids' => 'required_without:space_id|string',
            'days' => 'integer|min:1|max:180',
        ]);
        $days = (int) $request->input('days', 30);

        if ($request->filled('space_ids')) {
            return $this->success($this->groupedBatch($customer, (string) $request->input('space_ids'), $days));
        }

        $spaceId = urldecode($request->space_id);

        $hasLease = SpaceLease::where('customer_id', $customer->customer_id)
            ->where('status', 'active')
            ->coveringSpace($spaceId)
            ->exists();
        if (! $hasLease) {
            return $this->error('无权查看该车位的巡检记录', 403);
        }

        $today = \Carbon\Carbon::today('Asia/Shanghai');
        $start = $today->copy()->subDays($days - 1);

        // 同一天可能有临时出租车 + 租户车 + 错配车，分类归并
        // 性能专项（2026-09-14）：inspect_time 用范围比较替代 whereDate()，
        // 语义等价（date(col) >= 'Y-m-d' ≡ col >= 'Y-m-d 00:00:00'），且能命中 (space_id, inspect_time) 索引
        $rows = Inspection::where('space_id', $spaceId)
            ->where('inspect_time', '>=', $start->toDateString() . ' 00:00:00')
            ->orderBy('inspect_time', 'desc')
            ->get(['inspection_id', 'plate_number', 'is_mismatch', 'is_temporary', 'mismatch_reason', 'inspect_time', 'photo_url']);

        $byDate = [];
        foreach ($rows as $r) {
            $date = $r->inspect_time->toDateString();
            $type = $r->is_temporary ? 'temporary'
                : ($r->is_mismatch ? 'mismatch'
                : 'tenant');
            $plate = strtoupper($r->plate_number);
            if (! isset($byDate[$date])) {
                $byDate[$date] = [
                    'date' => $date,
                    'tenant' => null, 'temporary' => null, 'mismatch' => null,
                ];
            }
            // 每类取最新一次（用于展示车标/照片缩略图）
            if ($byDate[$date][$type] === null) {
                $byDate[$date][$type] = [
                    'plate_number' => $plate,
                    'plate_number_formatted' => $this->formatPlateNumber($plate),
                    'photo_url' => $r->photo_url,
                    'reason' => $r->mismatch_reason,
                    'inspect_time' => $r->inspect_time->format('Y-m-d H:i:s'),
                ];
            }
        }

        $list = array_values($byDate);
        // 按日期倒序
        usort($list, fn($a, $b) => strcmp($b['date'], $a['date']));

        return $this->success([
            'space_id' => $spaceId,
            'range' => ['from' => $start->toDateString(), 'to' => $today->toDateString()],
            'days' => $list,
        ]);
    }

    /**
     * 批量按天分组（性能专项 2026-09-14）
     *
     * 车主首页要对每个车位取「最近 N 天」记录，原实现是 N 次请求 × 每次 2-4 条查询。
     * 本方法一次校验归属、一次查询、内存分组，返回 { range, groups: { spaceId: [day...] } }。
     * 只返回确实属于该客户的车位（与单车位模式同一 covering 口径：主车位 + space_ids 附加车位）。
     */
    private function groupedBatch($customer, string $rawSpaceIds, int $days): array
    {
        $ids = array_values(array_unique(array_filter(array_map(
            fn ($s) => urldecode(trim($s)),
            explode(',', $rawSpaceIds)
        ))));

        $today = \Carbon\Carbon::today('Asia/Shanghai');
        $start = $today->copy()->subDays($days - 1);
        $range = ['from' => $start->toDateString(), 'to' => $today->toDateString()];

        if (empty($ids)) {
            return ['range' => $range, 'groups' => new \stdClass()];
        }

        // 一次校验归属：覆盖这些车位的该客户 active 租约（含 space_ids 附加车位）
        $owned = SpaceLease::where('customer_id', $customer->customer_id)
            ->where('status', 'active')
            ->coveringAnySpace($ids)
            ->get()
            ->flatMap(fn ($l) => $l->allSpaceIds())
            ->unique()
            ->all();

        $allowed = array_values(array_intersect($ids, $owned));

        if (empty($allowed)) {
            return ['range' => $range, 'groups' => new \stdClass()];
        }

        $rows = Inspection::whereIn('space_id', $allowed)
            ->where('inspect_time', '>=', $start->toDateString() . ' 00:00:00')
            ->orderBy('inspect_time', 'desc')
            ->get(['inspection_id', 'space_id', 'plate_number', 'is_mismatch', 'is_temporary', 'mismatch_reason', 'inspect_time', 'photo_url']);

        // 与单车位模式完全一致的分类归并：同一天同一类型只取最新一次
        $bySpaceDate = [];
        foreach ($rows as $r) {
            $sid = $r->space_id;
            $date = $r->inspect_time->toDateString();
            $type = $r->is_temporary ? 'temporary'
                : ($r->is_mismatch ? 'mismatch'
                : 'tenant');
            $plate = strtoupper((string) $r->plate_number);

            if (! isset($bySpaceDate[$sid][$date])) {
                $bySpaceDate[$sid][$date] = [
                    'date' => $date,
                    'tenant' => null, 'temporary' => null, 'mismatch' => null,
                ];
            }

            if ($bySpaceDate[$sid][$date][$type] === null) {
                $bySpaceDate[$sid][$date][$type] = [
                    'plate_number' => $plate,
                    'plate_number_formatted' => $this->formatPlateNumber($plate),
                    'photo_url' => $r->photo_url,
                    'reason' => $r->mismatch_reason,
                    'inspect_time' => $r->inspect_time->format('Y-m-d H:i:s'),
                ];
            }
        }

        $groups = [];
        foreach ($allowed as $sid) {
            $list = array_values($bySpaceDate[$sid] ?? []);
            usort($list, fn ($a, $b) => strcmp($b['date'], $a['date']));
            $groups[$sid] = $list;
        }

        return ['range' => $range, 'groups' => (object) $groups];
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
