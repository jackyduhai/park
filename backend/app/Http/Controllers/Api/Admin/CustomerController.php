<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exports\CustomerExport;
use App\Imports\CustomerImport;
use App\Models\Customer;
use App\Services\OperationLogService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Maatwebsite\Excel\Facades\Excel;

class CustomerController extends AdminBaseController
{
    /**
     * 获取客户列表
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'keyword' => 'nullable|string',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        $query = Customer::withCount('leases')->with(['leases.space', 'vehicles']);

        // 关键词搜索
        if ($request->has('keyword')) {
            $keyword = $request->keyword;
            $query->where(function ($q) use ($keyword) {
                $q->where('name', 'like', "%{$keyword}%")
                    ->orWhere('phone', 'like', "%{$keyword}%")
                    ->orWhere('customer_id', 'like', "%{$keyword}%");
            });
        }

        $total = $query->count();
        $customers = $query->orderBy('created_at', 'desc')
            ->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        $data = $customers->map(function ($customer) {
            // 获取客户的所有车牌号（从vehicles关系获取，而不是只取第一辆）
            $plateNumbers = $customer->vehicles->pluck('plate_number')->filter()->unique()->values()->toArray();
            
            // 获取客户租赁的所有车位列表（包括主车位和额外车位）
            $spaces = $customer->leases->flatMap(function ($lease) {
                $allSpaceIds = array_merge([$lease->space_id], $lease->space_ids ?? []);
                return $allSpaceIds;
            })->filter()->unique()->values()->toArray();
            
            return [
                'id' => $customer->customer_id,
                'name' => $customer->name,
                'phone' => $customer->phone,
                'plate_numbers' => $plateNumbers,
                'plates' => implode(', ', $plateNumbers),
                'spaces' => $spaces,
                'created_at' => $customer->created_at?->format('Y-m-d'),
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 创建客户
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'customer_id' => 'required|string|max:50|unique:customers,customer_id',
            'name' => 'required|string|max:50',
            'phone' => 'required|string|size:11|unique:customers,phone',
        ]);

        // P2-4: 弃用"手机号后6位"等弱口令；改为随机 8 位字母数字，强制首次登录改密
        $defaultPassword = self::generateRandomPassword(8);
        $mustChangePassword = true;

        $validated['password'] = $defaultPassword;
        $validated['must_change_password'] = $mustChangePassword;

        $customer = Customer::create($validated);

        // 记录操作日志（不写明文密码）
        OperationLogService::logCreate(
            'customer',
            $customer->customer_id,
            $customer->only(['customer_id', 'name', 'phone']),
            $request
        );

        // 仅在创建响应中返回一次明文口令，前端需明确告知用户保存
        return $this->success([
            'customer_id' => $customer->customer_id,
            'name' => $customer->name,
            'phone' => $customer->phone,
            'default_password' => $defaultPassword,
            'must_change_password' => $mustChangePassword,
        ], '客户创建成功，请将初始密码告知客户并要求首次登录修改');
    }

    /**
     * 生成随机初始密码（大写+小写+数字，强度可控）
     */
    private static function generateRandomPassword(int $length = 8): string
    {
        $upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
        $lower = 'abcdefghijkmnpqrstuvwxyz';
        $digits = '23456789';
        $all = $upper . $lower . $digits;

        $password = '';
        // 至少各 1 个大写/小写/数字
        $password .= $upper[random_int(0, strlen($upper) - 1)];
        $password .= $lower[random_int(0, strlen($lower) - 1)];
        $password .= $digits[random_int(0, strlen($digits) - 1)];

        for ($i = 3; $i < $length; $i++) {
            $password .= $all[random_int(0, strlen($all) - 1)];
        }

        return str_shuffle($password);
    }

    /**
     * 获取客户详情
     */
    public function show(string $id): JsonResponse
    {
        $customer = Customer::with(['leases.space', 'vehicles'])->find($id);

        if (! $customer) {
            return $this->error('客户不存在', 404);
        }

        $leases = $customer->leases->map(function ($lease) {
            return [
                'lease_id' => $lease->lease_id,
                'space' => [
                    'space_id' => $lease->space?->space_id,
                    'area' => $lease->space?->area,
                ],
                'lease_start_date' => $lease->lease_start_date?->format('Y-m-d'),
                'total_days' => $lease->total_days,
                'status' => $lease->status,
            ];
        });

        $vehicles = $customer->vehicles->map(function ($vehicle) {
            return [
                'vehicle_id' => $vehicle->vehicle_id,
                'plate_number' => $vehicle->plate_number,
                'color' => $vehicle->color,
                'vehicle_type' => $vehicle->vehicle_type,
            ];
        });

        return $this->success([
            'customer_id' => $customer->customer_id,
            'name' => $customer->name,
            'phone' => $customer->phone,
            'created_at' => $customer->created_at?->format('Y-m-d H:i:s'),
            'updated_at' => $customer->updated_at?->format('Y-m-d H:i:s'),
            'leases' => $leases,
            'vehicles' => $vehicles,
        ]);
    }

    /**
     * 更新客户
     */
    public function update(Request $request, string $id): JsonResponse
    {
        // 尝试通过主键查找，如果找不到，尝试通过 customer_id 查找
        $customer = Customer::find($id);
        
        if (! $customer) {
            $customer = Customer::where('customer_id', $id)->first();
        }

        if (! $customer) {
            return $this->error('客户不存在', 404);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:50',
            'phone' => 'required|string|size:11|unique:customers,phone,'.$id.',customer_id',
        ]);

        // 记录变更前的值
        $oldValues = $customer->toArray();

        $customer->update($validated);

        // 记录操作日志
        OperationLogService::logUpdate(
            'customer',
            $customer->customer_id,
            $oldValues,
            $customer->fresh()->toArray(),
            $request
        );

        return $this->success([
            'customer_id' => $customer->customer_id,
            'name' => $customer->name,
            'phone' => $customer->phone,
        ], '客户更新成功');
    }

    /**
     * 删除客户
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $customer = Customer::find($id);

        if (! $customer) {
            return $this->error('客户不存在', 404);
        }

        // 检查是否有活跃租赁
        $activeLeases = $customer->leases()->where('status', 'active')->count();
        if ($activeLeases > 0) {
            return $this->error('该客户有活跃租赁，无法删除', 400);
        }

        // B-05 配套修复：外键已改为 RESTRICT，存在任何历史租约时禁止删除客户，
        // 避免触发数据库层约束异常（500）且保住租约凭证数据
        $totalLeases = $customer->leases()->count();
        if ($totalLeases > 0) {
            return $this->error("该客户存在 {$totalLeases} 条历史租赁记录（业务凭证），为防止数据丢失禁止删除", 400);
        }

        // 记录变更前的值
        $oldValues = $customer->toArray();

        $customer->delete();

        // 记录操作日志
        OperationLogService::logDelete(
            'customer',
            $id,
            $oldValues,
            $request
        );

        return $this->success(null, '客户删除成功');
    }

    /**
     * 重置客户密码（忘记密码时由管理员操作）
     * 生成随机 8 位强密码并要求客户首次登录后修改
     */
    public function resetPassword(Request $request, string $id): JsonResponse
    {
        // 仅超级管理员可重置客户密码（普通管理员无账号管控权）
        $currentAdmin = $this->getAdminUser();
        if (! $currentAdmin || ! $currentAdmin->isSuperAdmin()) {
            return $this->error('无权操作，仅超级管理员可以重置客户密码', 403);
        }

        $customer = Customer::find($id);

        if (! $customer) {
            return $this->error('客户不存在', 404);
        }

        $defaultPassword = self::generateRandomPassword(8);
        $customer->password = $defaultPassword;
        if (array_key_exists('must_change_password', $customer->getAttributes()) || $customer->isFillable('must_change_password')) {
            $customer->must_change_password = true;
        }
        $customer->save();

        // P0-1: 密码重置后清除该用户的所有 Sanctum token，确保旧 token 失效
        $customer->tokens()->delete();

        // 记录操作日志（不写明文密码）
        OperationLogService::logUpdate(
            'customer',
            $customer->customer_id,
            ['action' => 'reset_password'],
            ['action' => 'reset_password', 'must_change_password' => true],
            $request
        );

        return $this->success([
            'customer_id' => $customer->customer_id,
            'default_password' => $defaultPassword,
            'must_change_password' => true,
        ], '密码重置成功，请将初始密码告知客户并要求其首次登录后修改');
    }

    /**
     * Excel导入客户
     */
    public function importExcel(Request $request): JsonResponse
    {
        $request->validate([
            // extensions（按上传文件名扩展名）而非 mimes（按内容猜扩展名）：
            // CSV 内容会被 finfo 判为 text/plain → mimes 恒 422，CSV 导入在所有环境不可用。
            // PHP 类文件仍由 shouldBlockPhpUpload 按扩展名拦截，安全性不变。
            'file' => 'required|file|extensions:xlsx,xls,csv|max:10240',
        ]);

        try {
            $import = new CustomerImport();
            Excel::import($import, $request->file('file'));

            $result = $import->getResult();

            // 记录导入操作日志
            OperationLogService::logImport(
                'customer',
                array_merge($result, ['source' => 'excel']),
                $request
            );

            return $this->success($result, "导入完成，成功 {$result['success']} 条，失败 {$result['failed']} 条");
        } catch (\Exception $e) {
            return $this->error('导入失败：'.$e->getMessage(), 400);
        }
    }

    /**
     * 导出客户数据
     *
     * 对齐前端 ExportModule.exportCustomers：GET /api/admin/customers/export
     */
    public function export(Request $request): BinaryFileResponse|JsonResponse
    {
        $request->validate([
            'keyword' => 'nullable|string|max:50',
        ]);

        try {
            return Excel::download(
                new CustomerExport($request->input('keyword')),
                CustomerExport::getFileName()
            );
        } catch (\Exception $e) {
            return $this->error('导出失败：'.$e->getMessage(), 400);
        }
    }
}
