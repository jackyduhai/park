<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exports\SpaceExport;
use App\Imports\SpaceImport;
use App\Models\ParkingSpace;
use App\Services\LeaseAvailabilityService;
use App\Services\OperationLogService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Maatwebsite\Excel\Facades\Excel;

class SpaceController extends AdminBaseController
{
    private LeaseAvailabilityService $availability;

    public function __construct(LeaseAvailabilityService $availability)
    {
        $this->availability = $availability;
    }

    /**
     * 查询车位在指定租期内的可用状态
     *
     * 供后台「新建租赁 / 编辑租赁」使用。由服务端统一判定，
     * 避免前端依赖分页缓存做业务判断导致漏检。
     */
    public function availability(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'start_date' => 'required|date_format:Y-m-d',
            'end_date' => 'required|date_format:Y-m-d|after_or_equal:start_date',
            'exclude_lease_id' => 'nullable|string|max:64',
        ]);

        try {
            $spaces = $this->availability->getAvailability(
                $validated['start_date'],
                $validated['end_date'],
                $validated['exclude_lease_id'] ?? null
            );
        } catch (\Throwable $e) {
            \Log::error('Query space availability failed', [
                'params' => $validated,
                'error' => $e->getMessage(),
            ]);

            return $this->error('查询车位可用性失败，请稍后重试', 500);
        }

        return $this->success([
            'list' => $spaces,
            'total' => count($spaces),
            'summary' => [
                'available' => count(array_filter($spaces, fn ($s) => $s['status'] === 'available')),
                'occupied' => count(array_filter($spaces, fn ($s) => $s['status'] === 'occupied')),
                'self' => count(array_filter($spaces, fn ($s) => $s['status'] === 'self')),
            ],
        ]);
    }

    /**
     * 查询车位当前生效中的租约
     *
     * 供后台「新建临时出租」使用：临时出租必须挂在一条有效租约下，
     * 否则会绕过租户额度体系（车牌白名单免检免扣费）。前端只需填车位号，
     * 由服务端解析出 lease_id，避免要求管理员手工去查租约 ID。
     */
    public function activeLease(Request $request, string $spaceId): JsonResponse
    {
        $space = ParkingSpace::where('space_id', $spaceId)->first();
        if (! $space) {
            return $this->error('车位不存在', 404);
        }

        // 统一口径（BUG-016）：coveringSpace 覆盖主车位 + space_ids 附加车位，
        // 取代原全表扫描 first(fn in allSpaceIds())；同车位多条租约时取最新
        $lease = \App\Models\SpaceLease::where('status', 'active')
            ->coveringSpace($spaceId)
            ->with('customer')
            ->orderByDesc('lease_start_date')
            ->first();

        if (! $lease) {
            return $this->error('该车位当前没有生效中的租约，无法创建临时出租', 404);
        }

        return $this->success([
            'lease_id' => $lease->lease_id,
            'space_id' => $spaceId,
            'customer_name' => $lease->customer->name ?? null,
            'start_date' => $lease->lease_start_date?->format('Y-m-d'),
            'end_date' => $lease->end_date?->format('Y-m-d') ?? $lease->contract_end_date,
        ]);
    }

    /**
     * 获取车位列表
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'area' => 'nullable|string',
            'status' => 'nullable|in:leased,available',
            'keyword' => 'nullable|string',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        // BUG-016：lease hasOne 只匹配主车位，附加车位场景改用 mapBySpace 统一映射
        $query = ParkingSpace::query();

        // 区域筛选
        if ($request->has('area')) {
            $query->where('area', $request->area);
        }

        // 候选空间集合（先按区域收窄），供下方「覆盖口径」计算被占用车位集合
        $candidateIds = (clone $query)->pluck('space_id')->all();

        // BUG-017 / DEFECT_PATTERNS §四.1：状态筛选原用 whereHas('lease') 只匹配主 space_id，
        // 会漏掉多车位租约的附加车位（space_ids）。统一用 coveringAnySpace 取覆盖这些车位的
        // active 租约，按 allSpaceIds 展开后与候选集相交，得到「被占用」车位集合。
        $coveredIds = $candidateIds === []
            ? []
            : \App\Models\SpaceLease::where('status', 'active')
                ->coveringAnySpace($candidateIds)
                ->get()
                ->flatMap(fn ($l) => $l->allSpaceIds())
                ->unique()
                ->intersect($candidateIds)
                ->values()
                ->all();

        // 状态筛选（覆盖口径）
        if ($request->has('status')) {
            if ($request->status === 'leased') {
                // coveredIds 为空时用 [null] 保证零命中（space_id 非空，in(null) 永不匹配）
                $query->whereIn('space_id', $coveredIds !== [] ? $coveredIds : [null]);
            } else {
                // available：未被任何 active 租约覆盖。coveredIds 为空则所有车位均可，无需约束
                if ($coveredIds !== []) {
                    $query->whereNotIn('space_id', $coveredIds);
                }
            }
        }

        // 关键词搜索（覆盖口径）
        if ($request->has('keyword')) {
            $keyword = $request->keyword;
            // 客户名命中关键字的 active 租约，展开 allSpaceIds 得到应命中的车位（含附加车位）
            $matchedSpaceIds = \App\Models\SpaceLease::where('status', 'active')
                ->whereHas('customer', function ($q) use ($keyword) {
                    $q->where('name', 'like', "%{$keyword}%");
                })
                ->get()
                ->flatMap(fn ($l) => $l->allSpaceIds())
                ->unique()
                ->values()
                ->all();

            $query->where(function ($q) use ($keyword, $matchedSpaceIds) {
                $q->where('space_id', 'like', "%{$keyword}%")
                    ->orWhere('location_desc', 'like', "%{$keyword}%");
                // 仅当覆盖口径命中时才追加，避免空 IN () 非法 SQL
                if ($matchedSpaceIds !== []) {
                    $q->orWhereIn('space_id', $matchedSpaceIds);
                }
            });
        }

        $total = $query->count();
        $spaces = $query->orderBy('area')
            ->orderBy('space_id')
            ->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        // BUG-016：统一「车位 → 生效租约」映射（主车位 + space_ids 附加车位）
        $leaseBySpace = \App\Models\SpaceLease::mapBySpace(
            $spaces->pluck('space_id')->all(),
            ['customer.vehicles', 'vehicle']
        );

        $data = $spaces->map(function ($space) use ($leaseBySpace) {
            $lease = $leaseBySpace->get($space->space_id);

            // 计算租赁结束日期
            $endDate = null;
            if ($lease && $lease->lease_start_date) {
                $endDate = $lease->lease_start_date->copy()->addDays($lease->total_days)->format('Y-m-d');
            }

            return [
                'id' => $space->space_id,
                'space_no' => $space->space_id,
                'area' => $space->area,
                'location_desc' => $space->location_desc,
                'status' => $lease ? 'leased' : 'available',
                'current_lease' => $lease ? [
                    'customer' => [
                        'customer_id' => $lease->customer?->customer_id,
                        'name' => $lease->customer?->name,
                        'phone' => $lease->customer?->phone,
                    ],
                    // 取本租约绑定的车辆（原实现取客户第一辆车，多车客户会显示错误车牌）
                    'plate_number' => $lease->vehicle?->plate_number
                        ?? $lease->customer?->vehicles?->first()?->plate_number,
                    'end_date' => $endDate,
                ] : null,
                'created_at' => $space->created_at?->format('Y-m-d H:i:s'),
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 创建车位
     */
    public function store(Request $request): JsonResponse
    {
        \Log::info('创建车位请求', $request->all());
        
        try {
            $validated = $request->validate([
                'space_id' => 'required|string|max:20|unique:parking_spaces,space_id',
                'area' => 'required|string|max:50',
                'location_desc' => 'nullable|string|max:200',
            ]);

            \Log::info('创建车位验证通过', $validated);

            $space = ParkingSpace::create([
                'space_id' => $validated['space_id'],
                'area' => $validated['area'],
                'location_desc' => $validated['location_desc'] ?? null,
                'status' => 'vacant',
            ]);

            \Log::info('车位创建成功', ['space_id' => $space->space_id]);

            return $this->success([
                'space_id' => $space->space_id,
                'area' => $space->area,
                'location_desc' => $space->location_desc,
                'status' => $space->status,
            ], '车位创建成功');
        } catch (\Illuminate\Validation\ValidationException $e) {
            \Log::error('创建车位验证失败', ['errors' => $e->errors()]);
            return $this->error('验证失败: ' . json_encode($e->errors()), 422);
        } catch (\Exception $e) {
            \Log::error('创建车位异常', ['message' => $e->getMessage(), 'trace' => $e->getTraceAsString()]);
            return $this->error('创建失败: ' . $e->getMessage(), 500);
        }
    }

    /**
     * 获取车位详情
     */
    public function show(string $id): JsonResponse
    {
        $space = ParkingSpace::with(['inspections'])->find($id);

        if (! $space) {
            return $this->error('车位不存在', 404);
        }

        // BUG-016：lease hasOne 只匹配主车位，附加车位用 coveringSpace 单查
        $lease = \App\Models\SpaceLease::where('status', 'active')
            ->coveringSpace($id)
            ->with(['customer', 'vehicle'])
            ->orderByDesc('lease_start_date')
            ->first();

        // BUG-017：leases_history 原用 leases hasMany 仅匹配主 space_id，附加车位的租约历史会漏。
        // 改用 coveringSpace 取覆盖该车位（主+附加）的全部租约历史。
        $leasesHistory = \App\Models\SpaceLease::where(function ($q) use ($id) {
            $q->where('space_id', $id)->orWhereJsonContains('space_ids', $id);
        })->with('customer')->orderByDesc('lease_start_date')->get();

        return $this->success([
            'space_id' => $space->space_id,
            'area' => $space->area,
            'location_desc' => $space->location_desc,
            'status' => $lease ? 'leased' : 'available',
            'current_lease' => $lease ? [
                'lease_id' => $lease->lease_id,
                'customer' => [
                    'customer_id' => $lease->customer?->customer_id,
                    'name' => $lease->customer?->name,
                    'phone' => $lease->customer?->phone,
                ],
                'lease_start_date' => $lease->lease_start_date?->format('Y-m-d'),
                'total_days' => $lease->total_days,
            ] : null,
            'leases_history' => $leasesHistory->map(function ($lease) {
                return [
                    'lease_id' => $lease->lease_id,
                    'customer_name' => $lease->customer?->name,
                    'lease_start_date' => $lease->lease_start_date?->format('Y-m-d'),
                    'total_days' => $lease->total_days,
                    'status' => $lease->status,
                ];
            }),
            'created_at' => $space->created_at?->format('Y-m-d H:i:s'),
            'updated_at' => $space->updated_at?->format('Y-m-d H:i:s'),
        ]);
    }

    /**
     * 更新车位
     */
    public function update(Request $request, string $id): JsonResponse
    {
        $space = ParkingSpace::find($id);

        if (! $space) {
            return $this->error('车位不存在', 404);
        }

        $validated = $request->validate([
            'area' => 'required|string|max:50',
            'location_desc' => 'nullable|string|max:200',
        ]);

        $space->update($validated);

        return $this->success([
            'space_id' => $space->space_id,
            'area' => $space->area,
            'location_desc' => $space->location_desc,
        ], '车位更新成功');
    }

    /**
     * 删除车位
     *
     * B-05 修复：原先只拦截「活跃租约」，历史租约/巡检记录/异常上报会被
     * 外键 CASCADE 静默物理删除（不可逆丢失业务凭证）。现改为：
     * 任何存在历史数据的车位一律拒绝删除，并写入操作日志。
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $space = ParkingSpace::find($id);

        if (! $space) {
            return $this->error('车位不存在', 404);
        }

        // 检查活跃租赁（业务占用）——BUG-016：coveringSpace 覆盖附加车位场景
        if (\App\Models\SpaceLease::where('status', 'active')->coveringSpace($id)->exists()) {
            return $this->error('该车位有活跃租赁，无法删除', 400);
        }

        // B-05: 检查任何历史数据（历史租约 / 巡检记录 / 异常上报 / 临时出租 / 闲置申报）
        // BUG-017：coveringSpace 覆盖主车位 + space_ids 附加车位
        $leaseCount = \App\Models\SpaceLease::coveringSpace($id)->count();
        $inspectionCount = \App\Models\Inspection::where('space_id', $id)->count();
        $reportCount = \App\Models\Report::where('space_id', $id)->count();
        // 补上注释里声明、代码里漏掉的两张表：临时出租授权与闲置申报
        $temporaryRentalCount = \App\Models\TemporaryRental::where('space_id', $id)->count();
        $leaveRequestCount = \App\Models\LeaveRequest::where('space_id', $id)->count();

        if ($leaseCount > 0 || $inspectionCount > 0 || $reportCount > 0
            || $temporaryRentalCount > 0 || $leaveRequestCount > 0) {
            $parts = [];
            if ($leaseCount > 0) {
                $parts[] = "历史租约 {$leaseCount} 条";
            }
            if ($inspectionCount > 0) {
                $parts[] = "巡检记录 {$inspectionCount} 条";
            }
            if ($reportCount > 0) {
                $parts[] = "异常上报 {$reportCount} 条";
            }
            if ($temporaryRentalCount > 0) {
                $parts[] = "临时出租 {$temporaryRentalCount} 条";
            }
            if ($leaveRequestCount > 0) {
                $parts[] = "闲置申报 {$leaveRequestCount} 条";
            }

            return $this->error(
                '该车位存在业务凭证数据（' . implode('、', $parts) . '），为防止数据丢失禁止删除；如需停用请将车位状态改为 disabled',
                400
            );
        }

        \DB::transaction(function () use ($space, $request, $id) {
            $space->delete();

            // 补齐审计痕迹
            \App\Services\OperationLogService::logDelete(
                'parking_space',
                $id,
                [
                    'space_id' => $id,
                    'area' => $space->area,
                    'location_desc' => $space->location_desc,
                ],
                $request
            );
        });

        return $this->success(null, '车位删除成功');
    }

    /**
     * 批量导入车位（JSON格式）
     */
    public function batchImport(Request $request): JsonResponse
    {
        $request->validate([
            'spaces' => 'required|array',
            'spaces.*.space_id' => 'required|string|max:20',
            'spaces.*.area' => 'required|string|max:50',
            'spaces.*.location_desc' => 'nullable|string|max:200',
        ]);

        $spaces = $request->input('spaces');
        $success = 0;
        $failed = 0;
        $errors = [];

        foreach ($spaces as $index => $spaceData) {
            try {
                // 检查是否已存在
                $exists = ParkingSpace::where('space_id', $spaceData['space_id'])->exists();
                if ($exists) {
                    $failed++;
                    $errors[] = "第".($index + 1)."行：车位编号 {$spaceData['space_id']} 已存在";
                    continue;
                }

                ParkingSpace::create([
                    'space_id' => $spaceData['space_id'],
                    'area' => $spaceData['area'],
                    'location_desc' => $spaceData['location_desc'] ?? null,
                    'status' => 'vacant',
                ]);
                $success++;
            } catch (\Exception $e) {
                $failed++;
                $errors[] = "第".($index + 1)."行：{$e->getMessage()}";
            }
        }

        // 记录导入操作日志
        OperationLogService::logImport(
            'parking_space',
            [
                'success' => $success,
                'failed' => $failed,
                'total' => $success + $failed,
                'source' => 'json_batch',
            ],
            $request
        );

        return $this->success([
            'success' => $success,
            'failed' => $failed,
            'errors' => $errors,
        ], "导入完成，成功 {$success} 条，失败 {$failed} 条");
    }

    /**
     * Excel导入车位
     */
    public function importExcel(Request $request): JsonResponse
    {
        $request->validate([
            // extensions（按上传文件名扩展名）而非 mimes（按内容猜扩展名）：
            // CSV 内容被 finfo 判为 text/plain → mimes 恒 422，CSV 导入在所有环境不可用
            'file' => 'required|file|extensions:xlsx,xls,csv|max:10240',
        ]);

        try {
            $import = new SpaceImport();
            Excel::import($import, $request->file('file'));

            $result = $import->getResult();

            // 记录导入操作日志
            OperationLogService::logImport(
                'parking_space',
                array_merge($result, ['source' => 'excel']),
                $request
            );

            return $this->success($result, "导入完成，成功 {$result['success']} 条，失败 {$result['failed']} 条");
        } catch (\Exception $e) {
            return $this->error('导入失败：'.$e->getMessage(), 400);
        }
    }

    /**
     * 导出车位数据
     *
     * 对齐前端 ExportModule.exportSpaces：GET /api/admin/spaces/export
     */
    public function export(Request $request): BinaryFileResponse|JsonResponse
    {
        $request->validate([
            'area' => 'nullable|string|max:50',
            'keyword' => 'nullable|string|max:50',
        ]);

        try {
            return Excel::download(
                new SpaceExport($request->input('area'), $request->input('keyword')),
                SpaceExport::getFileName()
            );
        } catch (\Exception $e) {
            return $this->error('导出失败：'.$e->getMessage(), 400);
        }
    }
}
