<?php

namespace App\Services;

use App\Models\OperationLog;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class OperationLogService
{
    /**
     * 记录创建操作日志
     */
    public static function logCreate(
        string $operationObject,
        string $objectId,
        array $newValues,
        ?Request $request = null
    ): OperationLog {
        return self::createLog(
            'create',
            $operationObject,
            $objectId,
            null,
            $newValues,
            $request
        );
    }

    /**
     * 记录更新操作日志
     */
    public static function logUpdate(
        string $operationObject,
        string $objectId,
        array $oldValues,
        array $newValues,
        ?Request $request = null
    ): OperationLog {
        return self::createLog(
            'update',
            $operationObject,
            $objectId,
            $oldValues,
            $newValues,
            $request
        );
    }

    /**
     * 记录删除操作日志
     */
    public static function logDelete(
        string $operationObject,
        string $objectId,
        array $oldValues,
        ?Request $request = null
    ): OperationLog {
        return self::createLog(
            'delete',
            $operationObject,
            $objectId,
            $oldValues,
            null,
            $request
        );
    }

    /**
     * 记录登录操作日志
     */
    public static function logLogin(
        ?string $userType = null,
        ?string $userId = null,
        ?Request $request = null
    ): OperationLog {
        return self::createLog(
            'login',
            'user',
            $userId ?? (string) self::getUserId(),
            null,
            ['login_time' => now()->toDateTimeString()],
            $request,
            $userType
        );
    }

    /**
     * 记录登出操作日志
     */
    public static function logLogout(
        ?string $userType = null,
        ?string $userId = null,
        ?Request $request = null
    ): OperationLog {
        return self::createLog(
            'logout',
            'user',
            $userId ?? (string) self::getUserId(),
            null,
            ['logout_time' => now()->toDateTimeString()],
            $request,
            $userType
        );
    }

    /**
     * 记录导出操作日志
     */
    public static function logExport(
        string $operationObject,
        array $exportParams = [],
        ?Request $request = null
    ): OperationLog {
        return self::createLog(
            'export',
            $operationObject,
            '0',
            null,
            array_merge(['export_time' => now()->toDateTimeString()], $exportParams),
            $request
        );
    }

    /**
     * 记录导入操作日志
     */
    public static function logImport(
        string $operationObject,
        array $importResult,
        ?Request $request = null
    ): OperationLog {
        return self::createLog(
            'import',
            $operationObject,
            '0',
            null,
            array_merge(['import_time' => now()->toDateTimeString()], $importResult),
            $request
        );
    }

    /**
     * 创建操作日志记录
     */
    private static function createLog(
        string $operationType,
        string $operationObject,
        string $objectId,
        ?array $oldValues,
        ?array $newValues,
        ?Request $request,
        ?string $userType = null
    ): OperationLog {
        $request = $request ?? request();

        // 注意：系统使用自定义 token 中间件（Admin/Inspector/CustomerMiddleware），
        // 它们通过 $request->setUserResolver() 注入用户，Auth 门面在这里恒为 null。
        // 历史 bug：只查 Auth 导致 user_id=null，写入 NOT NULL 列失败，
        // 使所有带操作日志的管理端写操作（如创建客户）全部 500。
        $requestUser = $request?->user();
        $user = Auth::user();
        $inspector = Auth::guard('inspector')->user();

        // 确定用户类型和用户ID
        if ($userType === null) {
            $resolved = $requestUser ?? $inspector ?? $user;
            if ($resolved instanceof \App\Models\Admin) {
                $userType = 'admin';
                $userId = (string) $resolved->id;
            } elseif ($resolved instanceof \App\Models\Inspector) {
                $userType = 'inspector';
                $userId = $resolved->inspector_id;
            } elseif ($resolved) {
                $userType = 'customer';
                $userId = $resolved->customer_id ?? ($resolved->id ?? null);
            } else {
                $userType = 'guest';
                $userId = null;
            }
        } else {
            $userId = self::getUserId();
        }

        try {
            return OperationLog::create([
                'user_id' => $userId,
                'user_type' => $userType,
                'operation_type' => $operationType,
                'operation_object' => $operationObject,
                'object_id' => $objectId,
                'old_values' => $oldValues,
                'new_values' => $newValues,
                'ip_address' => $request?->ip(),
                'user_agent' => $request?->userAgent(),
            ]);
        } catch (\Throwable $e) {
            // 日志记录失败不应影响业务操作，仅记录错误
            \Log::error('操作日志写入失败', ['error' => $e->getMessage(), 'object' => $operationObject]);
            return new OperationLog();
        }
    }

    /**
     * 获取当前用户ID
     */
    private static function getUserId(): ?string
    {
        // 优先使用请求级 user resolver（自定义中间件注入），再回退 Auth 门面
        $requestUser = request()?->user();
        if ($requestUser) {
            if ($requestUser instanceof \App\Models\Admin) {
                return (string) $requestUser->id;
            }
            return $requestUser->inspector_id
                ?? $requestUser->customer_id
                ?? (isset($requestUser->id) ? (string) $requestUser->id : null);
        }

        $inspector = Auth::guard('inspector')->user();
        if ($inspector) {
            return $inspector->inspector_id ?? null;
        }

        $user = Auth::user();
        if ($user) {
            return $user->customer_id ?? ($user->id ?? null);
        }

        return null;
    }

    /**
     * 获取操作日志列表（带筛选和分页）
     */
    public static function getLogs(
        ?string $userType = null,
        ?string $operationType = null,
        ?string $operationObject = null,
        ?string $userId = null,
        ?string $startDate = null,
        ?string $endDate = null,
        int $page = 1,
        int $pageSize = 20
    ): array {
        $query = OperationLog::query();

        if ($userType) {
            $query->where('user_type', $userType);
        }

        if ($operationType) {
            $query->where('operation_type', $operationType);
        }

        if ($operationObject) {
            $query->where('operation_object', $operationObject);
        }

        if ($userId) {
            $query->where('user_id', $userId);
        }

        if ($startDate) {
            $query->whereDate('created_at', '>=', $startDate);
        }

        if ($endDate) {
            $query->whereDate('created_at', '<=', $endDate);
        }

        $total = $query->count();
        $logs = $query->orderBy('created_at', 'desc')
            ->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        return [
            'list' => $logs,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'pageSize' => $pageSize,
                'totalPages' => (int) ceil($total / $pageSize),
            ],
        ];
    }
}
