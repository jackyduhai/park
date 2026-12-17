<?php

namespace App\Http\Controllers\Api;

use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use Illuminate\Http\Request;

class AreaController extends Controller
{
    /**
     * 获取区域列表（根据巡检员负责范围过滤）
     */
    public function index(Request $request): \Illuminate\Http\JsonResponse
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
        
        // 获取所有区域名称并标准化（去掉"区"后缀）
        $areaNames = ParkingSpace::select('area')
            ->distinct()
            ->whereNotNull('area')
            ->orderBy('area')
            ->pluck('area');

        // 区域名称直接使用，不再去掉"区"后缀
        $normalizedAreas = [];
        foreach ($areaNames as $areaName) {
            $normalizedAreas[$areaName] = [$areaName];
        }
        
        // 如果当前用户是巡检员，根据负责范围过滤区域
        $allowedAreas = null;
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $assignmentMode = $inspector->assignment_mode ?? 'whole_areas';
            $assignedAreas = $inspector->assigned_areas ?? [];
            $assignedSpaces = $inspector->assigned_spaces ?? [];
            
            if (!is_array($assignedAreas)) {
                $assignedAreas = [];
            }
            if (!is_array($assignedSpaces)) {
                $assignedSpaces = [];
            }
            
            if ($assignmentMode === 'whole_areas') {
                // 负责整个区域模式
                if (!empty($assignedAreas)) {
                    $allowedAreas = $assignedAreas;
                }
            } elseif ($assignmentMode === 'area_spaces' || $assignmentMode === 'cross_spaces') {
                // 负责指定车位模式 - 从车位中提取区域
                $allowedAreas = [];
                foreach ($assignedSpaces as $space) {
                    if (is_array($space)) {
                        $area = $space['area'] ?? null;
                    } else {
                        // 如果是字符串格式，从space_id中提取区域（如 "A区-001" -> "A区"）
                        $parts = explode('-', $space);
                        $area = $parts[0] ?? null;
                    }
                    if ($area && !in_array($area, $allowedAreas)) {
                        $allowedAreas[] = $area;
                    }
                }
            }
            
            // 如果未分配任何区域或车位，返回空列表
            if (empty($assignedAreas) && empty($assignedSpaces)) {
                return $this->success([]);
            }
        }

        // 获取今天的日期范围（数据库存储的是北京时间，直接使用北京时间查询）
        $beijingToday = now('Asia/Shanghai')->format('Y-m-d');
        $start = $beijingToday . ' 00:00:00';
        $end = $beijingToday . ' 23:59:59';

        // 为每个标准化区域计算统计信息
        // 获取巡检员允许访问的车位ID列表（用于指定车位模式）
        $allowedSpaceIds = null;
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $allowedSpaceIds = $this->getInspectorAllowedSpaceIds($inspector);
        }

        // ===== 性能专项（2026-09-14）：把原先「每区域 4 条查询」的 4N 收敛为固定 3 条 =====
        // 口径与原逐区实现完全一致：区域→车位集合、覆盖租约（含 space_ids 附加车位）、
        // 当日去重巡检车位数、区域创建时间（取该区域最早车位的 created_at）。
        // 先算出通过权限过滤、真正要输出的区域，避免为被过滤掉的区域做无谓统计。
        $visibleAreas = [];
        foreach ($normalizedAreas as $normalizedName => $originalNames) {
            if ($allowedAreas !== null && !in_array($normalizedName, $allowedAreas)) {
                continue;
            }
            $visibleAreas[$normalizedName] = $originalNames;
        }

        $allOriginalNames = [];
        foreach ($visibleAreas as $originalNames) {
            foreach ($originalNames as $name) {
                $allOriginalNames[] = $name;
            }
        }
        $allOriginalNames = array_values(array_unique($allOriginalNames));

        // ① 候选车位一次取回（含 area / created_at），随后在内存按区域归并
        $spaceQuery = ParkingSpace::select('space_id', 'area', 'created_at')
            ->whereIn('area', $allOriginalNames);
        if ($allowedSpaceIds !== null) {
            $spaceQuery->whereIn('space_id', $allowedSpaceIds);
        }
        $spacesByAreaValue = $spaceQuery->get()->groupBy('area');

        $areaSpaces = [];   // 归一化区域名 => 该区域车位集合（保持原「originalNames 合并」语义）
        foreach ($visibleAreas as $normalizedName => $originalNames) {
            $collected = collect();
            foreach ($originalNames as $name) {
                if ($spacesByAreaValue->has($name)) {
                    $collected = $collected->merge($spacesByAreaValue->get($name));
                }
            }
            $areaSpaces[$normalizedName] = $collected;
        }

        $allSpaceIds = $spacesByAreaValue->flatten(1)->pluck('space_id')->all();

        // ② 覆盖这些车位的 active 租约一次取回；按 allSpaceIds 展开后供各区域取交集计数
        //    BUG-017：覆盖率口径——多车位租约（space_ids 附加车位）也算占用。
        $leasedSpaceIds = empty($allSpaceIds)
            ? collect()
            : SpaceLease::where('status', 'active')
                ->coveringAnySpace($allSpaceIds)
                ->get()
                ->flatMap(fn ($l) => $l->allSpaceIds())
                ->unique();

        // ③ 当日巡检（去重车位数）一次取回
        $inspectedSpaceIds = collect();
        if (!empty($allSpaceIds)) {
            $inspectedQuery = \App\Models\Inspection::whereBetween('inspect_time', [$start, $end])
                ->whereIn('space_id', $allSpaceIds)
                ->distinct();

            // 如果当前用户是巡检员，只统计该巡检员的记录
            if ($inspector && $inspector instanceof \App\Models\Inspector) {
                $inspectedQuery->where('inspector_id', $inspector->inspector_id);
            }

            $inspectedSpaceIds = $inspectedQuery->pluck('space_id');
        }

        // ④ 组装（保持原顺序、字段与 id 递增语义）
        $index = 1;
        $areas = [];
        foreach ($areaSpaces as $normalizedName => $spaces) {
            $areaIds = $spaces->pluck('space_id')->all();
            $totalSpaces = count($areaIds);

            $leasedSpaces = $leasedSpaceIds->intersect($areaIds)->count();

            // 统计已巡检的不同车位数（去重），不是巡检次数
            $inspectedToday = $inspectedSpaceIds->intersect($areaIds)->count();

            // 获取该区域的创建时间（取该区域下最早车位的创建时间；NULL 视为最早，与原 ASC 排序一致）
            $areaCreatedAt = $spaces
                ->sortBy(fn ($s) => optional($s->created_at)->timestamp ?? 0)
                ->first()?->created_at;

            $areas[] = [
                'id' => $index++,
                'code' => $normalizedName,
                'name' => $normalizedName,
                'total_spaces' => $totalSpaces,
                'leased_spaces' => $leasedSpaces,
                'available_spaces' => $totalSpaces - $leasedSpaces,
                'inspected_today' => $inspectedToday,  // 今日已巡检数量
                'pending_today' => $totalSpaces - $inspectedToday,  // 今日待巡检数量
                'created_at' => $areaCreatedAt?->format('Y-m-d H:i:s') ?? now('Asia/Shanghai')->format('Y-m-d H:i:s'),
            ];
        }

        return $this->success($areas);
    }

    /**
     * 获取区域下的车位列表（根据巡检员负责范围过滤）
     */
    public function spaces(Request $request, string $area): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
            'status' => 'nullable|string', // 筛选状态: vacant, inspected, mismatch, expired
        ]);

        // 获取当前巡检员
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
        
        // 检查巡检员是否有权限访问该区域
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $hasAccess = $this->checkInspectorAreaAccess($inspector, $area);
            if (!$hasAccess) {
                return $this->error('无权限访问该区域', 403);
            }
        }

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);
        $statusFilter = $request->input('status');
        $validStatuses = ['vacant', 'inspected', 'mismatch', 'expired'];
        $needsStatusFilter = is_string($statusFilter) && in_array($statusFilter, $validStatuses, true);

        // 查询指定区域的车位（直接使用area值，不再标准化处理）
        // BUG-017：不再用 activeLease 关系（只能匹配主 space_id），
        // 改为一次性按覆盖口径取出本批车位的生效租约（见下方 $leaseMap）。
        $query = ParkingSpace::where('area', $area);
        
        // 如果巡检员是负责指定车位模式，只显示允许的车位
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $allowedSpaceIds = $this->getInspectorAllowedSpaceIds($inspector);
            if ($allowedSpaceIds !== null) {
                $query->whereIn('space_id', $allowedSpaceIds);
            }
        }

        $total = $query->count();

        // inspect_status 是运行时计算值（依赖今日巡检记录与租约到期），无法直接下推到 SQL。
        // 原实现"先分页 20 条 → 再在内存里按状态筛选"会造成两个后果：
        //   ①第 1 页之外的命中结果永远取不到（筛选只在当页 20 条内做）
        //   ②$total 被改写成"当页筛后条数"（100 条命中却显示 total=8、totalPages=1）
        // 修正：带状态筛选时先全量计算状态 → 筛选 → 再对结果集正确分页。
        if ($needsStatusFilter) {
            $spaces = $query->orderBy('space_id')->get();
        } else {
            $spaces = $query->orderBy('space_id')
                ->skip(($page - 1) * $pageSize)
                ->take($pageSize)
                ->get();
        }

        // 获取今天的所有巡检记录（数据库存储的是北京时间，直接使用北京时间查询）
        // 只查询当前巡检员的记录
        $beijingToday = now('Asia/Shanghai')->format('Y-m-d');
        $start = $beijingToday . ' 00:00:00';
        $end = $beijingToday . ' 23:59:59';

        $todayInspectionsQuery = \App\Models\Inspection::whereBetween('inspect_time', [$start, $end])
            ->whereIn('space_id', $spaces->pluck('space_id'));
        
        // 只查询当前登录巡检员的巡检记录
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $todayInspectionsQuery->where('inspector_id', $inspector->inspector_id);
        }
        
        $todayInspections = $todayInspectionsQuery->get()->keyBy('space_id');

        // BUG-017：一次性取出本批车位被覆盖的生效租约（主车位 + space_ids 附加车位），
        // 按 space_id 建映射；避免逐车位访问 activeLease 关系（仅匹配主 space_id）漏掉附加车位。
        $leaseMap = SpaceLease::mapBySpace($spaces->pluck('space_id')->all(), ['customer', 'vehicle']);

        // 获取今天的日期（用于判断租赁是否到期）
        $today = now('Asia/Shanghai')->startOfDay();

        $data = $spaces->map(function ($space) use ($todayInspections, $today, $leaseMap) {
            $lease = $leaseMap->get($space->space_id);
            
            // 判断租赁是否到期（统一使用模型额度口径）
            $isExpired = $lease ? $lease->isExpired() : false;
            
            // 根据今天的巡检记录计算巡检状态
            $inspection = $todayInspections->get($space->space_id);
            if ($inspection) {
                // 今天有巡检记录
                $inspectStatus = $inspection->is_mismatch ? 'mismatch' : 'inspected';
            } elseif ($isExpired) {
                // 租赁已到期
                $inspectStatus = 'expired';
            } else {
                // 今天没有巡检记录且未到期
                $inspectStatus = 'vacant';
            }
            
            return [
                'id' => $space->space_id,
                'space_no' => $space->space_id,
                'area' => $space->area,
                'status' => $inspectStatus, // 巡检状态（包含到期状态）
                'lease' => $lease ? [
                    'id' => $lease->lease_id,
                    'customer_name' => $lease->customer?->name,
                    'customer_phone' => $lease->customer?->phone,
                    'start_date' => $lease->lease_start_date?->format('Y-m-d'),
                    'end_date' => $lease->lease_start_date?->copy()->addDays($lease->total_days)->format('Y-m-d'),
                    'remaining_days' => $lease->remaining_days,
                ] : null,
            ];
        });
        
        // 根据状态筛选：先筛全量，再对结果集分页，保证 total / totalPages 与数据一致
        if ($needsStatusFilter) {
            $data = $data->filter(function ($item) use ($statusFilter) {
                return $item['status'] === $statusFilter;
            })->values();

            $total = $data->count();
            $data = $data->slice(($page - 1) * $pageSize, $pageSize)->values();
        }

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 搜索车位（根据巡检员负责范围过滤）
     */
    public function search(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'keyword' => 'required|string|min:1',
            'area' => 'nullable|string',
        ]);

        // 获取当前巡检员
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

        $keyword = $request->input('keyword');
        $area = $request->input('area');

        $query = ParkingSpace::query();

        // 如果指定了区域，先检查权限
        if ($area && $inspector && $inspector instanceof \App\Models\Inspector) {
            $hasAccess = $this->checkInspectorAreaAccess($inspector, $area);
            if (!$hasAccess) {
                return $this->error('无权限访问该区域', 403);
            }
            $query->where('area', $area);
        }

        // BUG-017：客户名/电话搜索必须覆盖多车位租约的附加车位（space_ids）。
        // orWhereHas('activeLease.customer') 关系只能匹配主 space_id，会漏掉附加车位。
        // 先按覆盖口径取所有 active 租约，customer 名/电话命中关键字的，展开 allSpaceIds 得到应命中的车位集合。
        $matchedSpaceIds = SpaceLease::where('status', 'active')
            ->whereHas('customer', function ($q) use ($keyword) {
                $q->where('name', 'like', "%{$keyword}%")
                    ->orWhere('phone', 'like', "%{$keyword}%");
            })
            ->get()
            ->flatMap(fn ($l) => $l->allSpaceIds())
            ->unique()
            ->values()
            ->all();

        $query->where(function ($q) use ($keyword, $matchedSpaceIds) {
            $q->where('space_id', 'like', "%{$keyword}%")
                ->orWhereHas('activeLease.customer', function ($q) use ($keyword) {
                    $q->where('name', 'like', "%{$keyword}%")
                        ->orWhere('phone', 'like', "%{$keyword}%");
                });

            // 仅当存在覆盖口径命中（附加车位）时才追加，避免空 IN () 非法 SQL
            if (! empty($matchedSpaceIds)) {
                $q->orWhereIn('space_id', $matchedSpaceIds);
            }
        });
        
        // 如果巡检员是负责指定车位模式，只搜索允许的车位
        if ($inspector && $inspector instanceof \App\Models\Inspector) {
            $allowedSpaceIds = $this->getInspectorAllowedSpaceIds($inspector);
            if ($allowedSpaceIds !== null) {
                $query->whereIn('space_id', $allowedSpaceIds);
            }
        }

        $spaces = $query->orderBy('area')
            ->orderBy('space_id')
            ->take(20)
            ->get();

        // BUG-017：一次性取出本批车位被覆盖的生效租约（主车位 + space_ids 附加车位）
        $leaseMap = SpaceLease::mapBySpace($spaces->pluck('space_id')->all(), ['customer', 'vehicle']);

        $data = $spaces->map(function ($space) use ($leaseMap) {
            $lease = $leaseMap->get($space->space_id);
            return [
                'id' => $space->space_id,
                'space_no' => $space->space_id,
                'area' => $space->area,
                'status' => $space->status,
                'lease' => $lease ? [
                    'id' => $lease->lease_id,
                    'customer_name' => $lease->customer?->name,
                    'end_date' => $lease->lease_start_date?->copy()->addDays($lease->total_days)->format('Y-m-d'),
                ] : null,
            ];
        });

        return $this->success($data);
    }

    /**
     * 创建区域（通过创建该区域的第一个车位）
     */
    public function store(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'code' => 'required|string|max:50',
            'name' => 'required|string|max:50',
            'remark' => 'nullable|string',
        ]);

        // 区域是通过车位表中的 area 字段实现的
        // 创建该区域的一个示例车位来建立区域
        $spaceId = $request->code . '-001';
        
        // 检查车位是否已存在
        $existingSpace = ParkingSpace::where('space_id', $spaceId)->first();
        if ($existingSpace) {
            return $this->error('该区域已存在', 400);
        }

        // 创建第一个车位来建立区域
        ParkingSpace::create([
            'space_id' => $spaceId,
            'area' => $request->name,
            'location_desc' => $request->name . '第1号车位',
            'status' => 'vacant',
        ]);

        return $this->success(['code' => $request->code, 'name' => $request->name], '区域创建成功');
    }

    /**
     * 获取区域详情
     */
    public function show(string $id): \Illuminate\Http\JsonResponse
    {
        // 区域名称就是ID
        $spaces = ParkingSpace::where('area', $id)
            ->with(['activeLease.customer', 'activeLease.vehicle'])
            ->get();

        return $this->success([
            'id' => $id,
            'name' => $id,
            'spaces_count' => $spaces->count(),
            'leased_count' => $spaces->where('status', 'leased')->count(),
            'spaces' => $spaces,
        ]);
    }

    /**
     * 更新区域
     */
    public function update(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'name' => 'required|string|max:50',
        ]);

        $newName = $request->name;

        // 区域的身份是车位表里的 area 值（即 name）。若前端拿 store 返回的 code 当 id 传进来，
        // 下面的 where 会匹配 0 行却依旧返回"更新成功"（静默无效）。先确认区域确实存在。
        if (ParkingSpace::where('area', $id)->count() === 0) {
            return $this->error('区域不存在', 404);
        }

        \DB::transaction(function () use ($id, $newName) {
            // 更新该区域下所有车位的区域名称
            ParkingSpace::where('area', $id)->update(['area' => $newName]);

            // 重命名必须级联巡检员辖区配置：否则 inspectors.assigned_areas 残留旧名，
            // checkInspectorAreaAccess 精确比较失败 → 巡检员对该区永久 403。
            \App\Models\Inspector::query()->get()->each(function ($inspector) use ($id, $newName) {
                $areas = $inspector->assigned_areas ?? [];
                $spaces = $inspector->assigned_spaces ?? [];
                $changed = false;

                if (is_array($areas) && in_array($id, $areas, true)) {
                    $areas = collect($areas)
                        ->map(fn ($a) => $a === $id ? $newName : $a)
                        ->unique()
                        ->values()
                        ->all();
                    $changed = true;
                }

                if (is_array($spaces)) {
                    $spaces = collect($spaces)->map(function ($s) use ($id, $newName, &$changed) {
                        if (is_array($s) && ($s['area'] ?? null) === $id) {
                            $changed = true;
                            $s['area'] = $newName;
                        }

                        return $s;
                    })->all();
                }

                if ($changed) {
                    $inspector->assigned_areas = $areas;
                    $inspector->assigned_spaces = $spaces;
                    $inspector->save();
                }
            });
        });

        return $this->success(['name' => $newName], '区域更新成功');
    }

    /**
     * 删除区域
     */
    public function destroy(string $id): \Illuminate\Http\JsonResponse
    {
        // 区域由车位表的 area 值构成：id 若不在已知区域列表中（例如传了 store 返回的 code），
        // 原实现会走到"无车位 → 删除成功"分支，产生假成功。先校验区域身份。
        $exists = ParkingSpace::where('area', $id)->exists();
        if (! $exists) {
            return $this->error('区域不存在', 404);
        }

        // 检查该区域下是否有车位
        $count = ParkingSpace::where('area', $id)->count();

        if ($count > 0) {
            return $this->error('该区域下还有车位，无法删除', 400);
        }

        return $this->success(null, '区域删除成功');
    }

    /**
     * 检查巡检员是否有权限访问指定区域
     */
    private function checkInspectorAreaAccess(\App\Models\Inspector $inspector, string $area): bool
    {
        $assignmentMode = $inspector->assignment_mode ?? 'whole_areas';
        $assignedAreas = $inspector->assigned_areas ?? [];
        $assignedSpaces = $inspector->assigned_spaces ?? [];

        if (!is_array($assignedAreas)) {
            $assignedAreas = [];
        }
        if (!is_array($assignedSpaces)) {
            $assignedSpaces = [];
        }

        // 如果是负责整个区域模式
        if ($assignmentMode === 'whole_areas') {
            if (empty($assignedAreas)) {
                return false;
            }
            // 检查区域是否在允许列表中（直接比较，不去掉"区"后缀）
            return in_array($area, $assignedAreas);
        }

        // 如果是负责指定车位模式，检查该区域下是否有允许的车位
        if ($assignmentMode === 'area_spaces' || $assignmentMode === 'cross_spaces') {
            foreach ($assignedSpaces as $space) {
                if (is_array($space)) {
                    $spaceArea = $space['area'] ?? '';
                } else {
                    // 从space_id提取区域（如 "A区-001" -> "A区"）
                    $parts = explode('-', $space);
                    $spaceArea = $parts[0] ?? '';
                }
                if ($spaceArea === $area) {
                    return true;
                }
            }
            return false;
        }

        return false;
    }

    /**
     * 获取巡检员允许访问的车位ID列表
     * 返回null表示允许访问所有车位（负责整个区域模式）
     * 返回数组表示只允许访问指定的车位ID
     */
    private function getInspectorAllowedSpaceIds(\App\Models\Inspector $inspector): ?array
    {
        $assignmentMode = $inspector->assignment_mode ?? 'whole_areas';
        
        // 负责整个区域模式 - 允许访问该区域下所有车位
        if ($assignmentMode === 'whole_areas') {
            return null;
        }
        
        // 负责指定车位模式 - 只返回允许的车位ID
        $assignedSpaces = $inspector->assigned_spaces ?? [];
        if (!is_array($assignedSpaces)) {
            $assignedSpaces = [];
        }
        
        $spaceIds = [];
        foreach ($assignedSpaces as $space) {
            if (is_array($space)) {
                $spaceIds[] = $space['space_id'] ?? '';
            } else {
                $spaceIds[] = $space;
            }
        }
        
        return array_filter($spaceIds);
    }
}
