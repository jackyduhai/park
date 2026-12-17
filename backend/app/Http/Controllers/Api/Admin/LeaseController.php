<?php

namespace App\Http\Controllers\Api\Admin;

use App\Imports\LeaseBundleImport;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Services\LeaseAvailabilityService;
use App\Services\LeaseService;
use App\Services\OperationLogService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Maatwebsite\Excel\Facades\Excel;

class LeaseController extends AdminBaseController
{
    /**
     * 租期可用性服务（占用冲突统一判定）
     */
    protected LeaseAvailabilityService $availability;

    /**
     * 租约领域服务（创建租约的唯一实现）
     */
    protected LeaseService $leases;

    public function __construct(LeaseAvailabilityService $availability, LeaseService $leases)
    {
        $this->availability = $availability;
        $this->leases = $leases;
    }

    /**
     * 获取租赁列表
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'status' => 'nullable|in:active,expiring,expired',
            'keyword' => 'nullable|string',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        $query = SpaceLease::with(['customer.vehicles', 'space']);

        // 状态筛选（额度口径：剩余额度 = total_days - used_days）
        // 不使用 end_date，与 SpaceLease::isExpired() / UpdateExpiredLeases 保持一致
        if ($request->has('status')) {
            switch ($request->status) {
                case 'active':
                    $query->where('status', 'active')
                          ->effectiveOrNoQuota();
                    break;
                case 'expiring':
                    $query->where('status', 'active')
                          ->where('total_days', '>', 0)
                          ->notExhausted()
                          ->expiringWithin(7);
                    break;
                case 'expired':
                    $query->where(function ($q) {
                        $q->where('status', 'expired')
                          ->orWhere(function ($q2) {
                              $q2->where('total_days', '>', 0)
                                 ->exhausted();
                          });
                    });
                    break;
            }
        }

        // 关键词搜索
        if ($request->has('keyword')) {
            $keyword = $request->keyword;
            $query->where(function ($q) use ($keyword) {
                $q->whereHas('customer', function ($q) use ($keyword) {
                    $q->where('name', 'like', "%{$keyword}%")
                        ->orWhere('phone', 'like', "%{$keyword}%");
                })
                    ->orWhereHas('vehicle', function ($q) use ($keyword) {
                        $q->where('plate_number', 'like', "%{$keyword}%");
                    })
                    ->orWhereHas('space', function ($q) use ($keyword) {
                        $q->where('space_id', 'like', "%{$keyword}%");
                    });
            });
        }

        $total = $query->count();
        $leases = $query->orderBy('created_at', 'desc')
            ->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        $data = $leases->map(function ($lease) {
            $remainingDays = $lease->remaining_days;
            // B-11: 人工退租（terminated）与自然到期（expired）分开呈现
            $status = $lease->status === 'terminated'
                ? 'terminated'
                : ($lease->isExpired() ? 'expired' : ($lease->isExpiringSoon() ? 'expiring' : 'active'));

            // 优先使用存储在租赁中的plate_numbers数组
            $plateNumbers = $lease->plate_numbers ?? [];
            $plateNumber = is_array($plateNumbers) && count($plateNumbers) > 0 
                ? implode(', ', $plateNumbers) 
                : ($lease->customer?->vehicles?->first()?->plate_number ?? '-');

            // 获取所有车位ID
            $allSpaceIds = array_merge([$lease->space_id], $lease->space_ids ?? []);
            
            // 获取所有车位显示文本
            $allSpacesText = implode(', ', $allSpaceIds);
            
            return [
                'id' => $lease->lease_id,
                'customer' => [
                    'name' => $lease->customer?->name,
                    'phone' => $lease->customer?->phone,
                ],
                'space' => [
                    'space_id' => $lease->space?->space_id,
                    'space_no' => $allSpacesText,
                ],
                'spaces' => array_map(function($spaceId) {
                    return [
                        'space_id' => $spaceId,
                        'space_no' => $spaceId,
                    ];
                }, $allSpaceIds),
                'space_ids' => $allSpaceIds,
                'plate_number' => $plateNumber,
                // 原始车牌数组：管理端编辑表单按数组回填，
                // 若只回传逗号拼接的 plate_number，多车牌会被合成一个脏元素存回库
                'plate_numbers' => $plateNumbers,
                'start_date' => $lease->lease_start_date?->format('Y-m-d'),
                'end_date' => $lease->end_date?->format('Y-m-d') ?? $lease->lease_start_date?->copy()->addDays($lease->total_days)->format('Y-m-d'),
                'remaining_days' => $remainingDays,
                'used_days' => (int) ($lease->used_days ?? 0),
                // 合同参考截止日（仅作展示，不作为过期依据）
                'contract_end_date' => $lease->contract_end_date,
                'status' => $status,
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 创建租赁（支持多车牌多车位）
     */
    public function store(Request $request): JsonResponse
    {
        try {
            $validated = $request->validate([
                'customer_name' => 'required|string|max:50',
                'phone' => 'required|string|max:20',
                'plate_numbers' => 'required|array|min:1',
                'plate_numbers.*' => 'required|string|max:50',
                'space_ids' => 'required|array|min:1',
                'space_ids.*' => 'required|string|exists:parking_spaces,space_id',
                'lease_start_date' => 'required|date',
                'lease_end_date' => 'required|date|after_or_equal:lease_start_date',
                // B-08: 金额增加上限（decimal(10,2) 容量），并接入操作日志留痕
                'total_amount' => 'nullable|numeric|min:0|max:99999999',
            ]);

            // 建租约逻辑已抽到 LeaseService::create（全项目唯一实现）：
            // 并发锁、可用性校验、客户/车辆复用、车位状态翻转都在其中。
            // 一体化导入（LeaseBundleImport）复用同一方法，避免出现第二套口径
            //（本项目曾因同一业务多处实现产生过三套 used_days 口径的缺陷）。
            $lease = $this->leases->create([
                'customer_name' => $validated['customer_name'],
                'phone' => $validated['phone'],
                'plate_numbers' => $validated['plate_numbers'],
                'space_ids' => $validated['space_ids'],
                'lease_start_date' => $validated['lease_start_date'],
                'lease_end_date' => $validated['lease_end_date'],
                'total_amount' => $validated['total_amount'] ?? null,
            ]);

            // B-08: 创建租约写入操作日志（金额等字段变更留痕）
            OperationLogService::logCreate(
                'space_lease',
                $lease->lease_id,
                [
                    'customer_id' => $lease->customer_id,
                    'space_ids' => $validated['space_ids'],
                    'plate_numbers' => $validated['plate_numbers'],
                    'lease_start_date' => $validated['lease_start_date'],
                    'total_days' => $lease->total_days,
                    'total_amount' => $validated['total_amount'] ?? null,
                ],
                $request
            );

            return $this->success([
                'lease_id' => $lease->lease_id,
                'customer_id' => $lease->customer_id,
                'customer_name' => $lease->customer->name ?? '',
                'space_ids' => $validated['space_ids'],
                'plate_numbers' => $validated['plate_numbers'],
                'lease_start_date' => $lease->lease_start_date->format('Y-m-d'),
                'lease_end_date' => $validated['lease_end_date'],
                'total_days' => $lease->total_days,
            ], '租赁创建成功');
        } catch (\Illuminate\Contracts\Cache\LockTimeoutException $e) {
            return $this->error('车位正在被其他操作处理，请稍后重试', 409);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return $this->error($e->validator->errors()->first(), 422);
        } catch (\InvalidArgumentException $e) {
            // 服务内校验（手机号格式、起止日期等）
            return $this->error($e->getMessage(), 422);
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 400);
        } catch (\Throwable $e) {
            // P3-1: 异常堆栈不再返回前端，仅记日志
            \Log::error('Lease store failed', ['error' => $e->getMessage(), 'trace' => $e->getTraceAsString()]);
            return $this->error('租赁创建失败，请稍后重试', 500);
        }
    }

    /**
     * 一体化导入：客户 + 车牌 + 租约
     *
     * 一行数据 = 一个客户 + 若干车牌 + 若干车位 + 一段租期，直接落一条可用租约。
     * 与「客户导入」「车位导入」的分工：本接口建租约，因此要求车位已存在
     *（车位请先用「车位导入模板」建好；车位不存在时该行会给出明确提示）。
     *
     * 租约落库复用 LeaseService::create，与手工建租约完全同一实现。
     */
    public function importBundle(Request $request): JsonResponse
    {
        $request->validate([
            // extensions（按上传文件名扩展名）而非 mimes（按内容猜扩展名）：
            // CSV 内容被 finfo 判为 text/plain → mimes 恒 422，CSV 导入在所有环境不可用
            'file' => 'required|file|extensions:xlsx,xls,csv|max:10240',
        ]);

        try {
            $import = new LeaseBundleImport();
            Excel::import($import, $request->file('file'));

            $result = $import->getResult();

            // 导入属于批量写操作，按其他导入接口的惯例记录操作日志
            OperationLogService::logImport(
                'space_lease',
                array_merge($result, ['source' => 'excel', 'mode' => 'bundle']),
                $request
            );

            return $this->success($result, "导入完成，成功 {$result['success']} 条，失败 {$result['failed']} 条");
        } catch (\Exception $e) {
            return $this->error('导入失败：'.$e->getMessage(), 400);
        }
    }

    /**
     * 获取租赁详情
     */
    public function show(string $id): JsonResponse
    {
        $lease = SpaceLease::with(['customer', 'space', 'vehicle'])->find($id);

        if (! $lease) {
            return $this->error('租赁记录不存在', 404);
        }

        $remainingDays = $lease->remaining_days;
        // B-11: 人工退租（terminated）与自然到期（expired）分开呈现
        $status = $lease->status === 'terminated'
            ? 'terminated'
            : ($lease->isExpired() ? 'expired' : ($lease->isExpiringSoon() ? 'expiring' : 'active'));

        return $this->success([
            'lease_id' => $lease->lease_id,
            'customer' => [
                'customer_id' => $lease->customer?->customer_id,
                'name' => $lease->customer?->name,
                'phone' => $lease->customer?->phone,
            ],
            'space' => [
                'space_id' => $lease->space?->space_id,
                'area' => $lease->space?->area,
                'location_desc' => $lease->space?->location_desc,
            ],
            'vehicle' => [
                'vehicle_id' => $lease->vehicle?->vehicle_id,
                'plate_number' => $lease->vehicle?->plate_number,
                'color' => $lease->vehicle?->color,
                'vehicle_type' => $lease->vehicle?->vehicle_type,
            ],
            'lease_start_date' => $lease->lease_start_date?->format('Y-m-d'),
            'end_date' => $lease->end_date?->format('Y-m-d') ?? $lease->lease_start_date?->copy()->addDays($lease->total_days)->format('Y-m-d'),
            'total_days' => $lease->total_days,
            'remaining_days' => $remainingDays,
            'status' => $status,
            'created_at' => $lease->created_at?->format('Y-m-d H:i:s'),
        ]);
    }

    /**
     * 更新租赁
     */
    public function update(Request $request, string $id): JsonResponse
    {
        \Log::info('Lease update called', ['id' => $id, 'method' => $request->method(), 'all' => $request->all()]);
        
        $lease = SpaceLease::find($id);

        if (! $lease) {
            \Log::error('Lease not found', ['id' => $id]);
            return $this->error('租赁记录不存在', 404);
        }

        try {
            $validated = $request->validate([
                'customer_name' => 'nullable|string|max:50',
                'phone' => 'nullable|string|max:20',
                'plate_numbers' => 'nullable|array',
                'plate_numbers.*' => 'string|max:50',
                'space_ids' => 'nullable|array',
                'space_ids.*' => 'string|exists:parking_spaces,space_id',
                // P2-12 修复：起止日期改为可选，仅修改车牌/客户信息时不再强制回传日期
                'lease_start_date' => 'nullable|date|required_with:lease_end_date',
                'lease_end_date' => 'nullable|date|required_with:lease_start_date|after_or_equal:lease_start_date',
                // B-08: 金额增加上限，并接入操作日志留痕
                'total_amount' => 'nullable|numeric|min:0|max:99999999',
            ]);

            // P2-8: 原子锁 + 事务保证车位状态与租约一起变更（SQLite 无行锁，必须应用层串行化）
            $lockTargets = !empty($validated['space_ids'])
                ? $validated['space_ids']
                : array_merge([$lease->space_id], $lease->space_ids ?? []);
            $locks = [];
            foreach (array_unique($lockTargets) as $spaceId) {
                $lock = \Illuminate\Support\Facades\Cache::lock('lease_create_' . $spaceId, 10);
                $locks[] = $lock;
                $lock->block(3);
            }

            $result = DB::transaction(function () use ($request, $lease, $validated) {
                $updateData = [];

                // P2-12: 仅当同时传入起止日期时才重算 total_days
                if (!empty($validated['lease_start_date']) && !empty($validated['lease_end_date'])) {
                    // total_days 以起止日期重新计算，保证与 end_date 生成列一致
                    //（接受客户端传入的 total_days 会造成 end_date 与合同到期日不一致）
                    $startDate = Carbon::parse($validated['lease_start_date'])->startOfDay();
                    $endDate = Carbon::parse($validated['lease_end_date'])->startOfDay();
                    $totalDays = (int) $startDate->diffInDays($endDate);

                    // B-09 修复：新租期天数不得小于已使用天数，防止租约被静默判死
                    $usedDays = (int) ($lease->used_days ?? 0);
                    if ($totalDays < $usedDays) {
                        throw new \RuntimeException(
                            "新租期总天数（{$totalDays} 天）不能小于已使用天数（{$usedDays} 天），"
                            . '如需提前结束请使用退租功能'
                        );
                    }

                    $updateData['lease_start_date'] = $validated['lease_start_date'];
                    $updateData['total_days'] = $totalDays;
                }

                // 合同金额：只有显式传了才覆盖（不传视为不变更）
                if (array_key_exists('total_amount', $validated) && $validated['total_amount'] !== null) {
                    $updateData['total_amount'] = $validated['total_amount'];
                }

                $oldSpaceIds = array_merge([$lease->space_id], $lease->space_ids ?? []);

                // 更新车牌号
                if (!empty($validated['plate_numbers'])) {
                    $updateData['plate_numbers'] = $validated['plate_numbers'];
                }

                // 更新客户信息（历史 bug：customer_name/phone 校验后被忽略）
                if (!empty($validated['phone']) || !empty($validated['customer_name'])) {
                    $customer = $lease->customer;
                    if ($customer) {
                        if (!empty($validated['customer_name'])) {
                            $customer->name = $validated['customer_name'];
                        }
                        if (!empty($validated['phone'])) {
                            $customer->phone = $validated['phone'];
                        }
                        $customer->save();
                    }
                }

                $newSpaceIds = $oldSpaceIds;
                if (!empty($validated['space_ids'])) {
                    $newSpaceIds = $validated['space_ids'];

                    // 冲突检测区间：优先用传入日期，未传日期时沿用租约现有租期
                    $conflictStart = $validated['lease_start_date']
                        ?? $lease->lease_start_date?->toDateString();
                    $conflictEnd = $validated['lease_end_date']
                        ?? $lease->lease_start_date?->copy()->addDays((int) $lease->total_days)->toDateString();

                    // 车位在所选租期内必须可用（排除本租约自身，统一走可用性服务）
                    $conflicts = $this->availability->findConflicts(
                        $newSpaceIds,
                        $conflictStart,
                        $conflictEnd,
                        $lease->lease_id
                    );

                    if (! empty($conflicts['conflicts'])) {
                        $first = $conflicts['conflicts'][0];
                        throw new \RuntimeException(
                            "车位 {$first['space_id']} 在所选租期内已被 {$first['customer']} 占用"
                            . "（{$first['start_date']} 至 {$first['end_date']}）"
                        );
                    }

                    $updateData['space_id'] = $newSpaceIds[0];
                    $updateData['space_ids'] = count($newSpaceIds) > 1
                        ? array_slice($newSpaceIds, 1)
                        : [];
                }

                $lease->update($updateData);

                // 释放不再属于本租约的车位（仅当无其他 active 租约占用）
                $released = [];
                foreach (array_diff($oldSpaceIds, $newSpaceIds) as $spaceId) {
                    // 统一走可用性服务，避免各处判定条件不一致
                    $stillOccupied = $this->availability->isSpaceOccupiedByOther($spaceId, $lease->lease_id);
                    if (! $stillOccupied) {
                        ParkingSpace::where('space_id', $spaceId)->update(['status' => 'vacant']);
                        $released[] = $spaceId;
                    }
                }

                // 新车位集合全部标记为已租
                ParkingSpace::whereIn('space_id', $newSpaceIds)
                    ->update(['status' => 'leased']);

                return ['released' => $released];
            });

            // B-08: 更新租约写入操作日志（记录新旧值，金额变更可追溯）
            \App\Services\OperationLogService::logUpdate(
                'space_lease',
                $lease->lease_id,
                [
                    'plate_numbers' => $lease->getOriginal('plate_numbers'),
                    'total_days' => $lease->getOriginal('total_days'),
                    'total_amount' => $lease->getOriginal('total_amount'),
                ],
                [
                    'plate_numbers' => $lease->plate_numbers,
                    'total_days' => $lease->total_days,
                    'total_amount' => $lease->total_amount,
                ],
                $request
            );

            return $this->success([
                'lease_id' => $lease->lease_id,
                'lease_start_date' => $lease->lease_start_date->format('Y-m-d'),
                'end_date' => $lease->end_date?->format('Y-m-d') ?? $lease->contract_end_date,
                'total_days' => $lease->total_days,
                'plate_numbers' => $lease->plate_numbers,
                'space_ids' => array_merge([$lease->space_id], $lease->space_ids ?? []),
                'released_space_ids' => $result['released'],
            ], '租赁更新成功');
        } catch (\Illuminate\Contracts\Cache\LockTimeoutException $e) {
            return $this->error('车位正在被其他操作处理，请稍后重试', 409);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return $this->error($e->validator->errors()->first(), 422);
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 400);
        } catch (\Exception $e) {
            \Log::error('Update lease error', ['message' => $e->getMessage()]);
            // P3-1: 不向前端暴露异常细节
            return $this->error('更新失败，请稍后重试', 500);
        } finally {
            foreach (($locks ?? []) as $lock) {
                try { $lock->release(); } catch (\Throwable $e) { /* 锁已过期 */ }
            }
        }
    }

    /**
     * 删除租赁
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        // B-12 修复：删除前检查关联的活跃临时出租/闲置申报（temporary_rentals.lease_id
        // 与 leave_requests.lease_id 无外键约束，物理删除租约会遗留 active 的孤儿授权，
        // 持续豁免该车位的巡检扣费）。存在活跃授权时拒绝删除，要求先取消。
        $activeRentalExists = \App\Models\TemporaryRental::where('lease_id', $id)
            ->where('status', 'active')
            ->exists();

        if ($activeRentalExists) {
            return $this->error('该租约存在进行中的临时出租授权，请先取消后再删除', 400);
        }

        // 同 B-12 口径的扩展守卫：pending 的闲置申报仍指向本租约时也禁止删除——
        // 否则申报成为孤儿（车主端不可见、管理端仍可审批，生成的临时出租指向已删租约）
        $pendingLeaveCount = \App\Models\LeaveRequest::where('lease_id', $id)
            ->where('status', 'pending')
            ->count();
        if ($pendingLeaveCount > 0) {
            return $this->error("该租约有 {$pendingLeaveCount} 条待审批的闲置申报，请先审批或驳回后再删除", 400);
        }

        // P2-8: 事务 + 车位状态回置
        try {
            DB::transaction(function () use ($request, $id) {
                $lease = SpaceLease::findOrFail($id);

                // 收集所有车位 ID（主车位 + 关联车位）
                $allSpaceIds = array_merge([$lease->space_id], $lease->space_ids ?? []);

                $snapshot = [
                    'customer_id' => $lease->customer_id,
                    'space_ids' => $allSpaceIds,
                    'plate_numbers' => $lease->plate_numbers,
                    'total_days' => $lease->total_days,
                    'used_days' => (int) ($lease->used_days ?? 0),
                    'total_amount' => $lease->total_amount,
                    'status' => $lease->status,
                ];

                $lease->delete();

                // 仅当车位确实没有被其他 active 租约占用时，才回置为 available
                foreach ($allSpaceIds as $spaceId) {
                    // 必须同时匹配 space_id 与 space_ids JSON，避免漏判附加车位占用
                    $stillOccupied = $this->availability->isSpaceOccupiedByOther($spaceId);
                    if (! $stillOccupied) {
                        ParkingSpace::where('space_id', $spaceId)->update(['status' => 'vacant']);
                    }
                }

                // B-08/B-12: 删除租约写入操作日志（快照留存已扣额度证据）
                \App\Services\OperationLogService::logDelete('space_lease', $id, $snapshot, $request);
            });
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            return $this->error('租赁记录不存在', 404);
        } catch (\Throwable $e) {
            \Log::error('Lease destroy failed', ['error' => $e->getMessage()]);
            return $this->error('删除失败，请稍后重试', 500);
        }

        return $this->success(null, '租赁删除成功');
    }

    /**
     * 续租
     */
    public function renew(Request $request, string $id): JsonResponse
    {
        $lease = SpaceLease::find($id);

        if (! $lease) {
            return $this->error('租赁记录不存在', 404);
        }

        // P1-3: 防御性修复 end_date 生成列为空的情况。
        // end_date 是 start + total_days 的生成列，但历史数据/异常场景下可能为 null，
        // 此时 lease_start_date 或 total_days 缺失会导致续租计算抛出异常。
        if (empty($lease->lease_start_date) || empty($lease->total_days)) {
            return $this->error('该租约缺少起始日期或租期天数，无法续租。请先修正租约数据', 400);
        }

        // 终态守卫：已人工退租（terminated）的合同是业务终态，不可通过续租复活；
        // expired（额度用完）的租约允许续租加量（renew 会置回 active），口径不变
        if ($lease->status === 'terminated') {
            return $this->error('该合同已退租终止，不可续租，请重新创建租约', 400);
        }

        // 续租前需确认车位未被其他 active 租约占用（检测动作移入下方锁内执行）
        $allSpaceIds = array_values(array_filter(
            array_merge([$lease->space_id], $lease->space_ids ?? [])
        ));

        // 支持两种续租方式：additional_days 或 new_end_date
        try {
            $validated = $request->validate([
                'additional_days' => 'nullable|integer|min:1',
                // 新结束日期不得早于今天，防止把已过期租约"续"回过去（end_date 仍过期却显示 active）
                'new_end_date' => 'nullable|date|after_or_equal:today',
            ]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return $this->error($e->validator->errors()->first(), 422);
        }

        // 并发保护 + B-10 修复：
        // 1) 租约锁（lease_renew_{id}）防止同一租约并发续租相互覆盖
        // 2) 车位锁改用与 store/update 相同的 lease_create_{spaceId} 命名空间，
        //    使「A 续租」与「B 新建租约」互斥，不再产生双 active 租约
        // 3) 冲突检测移入锁内，消除 TOCTOU 竞态窗口
        $lock = \Illuminate\Support\Facades\Cache::lock('lease_renew_' . $lease->lease_id, 10);
        $spaceLocks = [];
        try {
            $lock->block(3);

            // array_sort() 为 Laravel 9 集合助手，Laravel 10 已移除（同 store 的 P0 修复）
            $lockSpaceIds = array_values(array_unique($allSpaceIds));
            sort($lockSpaceIds);
            foreach ($lockSpaceIds as $sid) {
                $spaceLock = \Illuminate\Support\Facades\Cache::lock('lease_create_' . $sid, 10);
                $spaceLocks[] = $spaceLock;
                $spaceLock->block(3);
            }

            foreach ($allSpaceIds as $sid) {
                if ($this->availability->isSpaceOccupiedByOther($sid, $lease->lease_id)) {
                    return $this->error("车位 {$sid} 已被其他租赁占用，无法续租", 400);
                }
            }

            if (!empty($validated['new_end_date'])) {
                // end_date = start + total_days，因此 total_days 取日期差值（与 store 口径一致）
                $newEndDate = Carbon::parse($validated['new_end_date'])->startOfDay();
                $startDate = $lease->lease_start_date->copy()->startOfDay();
                $newTotalDays = (int) $startDate->diffInDays($newEndDate);

                if ($newTotalDays < $lease->total_days) {
                    return $this->error('新的结束日期不能早于当前到期日', 400);
                }

                $lease->update([
                    'total_days' => $newTotalDays,
                    'status' => 'active', // 续租后状态变为正常
                ]);

                // B-10 修复：续租后同步恢复车位状态为已租（此前租约 active 但车位仍为 vacant）
                ParkingSpace::whereIn('space_id', $allSpaceIds)
                    ->update(['status' => 'leased']);
            } elseif (!empty($validated['additional_days'])) {
                $lease->update([
                    'total_days' => $lease->total_days + $validated['additional_days'],
                    'status' => 'active', // 续租后状态变为正常
                ]);

                ParkingSpace::whereIn('space_id', $allSpaceIds)
                    ->update(['status' => 'leased']);
            } else {
                return $this->error('请提供 additional_days 或 new_end_date 参数', 400);
            }

            // B-08: 续租写入操作日志
            \App\Services\OperationLogService::logUpdate(
                'space_lease',
                $lease->lease_id,
                ['total_days' => $lease->getOriginal('total_days'), 'status' => $lease->getOriginal('status')],
                ['total_days' => $lease->total_days, 'status' => $lease->status],
                $request
            );
        } catch (\Illuminate\Contracts\Cache\LockTimeoutException $e) {
            return $this->error('车位正在被其他操作处理，请稍后重试', 409);
        } catch (\Throwable $e) {
            \Log::error('Renew lease failed', [
                'lease_id' => $lease->lease_id,
                'error' => $e->getMessage(),
            ]);

            return $this->error('续租失败，请稍后重试', 500);
        } finally {
            foreach ($spaceLocks as $spaceLock) {
                try { $spaceLock->release(); } catch (\Throwable $e) { /* 锁已过期 */ }
            }
            try {
                $lock->release();
            } catch (\Throwable $e) {
                // 锁已过期自动释放，忽略
            }
        }

        $endDate = $lease->lease_start_date->copy()->addDays($lease->total_days);
        $remainingDays = $lease->remaining_days;

        return $this->success([
            'lease_id' => $lease->lease_id,
            'total_days' => $lease->total_days,
            'end_date' => $endDate->format('Y-m-d'),
            'remaining_days' => $remainingDays,
        ], '续租成功');
    }

    /**
     * 退租
     *
     * B-11 修复：
     * 1) 状态写 'terminated'（枚举中本就存在），与自然到期 'expired' 区分，
     *    退租率统计与纠纷追溯成为可能
     * 2) 增加当前状态校验，禁止对已 expired/terminated 租约反复退租
     * 3) 操作日志快照留存已消耗额度（used_days），作为结算/纠纷证据
     */
    public function terminate(Request $request, string $id): JsonResponse
    {
        try {
            $result = DB::transaction(function () use ($request, $id) {
                $lease = SpaceLease::findOrFail($id);

                // P2-11: 已过期/已退租的租约不允许重复退租
                if ($lease->status !== 'active') {
                    throw new \RuntimeException('该租约已结束（当前状态: ' . $lease->status . '），无需重复退租');
                }

                $snapshot = [
                    'total_days' => $lease->total_days,
                    'used_days' => (int) ($lease->used_days ?? 0),
                    'remaining_days' => $lease->remaining_days,
                    'total_amount' => $lease->total_amount,
                    'original_status' => $lease->status,
                ];

                $lease->update(['status' => 'terminated']);

                // P2-8: 退租后释放车位（仅当无其他 active 租约）
                $allSpaceIds = array_merge([$lease->space_id], $lease->space_ids ?? []);
                foreach ($allSpaceIds as $spaceId) {
                    // 必须同时匹配 space_id 与 space_ids JSON，避免漏判附加车位占用
                    $stillOccupied = $this->availability->isSpaceOccupiedByOther($spaceId, $lease->lease_id);
                    if (! $stillOccupied) {
                        ParkingSpace::where('space_id', $spaceId)->update(['status' => 'vacant']);
                    }
                }

                // B-11/B-08: 退租快照写入操作日志
                \App\Services\OperationLogService::logUpdate(
                    'space_lease',
                    $lease->lease_id,
                    ['status' => 'active'],
                    ['status' => 'terminated'] + $snapshot,
                    $request
                );

                return ['lease_id' => $lease->lease_id, 'snapshot' => $snapshot];
            });
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            // ModelNotFoundException 是 RuntimeException 子类，须先捕获（同 LeaveRequestController 口径），
            // 否则"租赁记录不存在"落到 400 空消息分支
            return $this->error('租赁记录不存在', 404);
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 400);
        } catch (\Throwable $e) {
            \Log::error('Lease terminate failed', ['error' => $e->getMessage()]);
            return $this->error('退租失败，请稍后重试', 500);
        }

        return $this->success([
            'lease_id' => $result['lease_id'],
            'status' => 'terminated',
            'consumed_days' => $result['snapshot']['used_days'],
        ], '退租成功');
    }
}
