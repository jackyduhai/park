<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\OperationLogService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OperationLogController extends AdminBaseController
{
    /**
     * 获取操作日志列表
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'user_type' => 'nullable|in:inspector,customer,guest,all',
            'operation_type' => 'nullable|in:create,update,delete,login,logout,export,import,all',
            'operation_object' => 'nullable|string',
            'user_id' => 'nullable|string',
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        // 处理筛选参数
        $userType = $request->input('user_type');
        if ($userType === 'all') {
            $userType = null;
        }

        $operationType = $request->input('operation_type');
        if ($operationType === 'all') {
            $operationType = null;
        }

        $result = OperationLogService::getLogs(
            $userType,
            $operationType,
            $request->input('operation_object'),
            $request->input('user_id'),
            $request->input('start_date'),
            $request->input('end_date'),
            $page,
            $pageSize
        );

        // 格式化日志数据
        $data = collect($result['list'])->map(function ($log) {
            return [
                'id' => $log->id,
                'user_id' => $log->user_id,
                'user_type' => $log->user_type,
                'operation_type' => $log->operation_type,
                'operation_type_text' => $this->getOperationTypeText($log->operation_type),
                'operation_object' => $log->operation_object,
                'object_id' => $log->object_id,
                'old_values' => $log->old_values,
                'new_values' => $log->new_values,
                'ip_address' => $log->ip_address,
                'user_agent' => $log->user_agent,
                'created_at' => $log->created_at?->format('Y-m-d H:i:s'),
            ];
        });

        return $this->paginate($data, $result['pagination']['total'], $page, $pageSize);
    }

    /**
     * 获取操作类型文本
     */
    private function getOperationTypeText(string $type): string
    {
        return match ($type) {
            'create' => '创建',
            'update' => '更新',
            'delete' => '删除',
            'login' => '登录',
            'logout' => '登出',
            'export' => '导出',
            'import' => '导入',
            default => $type,
        };
    }

    /**
     * 获取操作类型列表
     */
    public function getOperationTypes(): JsonResponse
    {
        return $this->success([
            ['value' => 'create', 'label' => '创建'],
            ['value' => 'update', 'label' => '更新'],
            ['value' => 'delete', 'label' => '删除'],
            ['value' => 'login', 'label' => '登录'],
            ['value' => 'logout', 'label' => '登出'],
            ['value' => 'export', 'label' => '导出'],
            ['value' => 'import', 'label' => '导入'],
        ]);
    }

    /**
     * 获取操作对象列表
     */
    public function getOperationObjects(): JsonResponse
    {
        return $this->success([
            ['value' => 'parking_space', 'label' => '车位'],
            ['value' => 'customer', 'label' => '客户'],
            ['value' => 'lease', 'label' => '租赁'],
            ['value' => 'space_lease', 'label' => '租约'],
            ['value' => 'temporary_rental', 'label' => '临时出租'],
            ['value' => 'leave_request', 'label' => '闲置申报'],
            ['value' => 'report', 'label' => '异常上报'],
            ['value' => 'inspector', 'label' => '巡检员'],
            ['value' => 'inspection', 'label' => '巡检记录'],
            ['value' => 'admin', 'label' => '管理员'],
            ['value' => 'user', 'label' => '用户'],
            ['value' => 'area', 'label' => '区域'],
        ]);
    }
}
