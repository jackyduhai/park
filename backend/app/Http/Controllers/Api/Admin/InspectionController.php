<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exports\InspectionExport;
use App\Models\Inspection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Maatwebsite\Excel\Facades\Excel;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class InspectionController extends AdminBaseController
{
    /**
     * 获取巡检记录列表
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
            'space_id' => 'nullable|string',
            'inspector_id' => 'nullable|string',
            'is_mismatch' => 'nullable|string|in:0,1,true,false',
            // 前端「结果」下拉传的是语义值 result=normal|mismatch|idle，
            // 此前后端只认 is_mismatch，导致该筛选器点了等于没点（死契约）。
            'result' => 'nullable|string|in:normal,mismatch,idle',
            'keyword' => 'nullable|string|max:50',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        $query = Inspection::query()
            ->select(['inspection_id', 'space_id', 'plate_number', 'inspector_id', 'inspector_name', 
                      'inspect_time', 'is_mismatch', 'is_temporary', 'mismatch_reason', 'photo_url', 'photo_status', 
                      'created_at', 'vehicle_id', 'customer_id'])
            ->with(['space' => function($q) {
                // parking_spaces 无 space_no 列（车位号即 space_id），误选该列在 MySQL 下会 Unknown column 报 500
                $q->select(['space_id', 'area', 'location_desc']);
            }]);

        // 日期范围筛选
        if ($request->has('start_date')) {
            $query->where('inspect_time', '>=', $request->start_date . ' 00:00:00');
        }
        if ($request->has('end_date')) {
            $query->where('inspect_time', '<=', $request->end_date . ' 23:59:59');
        }

        // 车位筛选
        if ($request->has('space_id')) {
            $query->where('space_id', $request->space_id);
        }

        // 巡检员筛选
        if ($request->has('inspector_id')) {
            $query->where('inspector_id', $request->inspector_id);
        }

        // 是否异常筛选 - 核心功能
        if ($request->has('is_mismatch')) {
            $value = $request->input('is_mismatch');
            $boolValue = in_array($value, ['1', 'true'], true);
            $query->where('is_mismatch', $boolValue);
        }

        // 「结果」下拉筛选（result 语义值 → 实际条件）
        switch ($request->input('result')) {
            case 'mismatch':
                $query->where('is_mismatch', true);
                break;
            case 'normal':
                $query->where('is_mismatch', false);
                break;
            case 'idle':
                // 已申报闲置但登记车辆实际停放：车位在巡检当日落在待审批/已批准的
                // 闲置申报窗口内，且本次为登记车牌的正常记录（非错配、非临时）。
                $query->where('is_mismatch', false)
                    ->where('is_temporary', false)
                    ->whereExists(function ($sub) {
                        $sub->select(\Illuminate\Support\Facades\DB::raw(1))
                            ->from('leave_requests')
                            ->whereColumn('leave_requests.space_id', 'inspections.space_id')
                            ->whereIn('leave_requests.status', ['pending', 'approved'])
                            ->whereRaw('DATE(inspections.inspect_time) BETWEEN DATE(leave_requests.start_date) AND DATE(leave_requests.end_date)');
                    });
                break;
        }

        // 关键词搜索
        if ($request->has('keyword')) {
            $keyword = $request->input('keyword');
            $query->where(function ($q) use ($keyword) {
                $q->where('space_id', 'like', '%' . $keyword . '%')
                  ->orWhere('plate_number', 'like', '%' . $keyword . '%');
            });
        }

        // 统计总数
        $total = $query->count();
        
        // 查询数据
        $inspections = $query->orderBy('inspect_time', 'desc')
            ->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        // 预加载所有相关的租赁合同和客户车辆信息
        $spaceIds = $inspections->pluck('space_id')->unique()->values()->toArray();
        // 统一「车位 → 生效租约」映射（BUG-014/016 口径）：主车位 + space_ids 附加车位都命中。
        $leaseBySpace = \App\Models\SpaceLease::mapBySpace($spaceIds);

        // 闲置申报窗口（pending + approved），与巡检端两段式确认口径一致：
        // 巡检日期落在窗口内且为登记车牌正常记录 → 标记「已申报闲置但实际停放」
        $idleWindows = \App\Models\LeaveRequest::whereIn('space_id', $spaceIds)
            ->whereIn('status', ['pending', 'approved'])
            ->get(['space_id', 'start_date', 'end_date'])
            ->groupBy('space_id');

        $data = $inspections->map(function ($inspection) use ($leaseBySpace, $idleWindows) {
            // 获取登记车牌号：车牌解析唯一入口 SpaceLease::plateNumbers()
            // （兼容三种存储形态 + 车辆表回退，B-04 口径，与巡检端/重算命令共用）
            $expectedPlate = '-';
            $lease = $leaseBySpace->get($inspection->space_id);
            
            if ($lease) {
                $plates = $lease->plateNumbers();
                if ($plates !== []) {
                    $expectedPlate = implode(', ', $plates);
                }
            }

            // 已申报闲置但实际停放（登记车辆，已正常扣减）——后台与小程序端同口径展示
            $idlePeriod = false;
            $idleUntil = null;
            if (! $inspection->is_mismatch && ! $inspection->is_temporary && $inspection->inspect_time) {
                $day = $inspection->inspect_time->toDateString();
                $windows = $idleWindows->get($inspection->space_id);
                if ($windows) {
                    foreach ($windows as $w) {
                        if ($day >= $w->start_date->toDateString() && $day <= $w->end_date->toDateString()) {
                            $idlePeriod = true;
                            $until = $w->end_date->toDateString();
                            $idleUntil = ($idleUntil === null || $until > $idleUntil) ? $until : $idleUntil;
                        }
                    }
                }
            }

            return [
                'inspection_id' => $inspection->inspection_id,
                'space_id' => $inspection->space_id,
                'space_no' => $inspection->space?->space_id ?? $inspection->space_id,
                'area' => $inspection->space?->area,
                'plate_number' => $inspection->plate_number,
                'expected_plate' => $expectedPlate,
                'inspector_id' => $inspection->inspector_id,
                'inspector_name' => $inspection->inspector_name,
                'inspect_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
                'is_mismatch' => $inspection->is_mismatch,
                'is_temporary' => $inspection->is_temporary,
                'mismatch_reason' => $inspection->mismatch_reason,
                'photo_url' => $inspection->photo_url,
                // 已申报闲置但登记车辆实际停放（正常扣减）
                'idle_period' => $idlePeriod,
                'idle_until' => $idleUntil,
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 导出巡检记录
     */
    public function export(Request $request): BinaryFileResponse|JsonResponse
    {
        $request->validate([
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
            'space_id' => 'nullable|string',
            'inspector_id' => 'nullable|string',
            'is_mismatch' => 'nullable|boolean',
            'keyword' => 'nullable|string|max:50',
        ]);

        try {
            $export = new InspectionExport(
                $request->input('start_date'),
                $request->input('end_date'),
                $request->input('space_id'),
                $request->input('inspector_id'),
                $request->has('is_mismatch') ? $request->boolean('is_mismatch') : null,
                $request->input('keyword')
            );

            return Excel::download($export, InspectionExport::getFileName());
        } catch (\Exception $e) {
            return $this->error('导出失败：'.$e->getMessage(), 400);
        }
    }

    /**
     * 获取巡检记录详情
     */
    public function show($id): JsonResponse
    {
        $inspection = Inspection::with(['space', 'inspector'])->find($id);
        
        if (! $inspection) {
            return $this->error('巡检记录不存在', 404);
        }

        return $this->success($inspection);
    }
}
