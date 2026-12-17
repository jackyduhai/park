<?php

namespace App\Http\Controllers\Api\User;

use App\Http\Controllers\Api\Controller;
use App\Models\LeaveRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class LeaveRequestController extends Controller
{
    /**
     * 当前租户的闲置申报列表
     */
    public function index(Request $request): JsonResponse
    {
        $customer = $request->user();
        if (! $customer) return $this->error('未登录', 401);

        $rows = LeaveRequest::where('customer_id', $customer->customer_id)
            ->orderBy('created_at', 'desc')
            ->limit(50)
            ->get();

        return $this->success($rows);
    }

    /**
     * 申报通知摘要（供「我的租赁」页的红点提示）
     *
     * 口径：该租户名下所有申报的最大变更时间，覆盖车主自助提交、巡检员现场代报、
     * 管理员审批（通过/驳回）与手动设置等全部变更来源。
     * 已读状态由客户端本地记录（拿到 latest_change_at 即视为已读），
     * 因此这里只返回时间戳，服务端无需新增已读表。
     */
    public function notice(Request $request): JsonResponse
    {
        $customer = $request->user();
        if (! $customer) return $this->error('未登录', 401);

        $base = LeaveRequest::where('customer_id', $customer->customer_id);

        $latest = (clone $base)->max('updated_at');

        return $this->success([
            // Unix 秒；0 表示该租户暂无任何申报记录
            'latest_change_at' => $latest ? strtotime($latest) : 0,
            'pending_count' => (clone $base)->where('status', 'pending')->count(),
            'total' => (clone $base)->count(),
        ]);
    }

    /**
     * 提交闲置申报
     *
     * 车主自助入口。业务规则（租约有效性、日期区间合法性、区间不重叠、
     * 不超出租约有效期）统一由 LeaveRequestService 承载。
     */
    public function store(Request $request): JsonResponse
    {
        $customer = $request->user();
        if (! $customer) return $this->error('未登录', 401);

        $validated = $request->validate([
            'space_id' => 'required|string|exists:parking_spaces,space_id',
            'start_date' => 'required|date|after_or_equal:today',
            'end_date' => 'required|date|after_or_equal:start_date',
            'reason' => 'nullable|string|max:200',
        ]);

        $result = \App\Services\LeaveRequestService::submit([
            'space_id' => $validated['space_id'],
            'start_date' => $validated['start_date'],
            'end_date' => $validated['end_date'],
            'reason' => $validated['reason'] ?? null,
            'customer_id' => $customer->customer_id,
            'reporter_type' => 'customer',
        ]);

        if (! $result['ok']) {
            return $this->error($result['message'], 400);
        }

        return $this->success($result['data'], $result['message']);
    }

    /**
     * 撤销待审批申报
     */
    public function cancel(Request $request, string $id): JsonResponse
    {
        $customer = $request->user();
        $req = LeaveRequest::where('customer_id', $customer->customer_id)
            ->where('request_id', $id)
            ->first();
        if (! $req) return $this->error('申报记录不存在', 404);

        // 原实现是"先读 status 再 save"的读后写：与管理员审批并发时，
        // 读到 pending 之后管理员已 approve，这里仍会把 approved 覆盖回 cancelled，
        // 而 approve 侧已生成 active 临时出租 → 单据与授权脱钩。
        // 改为条件更新（CAS）：只有仍为 pending 的记录才会被更新成功。
        $affected = LeaveRequest::where('request_id', $id)
            ->where('customer_id', $customer->customer_id)
            ->where('status', 'pending')
            ->update(['status' => 'cancelled']);

        if ($affected === 0) {
            return $this->error('该申报状态已变更，无法撤销', 409);
        }

        return $this->success(null, '已撤销');
    }
}
