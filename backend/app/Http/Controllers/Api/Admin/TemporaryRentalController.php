<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\LeaveRequest;
use App\Models\SpaceLease;
use App\Models\TemporaryRental;
use App\Services\OperationLogService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class TemporaryRentalController extends AdminBaseController
{
    /**
     * 列表（管理员后台）
     */
    public function index(Request $request): JsonResponse
    {
        $q = TemporaryRental::query()->orderBy('start_date', 'desc');
        if ($spaceId = $request->input('space_id')) {
            $q->where('space_id', $spaceId);
        }
        if ($status = $request->input('status')) {
            $q->where('status', $status);
        }
        // 硬编码 limit(200) 会让第 200 条之后的记录在后台完全不可见（无法审批/取消）。
        // 兼容现有前端（直接遍历 result.data）：未传 page 时仍返回数组；
        // 传 page 时返回标准分页信封，前端接入分页控件后即可去掉截断。
        if ($request->filled('page')) {
            $page = max(1, (int) $request->input('page', 1));
            $pageSize = (int) $request->input('pageSize', 20);
            $total = (clone $q)->count();
            $rows = $q->skip(($page - 1) * $pageSize)->take($pageSize)->get();

            return $this->paginate($rows, $total, $page, $pageSize);
        }

        $rows = $q->limit((int) $request->input('limit', 200))->get();

        return $this->success($rows);
    }

    /**
     * 创建临时出租（可独立建，也可由请假审批自动生成）
     *
     * P2-5 修复：
     * - 授权车牌必填（空车牌 = 白名单模式，任意车牌免检免扣费）
     * - 增加同车位重叠授权检测
     * - lease_id 为空时禁止（无租约关联的免检授权会绕过租户额度体系）
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'space_id' => 'required|string|exists:parking_spaces,space_id',
            'lease_id' => 'required|string',
            'start_date' => 'required|date|after_or_equal:today',
            'end_date' => 'required|date|after_or_equal:start_date',
            // 手动新建临时出租是「明确给某台临时车授权」，因此车牌必填
            // （与闲置审批不同：审批允许留空，表示纯闲置登记、窗口内不豁免任何车辆）
            'plate_numbers' => 'required|array|min:1',
            'plate_numbers.*' => 'string|max:20',
            'temp_customer_name' => 'nullable|string|max:50',
            'temp_customer_phone' => 'nullable|string|max:20',
            'remark' => 'nullable|string|max:500',
        ]);

        // 校验关联租约确实覆盖该车位
        $lease = SpaceLease::where('lease_id', $validated['lease_id'])->first();
        if (! $lease || $lease->status !== 'active') {
            return $this->error('关联租约无效或已非活跃', 400);
        }
        // BUG-017：统一口径，allSpaceIds 覆盖主车位 + space_ids 附加车位
        if (! in_array($validated['space_id'], $lease->allSpaceIds(), true)) {
            return $this->error('该车位不在关联租约范围内', 400);
        }

        // 授权车牌只豁免**非登记车辆**（产品口径 2026-09-12）：登记车牌填进来不会生效
        // （巡检端按「登记车牌优先」处理，停放照常扣减），直接拒绝以免管理员误以为已豁免。
        $registered = $lease->normalizedPlateNumbers();
        $offending = array_values(array_filter(
            $validated['plate_numbers'],
            fn ($p) => in_array(
                strtoupper(preg_replace('/[\s\x{00B7}\x{30FB}\x{2022}\x{FF65}\-]/u', '', (string) $p)),
                $registered,
                true
            )
        ));
        if ($offending !== []) {
            return $this->error(
                '授权车牌仅用于非登记车辆：'.implode('、', $offending)
                .' 是该租约的登记车牌，停放照常扣减额度，请移除后再提交',
                400
            );
        }

        // P2-5: 同车位重叠授权检测（重叠授权会导致车牌白名单命中不可预测）
        // 并发修复：原实现 exists() 与 create() 之间无锁无事务，两个请求可同时通过检测
        // 产生重叠的 active 授权。改为在事务内先锁住车位行，使同车位的创建串行化。
        $rental = \DB::transaction(function () use ($validated, $request) {
            \App\Models\ParkingSpace::where('space_id', $validated['space_id'])
                ->lockForUpdate()
                ->first();

            $overlap = TemporaryRental::where('space_id', $validated['space_id'])
                ->where('status', 'active')
                ->where('start_date', '<=', $validated['end_date'])
                ->where('end_date', '>=', $validated['start_date'])
                ->exists();

            if ($overlap) {
                abort(response()->json([
                    'success' => false,
                    'message' => '该车位在所选时段内已存在生效中的临时出租授权',
                ], 400));
            }

            $created = TemporaryRental::create([
                'rental_id' => \App\Support\Ids::make('TR'),
                'space_id' => $validated['space_id'],
                'lease_id' => $validated['lease_id'] ?? null,
                'start_date' => $validated['start_date'],
                'end_date' => $validated['end_date'],
                'plate_numbers' => $validated['plate_numbers'] ?? null,
                'temp_customer_name' => $validated['temp_customer_name'] ?? null,
                'temp_customer_phone' => $validated['temp_customer_phone'] ?? null,
                'status' => 'active',
                // P2-31 修复：未登录管理员时 created_by 应为 null 而非空字符串
                'created_by' => $this->getAdminId() ? (string) $this->getAdminId() : null,
                'remark' => $validated['remark'] ?? null,
            ]);

            OperationLogService::logCreate('temporary_rental', $created->rental_id, $created->toArray(), $request);

            return $created;
        });

        return $this->success($rental, '临时出租创建成功');
    }

    /**
     * 取消临时出租
     *
     * P2-6 修复：取消后同步将来源闲置申报回滚为 pending（管理员可重新审批），
     * 避免"申报显示已通过、实际授权已撤"的状态脱钩；状态变更 CAS 化。
     */
    public function cancel(Request $request, string $id): JsonResponse
    {
        $affected = \App\Models\TemporaryRental::where('rental_id', $id)
            ->where('status', 'active')
            ->update(['status' => 'cancelled']);

        if ($affected === 0) {
            $exists = TemporaryRental::where('rental_id', $id)->exists();
            return $this->error($exists ? '该记录已取消' : '临时出租记录不存在', $exists ? 400 : 404);
        }

        $rental = TemporaryRental::find($id);

        // P2-6: 由申报生成的授权被取消后，申报回滚为待审批
        \Illuminate\Support\Facades\DB::transaction(function () use ($rental) {
            $leave = LeaveRequest::where('rental_id', $rental->rental_id)
                ->where('status', 'approved')
                ->lockForUpdate()
                ->first();
            if ($leave) {
                $leave->status = 'pending';
                $leave->rental_id = null;
                $leave->save();
            }
        });

        OperationLogService::logUpdate('temporary_rental', $rental->rental_id, ['status' => 'active'], ['status' => 'cancelled'], $request);

        return $this->success(null, '临时出租已取消');
    }
}
