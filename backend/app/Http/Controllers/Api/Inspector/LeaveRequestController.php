<?php

namespace App\Http\Controllers\Api\Inspector;

use App\Http\Controllers\Api\Controller;
use App\Models\LeaveRequest;
use App\Models\ParkingSpace;
use App\Services\LeaveRequestService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * 巡检员端的车位闲置上报。
 *
 * 业务背景：租户实际不会主动申报闲置，真实发现场景是巡检员在现场发现
 * 车位长期空置。巡检员上报后与车主自助申报走同一张单据表和同一套
 * 管理员审批流程，仅通过 reporter_type 区分来源。
 */
class LeaveRequestController extends Controller
{
    /**
     * 我上报的闲置申报列表
     */
    public function index(Request $request): JsonResponse
    {
        $inspector = $request->user('inspector');
        if (! $inspector) {
            return $this->error('未登录', 401);
        }

        $rows = LeaveRequest::with(['customer', 'space'])
            ->where('reporter_type', 'inspector')
            ->where('reporter_id', $inspector->inspector_id)
            ->orderBy('created_at', 'desc')
            ->limit(50)
            ->get();

        return $this->success($rows);
    }

    /**
     * 上报车位闲置
     *
     * 巡检员现场发现车位空置时提交，无需指定租户，
     * 系统按车位自动定位当前有效租约并归属到对应客户。
     */
    public function store(Request $request): JsonResponse
    {
        $inspector = $request->user('inspector');
        if (! $inspector) {
            return $this->error('未登录', 401);
        }

        $validated = $request->validate([
            'space_id' => 'required|string|exists:parking_spaces,space_id',
            // 与车主端 Api/User/LeaveRequestController 严格对齐：起始日不得早于今天。
            // 原先只有 required|date，接口层裸奔，可提交过去日期，审批时又被拒，
            // 产生「能提交但必然批不了」的脏数据。
            'start_date' => 'required|date|after_or_equal:today',
            'end_date' => 'required|date|after_or_equal:start_date',
            'reason' => 'nullable|string|max:200',
            'evidence' => 'nullable|string|max:200',
        ]);

        $result = LeaveRequestService::submit([
            'space_id' => $validated['space_id'],
            'start_date' => $validated['start_date'],
            'end_date' => $validated['end_date'],
            'reason' => $validated['reason'] ?? null,
            'evidence' => $validated['evidence'] ?? null,
            'reporter_type' => 'inspector',
            'reporter_id' => $inspector->inspector_id,
            'reporter_name' => $inspector->name,
        ]);

        if (! $result['ok']) {
            return $this->error($result['message'], 400);
        }

        return $this->success($result['data'], $result['message']);
    }

    /**
     * 巡检员可申报的车位（仅返回当前存在有效租约的车位）
     */
    public function availableSpaces(Request $request): JsonResponse
    {
        $inspector = $request->user('inspector');
        if (! $inspector) {
            return $this->error('未登录', 401);
        }

        // 原实现只 pluck 主 space_id，多车位租约 space_ids 里的附加车位不会出现在可选列表；
        // 同时未按巡检员辖区过滤，巡检员能看到并申报非辖区车位。
        $spaceIds = \App\Models\SpaceLease::where('status', 'active')
            ->get()
            ->flatMap(fn ($lease) => $lease->allSpaceIds())
            ->filter()
            ->unique()
            ->values()
            ->all();

        $query = ParkingSpace::whereIn('space_id', $spaceIds);

        // 仅返回巡检员负责范围内的车位（辖区为空时不限制，避免误伤历史账号）
        $mode = $inspector->assignment_mode ?? 'whole_areas';
        if ($mode === 'whole_areas') {
            $assignedAreas = $inspector->assigned_areas ?? [];
            if (is_array($assignedAreas) && ! empty($assignedAreas)) {
                $query->whereIn('area', $assignedAreas);
            }
        } else {
            $assignedSpaces = collect((array) ($inspector->assigned_spaces ?? []))
                ->map(fn ($item) => is_array($item) ? ($item['space_id'] ?? '') : (string) $item)
                ->filter()
                ->values()
                ->all();

            if (! empty($assignedSpaces)) {
                $query->whereIn('space_id', $assignedSpaces);
            }
        }

        $spaces = $query->orderBy('space_id')
            ->limit(300)
            ->get(['space_id', 'area', 'status']);

        return $this->success($spaces);
    }
}
