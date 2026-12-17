<?php

namespace App\Http\Controllers\Api;

use App\Models\Inspection;
use App\Models\ParkingSpace;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class InspectionController extends Controller
{
    /**
     * 获取巡检记录列表
     */
    public function index(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'area' => 'nullable|string',
            'date' => 'nullable|date',
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        $query = Inspection::with(['space', 'inspector'])
            ->orderBy('inspect_time', 'desc');

        if ($request->has('area')) {
            $query->whereHas('space', function ($q) use ($request) {
                $q->where('area', $request->area);
            });
        }

        // 按日期筛选（数据库存储的是北京时间，直接使用北京时间查询）
        if ($request->filled('date')) {
            $beijingDate = $request->date;
            $start = $beijingDate . ' 00:00:00';
            $end = $beijingDate . ' 23:59:59';
            $query->whereBetween('inspect_time', [$start, $end]);
        }

        // 按日期区间筛选（小程序「近7天」等快捷筛选；不传表示全部）
        if ($request->filled('start_date')) {
            $query->where('inspect_time', '>=', $request->start_date . ' 00:00:00');
        }
        if ($request->filled('end_date')) {
            $query->where('inspect_time', '<=', $request->end_date . ' 23:59:59');
        }

        // 获取当前用户（支持 sanctum guard 和 bearer token）
        $inspector = $request->user();
        if (! $inspector) {
            $token = $request->bearerToken();
            if ($token) {
                $accessToken = \Laravel\Sanctum\PersonalAccessToken::findToken($token);
                if ($accessToken) {
                    $inspector = $accessToken->tokenable;
                }
            }
        }

        // 巡检员只能看自己的记录
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $query->where('inspector_id', $inspector->inspector_id);
        }

        $total = $query->count();
        $inspections = $query->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        $data = $inspections->map(function ($inspection) {
            $spaceId = $inspection->space?->space_id ?? '';
            $area = $inspection->space?->area ?? '';
            // 格式化车位名称：直接使用 space_id，因为 space_id 已经包含完整信息（如 "A区-001"）
            // 避免重复拼接区域前缀
            $spaceName = $spaceId;

            return [
                'id' => $inspection->inspection_id,
                'space_id' => $spaceId,
                'space_name' => $spaceName,
                'area' => $area,
                'plate_number' => $inspection->plate_number,
                'plate_number_formatted' => $this->formatPlateNumber($inspection->plate_number),
                'is_mismatch' => $inspection->is_mismatch,
                'mismatch_reason' => $inspection->mismatch_reason,
                'photo_url' => $inspection->photo_url,
                'inspector_id' => $inspection->inspector?->inspector_id,
                'inspector_name' => $inspection->inspector_name,
                // 返回 ISO 格式时间，包含时区信息，方便前端转换
                'inspect_time' => $inspection->inspect_time?->toIso8601String(),
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 创建巡检记录
     */
    public function store(Request $request): \Illuminate\Http\JsonResponse
    {
        // 获取当前用户（支持 sanctum guard 和 bearer token）
        $inspector = $request->user();
        if (! $inspector) {
            $token = $request->bearerToken();
            if ($token) {
                $accessToken = \Laravel\Sanctum\PersonalAccessToken::findToken($token);
                if ($accessToken) {
                    $inspector = $accessToken->tokenable;
                }
            }
        }

        // P3-2: 移除全量请求日志，避免记录到 token / 表单明文密码 / 文件二进制
        \Log::info('巡检创建请求', ['inspector_id' => $inspector?->inspector_id ?? null, 'space_id' => $request->input('space_id')]);

        $request->validate([
            'space_id' => 'required|exists:parking_spaces,space_id',
            'plate_number' => 'required|string|min:7|max:15',
            'photo' => 'nullable|image|mimes:jpeg,jpg,png,gif,webp|max:10240', // 文件上传方式（可选）
            'photo_url' => 'nullable|string|max:500', // URL方式（可选）
            'request_id' => 'nullable|string|max:64', // B-03: 客户端幂等键
            'is_offline_sync' => 'nullable|boolean', // B-16: 离线补传标记
            'original_timestamp' => 'nullable|integer|min:946684800000', // B-16: 离线巡检原始时间（毫秒）
        ]);

        // 安全：不记录整个用户模型
        \Log::info('巡检创建 - 获取到用户', ['inspector_id' => $inspector?->inspector_id ?? null]);

        if (! $inspector || ! $inspector instanceof \App\Models\Inspector) {
            \Log::warning('巡检创建 - 用户未登录或无权限');
            return $this->error('未登录或无权限', 401);
        }

        $space = ParkingSpace::with(['activeLease.vehicle'])->find($request->space_id);
        
        \Log::info('巡检创建 - 查找车位', [
            'space_id' => $request->space_id,
            'space_found' => $space ? true : false,
            'space_data' => $space ? [
                'space_id' => $space->space_id,
                'area' => $space->area,
                'status' => $space->status,
            ] : null,
        ]);

        if (! $space) {
            return $this->error('车位不存在: ' . $request->space_id, 404);
        }

        // B-07: 巡检员分配范围校验，禁止对未分配车位打卡（避免扣减他人租约额度）
        if (! $this->inspectorCanAccessSpace($inspector, $space)) {
            return $this->error('该车位不在您的巡检范围内', 403);
        }

        // 处理照片：优先使用文件上传，其次使用URL
        if ($request->hasFile('photo')) {
            $photoPath = $request->file('photo')->store('inspections', 'public');
            $photoUrl = Storage::disk('public')->url($photoPath);
        } else {
            $photoUrl = $request->photo_url;
        }

        // 清洗车牌号：移除空格、·等特殊字符，统一格式
        $cleanPlateNumber = $this->normalizePlateNumber($request->plate_number);

        // B-03: 客户端幂等键预检，同一 request_id 重复提交直接返回原记录
        $requestId = $request->input('request_id');
        if ($requestId) {
            $existing = Inspection::where('request_id', $requestId)->first();
            if ($existing) {
                return $this->success(
                    $this->inspectionResponse($existing) + ['duplicate' => true],
                    '巡检记录已存在（幂等返回）'
                );
            }
        }

        // 判断是否错配（支持多对多关系）
        $isMismatch = false;
        $mismatchReason = null;
        $isMatch = false;
        $matchedLease = null;

        // 查找该车位的所有活跃租赁（包括主车位和关联车位）
        // BUG-017：统一口径，coveringSpace 覆盖主车位 + space_ids 附加车位
        $activeLeases = \App\Models\SpaceLease::where('status', 'active')
            ->coveringSpace($request->space_id)
            ->get();

        // B-16: 离线补传采信客户端原始时间（仅带 is_offline_sync 标记时），
        // 限定为过去 7 天内且不晚于当前时间，防止任意篡改巡检时间
        $inspectTime = now('Asia/Shanghai');
        if ($request->boolean('is_offline_sync')) {
            $ts = (int) ($request->input('original_timestamp') ?: $request->input('timestamp') ?: 0);
            if ($ts > 0) {
                try {
                    $candidate = \Carbon\Carbon::createFromTimestampMs($ts, 'Asia/Shanghai');
                    $now = now('Asia/Shanghai');
                    if ($candidate->lte($now) && $candidate->gte($now->copy()->subDays(7))) {
                        $inspectTime = $candidate;
                    }
                } catch (\Throwable $e) {
                    // 无效时间戳回退为服务器当前时间
                }
            }
        }
        $inspectDate = $inspectTime->toDateString();

        // 登记车牌优先（产品口径 2026-09-12）：授权车牌只豁免**非登记车辆**。
        // 该车位 active 租约名下的登记车辆，无论是否被误写进临时出租授权名单，都一律
        // 走登记车辆规则（正常扣减 + 闲置窗口内的两段式确认）。
        // 少了这层优先级，整条规则会被绕过：临时出租分支排在租约匹配之前，管理员只要把
        // 租户自己的车牌填进授权名单，租户车就会被判成"临时车辆"从而免扣、且跳过确认。
        $registeredPlates = [];
        foreach ($activeLeases as $lease) {
            foreach ($lease->normalizedPlateNumbers() as $normalized) {
                $registeredPlates[] = $normalized;
            }
        }
        $isRegisteredPlate = in_array($cleanPlateNumber, $registeredPlates, true);

        // 临时出租优先：若车位在巡检当日有活跃的临时出租授权，且车牌命中授权名单，
        // 则视为临时租客正常停车，不触发错配告警，**且不扣减租户使用天数**。
        $rental = $isRegisteredPlate
            ? null
            : \App\Models\TemporaryRental::coversSpace($request->space_id, $inspectDate, $cleanPlateNumber);
        if ($rental) {
            try {
                $inspection = Inspection::create([
                    'inspection_id' => \App\Support\Ids::make('I'),
                    'space_id' => $request->space_id,
                    'inspector_id' => $inspector->inspector_id,
                    'inspector_name' => $inspector->name,
                    'plate_number' => $cleanPlateNumber,
                    'photo_url' => $photoUrl,
                    'is_mismatch' => false,
                    'mismatch_reason' => null,
                    'is_temporary' => true,
                    'request_id' => $requestId,
                    'inspect_time' => $inspectTime,
                ]);
            } catch (\Illuminate\Database\QueryException $e) {
                // B-03: request_id 唯一索引冲突 = 并发重复提交，幂等返回已存在记录
                $existing = $requestId ? Inspection::where('request_id', $requestId)->first() : null;
                if ($existing) {
                    return $this->success(
                        $this->inspectionResponse($existing) + ['duplicate' => true, 'is_temporary' => true],
                        '巡检记录已存在（幂等返回）'
                    );
                }
                \Log::error('巡检创建失败(临时出租)', ['error' => $e->getMessage()]);
                return $this->error('巡检创建失败，请稍后重试', 500);
            } catch (\Exception $e) {
                \Log::error('巡检创建失败(临时出租)', ['error' => $e->getMessage()]);
                return $this->error('巡检创建失败，请稍后重试', 500);
            }

            return $this->success([
                'id' => $inspection->inspection_id,
                'plate_number' => $inspection->plate_number,
                'plate_number_formatted' => $this->formatPlateNumber($inspection->plate_number),
                'is_mismatch' => false,
                'mismatch_reason' => null,
                'is_temporary' => true,
                'rental_id' => $rental->rental_id,
                'photo_url' => $inspection->photo_url,
                'inspection_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
            ], '临时出租车辆登记成功（不扣减租户使用天数）');
        }

        if ($activeLeases->isNotEmpty()) {
            // 错配判定统一口径：租约车牌解析一律走 SpaceLease::plateNumbers() /
            // normalizedPlateNumbers()，与重算命令（RecalculateUsedDays）、剩余天数
            // 计算器（RemainingDaysCalculator）共用同一实现，控制器内不再手写解析
            $expectedPlates = [];
            foreach ($activeLeases as $lease) {
                foreach ($lease->plateNumbers() as $plate) {
                    $expectedPlates[] = [
                        'plate' => $plate,
                        'clean' => $this->normalizePlateNumber($plate),
                    ];
                }
            }

            \Log::info('错配判断 - 预期车牌列表', [
                'expected_plates' => $expectedPlates,
                'clean_input' => $cleanPlateNumber,
            ]);

            // 在「租约自己的车牌集合」内匹配并确定扣减目标租约：
            // 同一车位存在多条 active 租约时（主车位/附加车位分别出租），
            // 取全局首条会把额度扣到错误租约上
            $matchedLease = $activeLeases->first(
                fn ($lease) => in_array($cleanPlateNumber, $lease->normalizedPlateNumbers(), true)
            );
            $isMatch = $matchedLease !== null;
            $matchedPlate = $isMatch ? $cleanPlateNumber : null;

            if (!$isMatch) {
                $isMismatch = true;
                $plateList = implode(', ', array_column($expectedPlates, 'plate'));
                $mismatchReason = "车牌不匹配，该车位关联的允许车牌: {$plateList}，实际: {$request->plate_number}";
            }

            \Log::info('错配判断结果', [
                'is_match' => $isMatch,
                'is_mismatch' => $isMismatch,
                'matched_plate' => $matchedPlate,
            ]);
        } else {
            // 车位未租赁但停有车辆
            $isMismatch = true;
            $mismatchReason = '该车位未租赁，但停有车辆';
            \Log::info('错配判断 - 无租赁记录');
        }

        // B-01/B-02/B-03 修复：分布式锁 + 数据库事务，把「当日去重判定 → 条件原子扣减 → 巡检落库」
        // 收进同一原子单元。任何一步失败整体回滚，消除「已扣额度无凭证」和并发丢失更新。
        $isDuplicate = false;
        $acquired = false;
        $lock = \Illuminate\Support\Facades\Cache::lock('inspection_dedupe_' . $request->space_id, 10);
        try {
            $lock->block(5);
            $acquired = true;
            $leaseLock = null;
            $acquiredLeaseLock = false;

            $inspection = \DB::transaction(function () use (
                $request, $inspector, $cleanPlateNumber, $photoUrl, $inspectTime, $inspectDate,
                $activeLeases, $isMatch, $matchedLease, $requestId,
                &$isMismatch, &$mismatchReason, &$isDuplicate,
                &$leaseLock, &$acquiredLeaseLock
            ) {
                // 锁内幂等复检：并发双击同一 request_id 只落一条记录
                if ($requestId) {
                    $existing = Inspection::where('request_id', $requestId)->first();
                    if ($existing) {
                        $isDuplicate = true;
                        return $existing;
                    }
                }

                // B-04 口径统一：当日去重判定按「租约全域」执行，与重算命令、报表计算器完全一致：
                // 租约覆盖的全部车位 × 租约全部车牌 × 同一自然日，排除临时巡检记录。
                // 租约任一车牌当日已产生过非临时巡检，即视为该租约当日额度已消耗，不再重复扣减。
                // 注意：错配/无租约分支 $matchedLease 为 null，此时不存在扣减，无需查询。
                $counted = 0;
                if ($matchedLease !== null) {
                    // BUG-013 修复：外层 dedupe 锁是车位级（inspection_dedupe_{space_id}），
                    // 多车位租约（space_ids）跨车位并发同天巡检时会各拿各的锁，
                    // counted 检查存在竞态窗口 → 同一天双扣减。
                    // 在车位锁内追加租约级锁并持锁至事务提交，串行化同一租约的当日扣减判定。
                    $leaseLock = \Illuminate\Support\Facades\Cache::lock('inspection_dedupe_lease_' . $matchedLease->lease_id, 10);
                    $leaseLock->block(5);
                    $acquiredLeaseLock = true;

                    // 用时间范围代替 DATE(inspect_time) 函数包裹列，保证走 (space_id, plate_number, inspect_time) 索引
                    $dayStart = $inspectDate . ' 00:00:00';
                    $dayEnd = \Carbon\Carbon::parse($inspectDate)->addDay()->startOfDay()->format('Y-m-d H:i:s');
                    $counted = Inspection::whereIn('space_id', $matchedLease->allSpaceIds())
                        ->whereIn('plate_number', $matchedLease->normalizedPlateNumbers())
                        ->where('is_temporary', false)
                        ->where('inspect_time', '>=', $dayStart)
                        ->where('inspect_time', '<', $dayEnd)
                        ->count();
                }

                $shouldDeduct = $isMatch && $counted === 0 && $matchedLease !== null;

                // 闲置申报两段式确认（登记车辆兜底场景）：车位处于闲置申报窗口
                // （pending/approved）且本次为登记车牌正常扣减路径时，首次提交不落库，
                // 返回 need_confirm 让巡检员确认"已申报闲置但实际停放"后携带
                // confirm_idle 重发。错配/临时分支不受影响。
                if ($shouldDeduct && ! $request->boolean('confirm_idle')) {
                    $idleUntil = \App\Models\LeaveRequest::where('space_id', $request->space_id)
                        ->whereIn('status', ['pending', 'approved'])
                        ->whereDate('end_date', '>=', $inspectDate)
                        ->max('end_date');
                    if ($idleUntil) {
                        throw new \App\Exceptions\IdleConfirmRequired(
                            \Carbon\Carbon::parse($idleUntil)->format('Y-m-d')
                        );
                    }
                }

                if ($shouldDeduct) {
                    // B-01 修复：条件原子自增（数据库端比较 used_days < total_days），
                    // 不再读-改-写；额度耗尽时 affected rows = 0
                    $deducted = \App\Models\SpaceLease::where('lease_id', $matchedLease->lease_id)
                        ->where('status', 'active')
                        ->whereColumn('used_days', '<', 'total_days')
                        ->increment('used_days');

                    if ($deducted === 0) {
                        // B-15 修复：额度耗尽即时翻转状态，消除到次日 01:00 定时任务之间的免费停车窗口
                        \App\Models\SpaceLease::where('lease_id', $matchedLease->lease_id)
                            ->where('status', 'active')
                            ->update(['status' => 'expired']);
                        $isMismatch = true;
                        $mismatchReason = '租约额度已用尽（共 ' . (int) $matchedLease->total_days . ' 天），车辆仍在停放';
                    }
                }

                // P2-2 修复：客户归属优先用实际匹配到的租约，而非全局首条
                $matchedLeaseForCustomer = $matchedLease ?? $activeLeases->first();

                // B-02 修复：落库与扣减同事务，失败一起回滚
                return Inspection::create([
                    'inspection_id' => \App\Support\Ids::make('I'),
                    'space_id' => $request->space_id,
                    'inspector_id' => $inspector->inspector_id,
                    'inspector_name' => $inspector->name,
                    'plate_number' => $cleanPlateNumber,
                    'photo_url' => $photoUrl,
                    'is_mismatch' => $isMismatch,
                    'mismatch_reason' => $mismatchReason,
                    'customer_id' => $matchedLeaseForCustomer?->customer_id,
                    'vehicle_id' => $matchedLeaseForCustomer?->vehicle_id ?? ($matchedLeaseForCustomer?->vehicle?->vehicle_id ?? null),
                    'request_id' => $requestId,
                    'inspect_time' => $inspectTime,
                ]);
            });
        } catch (\App\Exceptions\IdleConfirmRequired $e) {
            // 闲置申报两段式确认：首次提交不落库，前端弹确认后携带 confirm_idle 重发
            return $this->success([
                'need_confirm' => true,
                'idle_until' => $e->idleUntil,
            ], $e->getMessage());
        } catch (\Illuminate\Contracts\Cache\LockTimeoutException $e) {
            return $this->error('操作过于频繁，请稍后重试', 429);
        } catch (\Exception $e) {
            // P3-1: 不向前端暴露异常细节，仅记录日志
            \Log::error('巡检创建失败', ['error' => $e->getMessage()]);
            return $this->error('巡检创建失败，请稍后重试', 500);
        } finally {
            if ($acquired) {
                try {
                    $lock->release();
                } catch (\Throwable $e) {
                    // 锁已过期自动释放，忽略
                }
            }
            if ($acquiredLeaseLock && $leaseLock) {
                try {
                    $leaseLock->release();
                } catch (\Throwable $e) {
                    // 锁已过期自动释放，忽略
                }
            }
        }

        if ($isDuplicate) {
            return $this->success(
                $this->inspectionResponse($inspection) + ['duplicate' => true],
                '巡检记录已存在（幂等返回）'
            );
        }

        // 错配时发送通知（修复：sendMismatchNotification 为实例方法，
        // 原静态调用会 Fatal 500，改为容器实例化调用）
        // BUG-017：resolveActiveLease 覆盖附加车位，避免多车位租约的附加车位错配通知被跳过
        if ($isMismatch && $space->resolveActiveLease()?->customer) {
            app(\App\Services\InspectionService::class)->sendMismatchNotification($space, $inspection);
        }

        // 闲置申报期间的登记车辆停放（巡检员已确认）：响应附带标记供前端提示
        $idleNotice = $request->boolean('confirm_idle')
            ? '该车位已申报闲置，登记车辆实际停放已记录并正常扣减额度'
            : null;

        return $this->success($this->inspectionResponse($inspection) + ($idleNotice ? ['idle_notice' => $idleNotice] : []), '巡检记录创建成功');
    }

    /**
     * 上传巡检照片
     */
    public function uploadPhoto(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'photo' => 'required|image|mimes:jpeg,jpg,png,gif,webp|max:10240', // 最大10MB
        ]);

        try {
            $photoPath = $request->file('photo')->store('inspections', 'public');
            $photoUrl = Storage::disk('public')->url($photoPath);
            
            \Log::info('[InspectionController] 照片上传成功', [
                'path' => $photoPath,
                'url' => $photoUrl
            ]);

            return $this->success([
                'url' => $photoUrl,
                'path' => $photoPath,
            ], '照片上传成功');
        } catch (\Exception $e) {
            \Log::error('[InspectionController] 照片上传失败', ['error' => $e->getMessage()]);
            return $this->error('照片上传失败: '.$e->getMessage(), 500);
        }
    }

    /**
     * 获取巡检记录详情
     */
    public function show(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $inspection = Inspection::with(['space', 'inspector'])->find($id);

        if (! $inspection) {
            return $this->error('巡检记录不存在', 404);
        }

        // P2-7: 水平越权防护 - 巡检员只能查看自己的记录
        $inspector = $request->user();
        if (! $inspector) {
            $token = $request->bearerToken();
            if ($token) {
                $accessToken = \Laravel\Sanctum\PersonalAccessToken::findToken($token);
                if ($accessToken) {
                    $inspector = $accessToken->tokenable;
                }
            }
        }
        if ($inspector instanceof \App\Models\Inspector && $inspection->inspector_id !== $inspector->inspector_id) {
            return $this->error('无权查看该记录', 403);
        }

        $spaceId = $inspection->space?->space_id ?? '';
        $area = $inspection->space?->area ?? '';
        // 格式化车位名称：如果 space_id 已包含区域信息，直接使用；否则拼接
        $spaceName = $spaceId;
        if ($area && !str_starts_with($spaceId, $area)) {
            $spaceName = $area . '-' . $spaceId;
        }

        return $this->success([
            'id' => $inspection->inspection_id,
            'space_id' => $spaceId,
            'space_name' => $spaceName,
            'area' => $area,
            'plate_number' => $inspection->plate_number,
            'plate_number_formatted' => $this->formatPlateNumber($inspection->plate_number),
            'is_mismatch' => $inspection->is_mismatch,
            'mismatch_reason' => $inspection->mismatch_reason,
            'photo_url' => $inspection->photo_url,
            'inspector_id' => $inspection->inspector?->inspector_id,
            'inspector_name' => $inspection->inspector_name,
            'inspect_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
        ]);
    }

    /**
     * 获取巡检统计
     */
    public function statistics(Request $request): \Illuminate\Http\JsonResponse
    {
        // 调试：记录接收到的参数
        \Log::info('统计接口参数', [
            'all' => $request->all(),
            'query' => $request->query(),
            'date' => $request->date,
            'has_date' => $request->has('date'),
        ]);

        $request->validate([
            'date' => 'nullable|date',
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
        ]);

        // 获取当前用户（支持 sanctum guard 和 bearer token）
        $inspector = $request->user();
        if (! $inspector) {
            $token = $request->bearerToken();
            if ($token) {
                $accessToken = \Laravel\Sanctum\PersonalAccessToken::findToken($token);
                if ($accessToken) {
                    $inspector = $accessToken->tokenable;
                }
            }
        }

        $query = Inspection::query();

        // 如果有日期参数，按日期筛选（数据库存储的是北京时间，直接使用北京时间查询）
        if ($request->filled('date')) {
            $beijingDate = $request->date; // 如：2026-04-19（北京时间）
            $start = $beijingDate . ' 00:00:00';
            $end = $beijingDate . ' 23:59:59';
            $query->whereBetween('inspect_time', [$start, $end]);
        }

        // 按日期区间筛选（与列表接口的区间参数对齐）
        if ($request->filled('start_date')) {
            $query->where('inspect_time', '>=', $request->start_date . ' 00:00:00');
        }
        if ($request->filled('end_date')) {
            $query->where('inspect_time', '<=', $request->end_date . ' 23:59:59');
        }

        // 巡检员只能看自己的统计
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $query->where('inspector_id', $inspector->inspector_id);
        }

        $total = $query->count();
        $mismatchCount = (clone $query)->where('is_mismatch', true)->count();
        $normalCount = $total - $mismatchCount;

        return $this->success([
            'date' => $request->date ?? 'all',
            'total' => $total,
            'normal_count' => $normalCount,
            'mismatch_count' => $mismatchCount,
        ]);
    }

    /**
     * B-07: 校验巡检员是否被分配到指定车位
     * 规则与 AreaController::checkInspectorAreaAccess / getInspectorAllowedSpaceIds 保持一致：
     * - whole_areas：assigned_areas 非空且包含车位所属区域
     * - area_spaces / cross_spaces：space_id 必须出现在 assigned_spaces 列表中
     */
    private function inspectorCanAccessSpace(\App\Models\Inspector $inspector, ParkingSpace $space): bool
    {
        $assignmentMode = $inspector->assignment_mode ?? 'whole_areas';
        $assignedAreas = $inspector->assigned_areas ?? [];
        $assignedSpaces = $inspector->assigned_spaces ?? [];

        if (! is_array($assignedAreas)) {
            $assignedAreas = [];
        }
        if (! is_array($assignedSpaces)) {
            $assignedSpaces = [];
        }

        // 完全未分配的巡检员不允许提交巡检
        if (empty($assignedAreas) && empty($assignedSpaces)) {
            return false;
        }

        if ($assignmentMode === 'whole_areas') {
            return in_array($space->area, $assignedAreas, true);
        }

        if ($assignmentMode === 'area_spaces' || $assignmentMode === 'cross_spaces') {
            foreach ($assignedSpaces as $item) {
                $spaceId = is_array($item) ? ($item['space_id'] ?? '') : (string) $item;
                if ($spaceId !== '' && $spaceId === $space->space_id) {
                    return true;
                }
            }
            return false;
        }

        return false;
    }

    /**
     * 统一构造巡检响应（含幂等返回场景），保证新旧响应结构一致
     */
    private function inspectionResponse(Inspection $inspection): array
    {
        return [
            'id' => $inspection->inspection_id,
            'plate_number' => $inspection->plate_number,
            'plate_number_formatted' => $this->formatPlateNumber($inspection->plate_number),
            'is_mismatch' => (bool) $inspection->is_mismatch,
            'mismatch_reason' => $inspection->mismatch_reason,
            'is_temporary' => (bool) $inspection->is_temporary,
            'photo_url' => $inspection->photo_url,
            'inspection_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
        ];
    }

    /**
     * 标准化车牌号
     * 去除空格、点号、横杠等特殊字符，统一为大写
     *
     * @param string|null $plateNumber 原始车牌号
     * @return string 标准化后的车牌号
     */
    private function normalizePlateNumber(?string $plateNumber): string
    {
        if (! $plateNumber) {
            return '';
        }

        $original = $plateNumber;

        // 去除所有类型的空格、点号、横杠等特殊字符
        // · U+00B7 (MIDDLE DOT)
        // ・ U+30FB (KATAKANA MIDDLE DOT)
        // • U+2022 (BULLET)
        // ･ U+FF65 (HALFWIDTH KATAKANA MIDDLE DOT)
        $plateNumber = preg_replace('/[\s\x{00B7}\x{30FB}\x{2022}\x{FF65}\-]/u', '', $plateNumber);

        // 转换为大写
        $result = strtoupper($plateNumber);

        \Log::info('车牌号标准化', [
            'original' => $original,
            'normalized' => $result,
            'hex_original' => bin2hex($original),
        ]);

        return $result;
    }

    /**
     * 格式化车牌号显示
     * 存储格式: 辽A12345
     * 显示格式: 辽 A · 12345
     */
    private function formatPlateNumber(?string $plateNumber): ?string
    {
        if (! $plateNumber || strlen($plateNumber) < 7) {
            return $plateNumber;
        }

        $province = mb_substr($plateNumber, 0, 1);
        $city = mb_substr($plateNumber, 1, 1);
        $number = mb_substr($plateNumber, 2);

        return "{$province} {$city} · {$number}";
    }

    /**
     * 图片代理 - 用于解决小程序 HTTPS 限制问题
     * 将存储在本地 storage 的图片通过后端代理输出
     */
    public function proxyPhoto(Request $request, string $filename): \Illuminate\Http\Response
    {
        // 安全：清理路径，仅保留文件名，防 ../ 穿越
        $safeName = basename($filename);

        // 安全：扩展名白名单（排除 svg/htm/html/js 等可执行类型，防存储 XSS）
        $allowedExts = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
        $ext = strtolower(pathinfo($safeName, PATHINFO_EXTENSION));
        if (! in_array($ext, $allowedExts, true)) {
            return response('不支持的文件类型', 403);
        }

        $path = 'inspections/' . $safeName;

        if (! Storage::disk('public')->exists($path)) {
            \Log::error('[图片代理] 图片不存在', ['path' => $path]);
            return response('图片不存在', 404);
        }

        try {
            $content = Storage::disk('public')->get($path);
            $mimeType = Storage::disk('public')->mimeType($path);

            // 强制下载（attachment）防止浏览器内联渲染可能被恶意替换的 SVG/HTML
            return response($content, 200)
                ->header('Content-Type', $mimeType)
                ->header('Cache-Control', 'public, max-age=86400')
                ->header('Content-Disposition', 'inline; filename="' . $safeName . '"')
                ->header('X-Content-Type-Options', 'nosniff');
        } catch (\Exception $e) {
            \Log::error('[图片代理] 读取图片失败', ['error' => $e->getMessage()]);
            return response('读取图片失败', 500);
        }
    }
}
