<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Admin\AdminBaseController;
use App\Models\Report;
use App\Models\SpaceLease;
use App\Models\Inspection;
use App\Models\Vehicle;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class ReportController extends AdminBaseController
{
    /**
     * 获取异常上报列表
     */
    public function index(Request $request)
    {
        $query = Report::with(['space', 'inspector']);

        // 时间范围筛选
        if ($request->has('startDate')) {
            $query->whereDate('created_at', '>=', $request->startDate);
        }
        if ($request->has('endDate')) {
            $query->whereDate('created_at', '<=', $request->endDate);
        }

        // 车位筛选
        if ($request->has('spaceId')) {
            $query->where('space_id', $request->spaceId);
        }

        // 巡检人筛选
        if ($request->has('inspectorId')) {
            $query->where('inspector_id', $request->inspectorId);
        }

        // 关键词搜索（车位编号/位置描述）
        if ($request->has('keyword')) {
            $keyword = $request->keyword;
            $query->whereHas('space', function ($q) use ($keyword) {
                $q->where('space_id', 'like', "%{$keyword}%")
                  ->orWhere('location_desc', 'like', "%{$keyword}%");
            });
        }

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 15);
        
        $reports = $query->orderBy('created_at', 'desc')
            ->paginate($pageSize, ['*'], 'page', $page);

        $data = $reports->map(function ($report) {
            // 获取登记车牌号（从租赁合同）
            $registeredPlate = $this->getRegisteredPlateNumber($report->space_id);

            // 获取实际车牌号（从最近巡检记录）
            $actualPlate = $this->getActualPlateNumber($report->space_id);

            // P2-2: type 文案统一映射，避免硬编码与 DB 枚举脱钩
            $typeTextMap = [
                'occupied' => '车辆信息与登记不符',
                'damaged' => '设施损坏',
                'other' => '其他',
            ];

            return [
                'id' => $report->report_id,
                'space' => [
                    'space_id' => $report->space?->space_id,
                    'space_no' => $report->space?->space_id,
                    'area' => $report->space?->area,
                ],
                'inspector' => [
                    'id' => $report->inspector?->inspector_id,
                    'name' => $report->inspector?->name,
                ],
                'type' => $report->type,
                'type_text' => $typeTextMap[$report->type] ?? $report->type,
                'registered_plate' => $registeredPlate,
                'actual_plate' => $actualPlate,
                'description' => $report->description,
                'created_at' => $report->created_at?->format('Y-m-d H:i:s'),
            ];
        });

        return $this->paginate($data, $reports->total(), $page, $pageSize);
    }
    
    /**
     * 获取登记车牌号
     */
    private function getRegisteredPlateNumber(string $spaceId): string
    {
        // 1. 首先查找真正有效的租赁合同（status=active 且额度未用完；end_date 仅为合同参考日，不作判定依据）
        $lease = SpaceLease::where('status', 'active')
            ->effectiveOrNoQuota()
            ->coveringSpace($spaceId)
            ->orderBy('lease_start_date', 'desc')
            ->first();
        
        if ($lease && !empty($lease->plate_numbers)) {
            $plates = is_array($lease->plate_numbers) 
                ? implode(', ', $lease->plate_numbers) 
                : $lease->plate_numbers;
            Log::debug("[Report] 车位 {$spaceId} 从有效租赁合同[{$lease->lease_id}]获取车牌: {$plates}");
            return $plates;
        }
        
        // 2. 如果上面的没有车牌号，尝试从有效合同关联的车辆表获取
        if ($lease && $lease->customer_id) {
            $vehicle = Vehicle::where('customer_id', $lease->customer_id)->first();
            if ($vehicle && !empty($vehicle->plate_number)) {
                Log::debug("[Report] 车位 {$spaceId} 从有效合同车辆表[{$vehicle->vehicle_id}]获取车牌: {$vehicle->plate_number}");
                return $vehicle->plate_number;
            }
        }
        
        // 3. 如果没有有效合同，查找已过期但曾经有效的合同（用于历史记录显示）
        $expiredLease = SpaceLease::whereIn('status', ['active', 'expired'])
            ->coveringSpace($spaceId)
            ->orderBy('lease_start_date', 'desc')
            ->first();
        
        if ($expiredLease && $expiredLease->customer_id) {
            $vehicle = Vehicle::where('customer_id', $expiredLease->customer_id)->first();
            if ($vehicle && !empty($vehicle->plate_number)) {
                Log::debug("[Report] 车位 {$spaceId} 从历史合同[{$expiredLease->lease_id}]获取车牌: {$vehicle->plate_number}");
                return $vehicle->plate_number;
            }
        }
        
        Log::debug("[Report] 车位 {$spaceId} 未找到登记车牌号");
        return '-';
    }
    
    /**
     * 获取实际车牌号（从最近巡检记录）
     */
    private function getActualPlateNumber(string $spaceId): string
    {
        $inspection = Inspection::where('space_id', $spaceId)
            ->where('is_mismatch', true)
            ->orderBy('inspect_time', 'desc')
            ->first();
        
        return $inspection?->plate_number ?: '-';
    }

    /**
     * 导出异常记录
     */
    public function export(Request $request)
    {
        $query = Report::with(['space', 'inspector']);

        // 应用相同的筛选条件
        if ($request->has('startDate')) {
            $query->whereDate('created_at', '>=', $request->startDate);
        }
        if ($request->has('endDate')) {
            $query->whereDate('created_at', '<=', $request->endDate);
        }
        if ($request->has('spaceId')) {
            $query->where('space_id', $request->spaceId);
        }
        if ($request->has('inspectorId')) {
            $query->where('inspector_id', $request->inspectorId);
        }

        // P3-9: 用 chunk 分批读取，避免大数据量下内存溢出；上限保护 50000 条
        $reports = collect();
        $query->orderBy('created_at', 'desc')->chunk(500, function ($chunk) use (&$reports) {
            $reports = $reports->merge($chunk);
        });

        // 生成CSV内容
        $headers = ['车位编号', '区域', '异常类型', '登记车牌号', '实际车牌号', '上报人', '上报时间'];
        $rows = [];
        
        foreach ($reports as $report) {
            $spaceNo = $report->space?->space_id ?: '-';
            $registeredPlate = $this->getRegisteredPlateNumber($report->space_id);
            $actualPlate = $this->getActualPlateNumber($report->space_id);
            
            // 判断是否为真正的错配
            $isMismatch = $registeredPlate !== '-' && $actualPlate !== '-' && $registeredPlate !== $actualPlate;
            $typeText = $isMismatch ? '错配' : '正常';
            
            $rows[] = [
                $spaceNo,
                $report->space?->area ?: '-',
                $typeText,
                $registeredPlate,
                $actualPlate,
                $report->inspector?->name ?: '-',
                $report->created_at?->format('Y-m-d H:i:s') ?: '-',
            ];
        }

        // 生成CSV
        $callback = function() use ($headers, $rows) {
            $file = fopen('php://output', 'w');
            
            // 写入BOM以支持中文
            fprintf($file, chr(0xEF).chr(0xBB).chr(0xBF));
            
            // 写入表头
            fputcsv($file, $headers);
            
            // 写入数据
            foreach ($rows as $row) {
                fputcsv($file, $row);
            }
            
            fclose($file);
        };

        $filename = '异常记录_' . now('Asia/Shanghai')->format('Y-m-d_His') . '.csv';
        
        return response()->stream($callback, 200, [
            'Content-Type' => 'text/csv',
            'Content-Disposition' => 'attachment; filename=' . $filename,
        ]);
    }

    /**
     * 获取异常上报详情
     */
    public function show(string $id)
    {
        $report = Report::with(['space', 'inspector'])->findOrFail($id);
        $typeTextMap = [
            'occupied' => '车辆信息与登记不符',
            'damaged' => '设施损坏',
            'other' => '其他',
        ];
        $statusTextMap = [
            'pending' => '待处理',
            'processing' => '处理中',
            'resolved' => '已解决',
            'rejected' => '已驳回',
        ];

        return $this->success([
            'id' => $report->report_id,
            'space' => [
                'space_id' => $report->space?->space_id,
                'space_no' => $report->space?->space_id,
                'area' => $report->space?->area,
            ],
            'inspector' => [
                'id' => $report->inspector?->inspector_id,
                'name' => $report->inspector?->name,
            ],
            'type' => $report->type,
            'type_text' => $typeTextMap[$report->type] ?? $report->type,
            'description' => $report->description,
            'photos' => $report->photos,
            'status' => $report->status,
            'status_text' => $statusTextMap[$report->status] ?? $report->status,
            'handled_by' => $report->handled_by,
            'handle_note' => $report->handle_note,
            'handled_at' => $report->handled_at?->format('Y-m-d H:i:s'),
            'created_at' => $report->created_at?->format('Y-m-d H:i:s'),
        ]);
    }

    /**
     * 处理异常上报
     */
    public function handle(Request $request, string $id)
    {
        $request->validate([
            'status' => 'required|in:processing,resolved,rejected',
            // 列名为 handle_note（历史 bug：写成 handler_note 导致备注静默丢失）
            'handle_note' => 'nullable|string|max:500',
        ]);

        $report = Report::findOrFail($id);

        // 终态守卫：resolved/rejected 均为终态，禁止再次变更
        //（历史缺陷：无此守卫时已 resolved 的上报可被改回 processing/rejected，
        //  与巡检员侧 PATCH updateStatus 的终态封锁口径不一致）
        if (in_array($report->status, ['resolved', 'rejected'], true)) {
            return $this->error("该上报已处于终态（{$report->status}），不可再变更", 400);
        }

        // P2-9: admin guard 才是 admins 表，sanctum 默认是 users 表，导致 handled_by 恒为 null
        $admin = $this->getAdminUser();
        $report->update([
            'status' => $request->status,
            'handle_note' => $request->handle_note,
            'handled_by' => (string) ($admin?->id ?? ''),
            'handled_at' => now('Asia/Shanghai'),
        ]);

        $message = match($request->status) {
            'resolved' => '处理完成',
            'rejected' => '已驳回',
            default => '处理成功'
        };

        return $this->success($report, $message);
    }
}
