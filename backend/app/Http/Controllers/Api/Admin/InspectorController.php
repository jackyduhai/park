<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Inspector;
use App\Models\Inspection;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Hash;

class InspectorController extends AdminBaseController
{
    /**
     * 获取巡检员列表
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'keyword' => 'nullable|string',
            'status' => 'nullable|in:active,inactive',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        $query = Inspector::query();

        // 关键词搜索
        if ($request->has('keyword')) {
            $keyword = $request->keyword;
            $query->where(function ($q) use ($keyword) {
                $q->where('name', 'like', "%{$keyword}%")
                    ->orWhere('phone', 'like', "%{$keyword}%")
                    ->orWhere('inspector_id', 'like', "%{$keyword}%");
            });
        }

        // 状态筛选
        if ($request->has('status')) {
            $query->where('status', $request->status);
        }

        $total = $query->count();
        $inspectors = $query->orderBy('created_at', 'desc')
            ->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        // 获取今日巡检数
        $today = Carbon::today();
        $inspectorIds = $inspectors->pluck('inspector_id');
        $todayInspections = Inspection::whereIn('inspector_id', $inspectorIds)
            ->whereDate('inspect_time', $today)
            ->groupBy('inspector_id')
            ->selectRaw('inspector_id, count(*) as count')
            ->pluck('count', 'inspector_id');

        $data = $inspectors->map(function ($inspector) use ($todayInspections) {
            // 格式化负责范围显示
            $assignmentDisplay = $this->formatAssignmentDisplay($inspector);
            
            // 确保数据格式正确
            $assignedAreas = $inspector->assigned_areas ?? [];
            $assignedSpaces = $inspector->assigned_spaces ?? [];
            
            if (!is_array($assignedAreas)) {
                $assignedAreas = [];
            }
            if (!is_array($assignedSpaces)) {
                $assignedSpaces = [];
            }
            
            return [
                'id' => $inspector->inspector_id,
                'name' => $inspector->name,
                'phone' => $inspector->phone,
                'avatar_url' => $inspector->avatar_url,
                'role' => 'inspector',
                'status' => $inspector->status,
                'assignment_mode' => $inspector->assignment_mode ?? 'whole_areas',
                'assigned_areas' => $assignedAreas,
                'assigned_spaces' => $assignedSpaces,
                'assignment_display' => $assignmentDisplay,
                'today_inspections' => $todayInspections[$inspector->inspector_id] ?? 0,
                'today' => $todayInspections[$inspector->inspector_id] ?? 0,
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }
    
    /**
     * 格式化负责范围显示
     */
    private function formatAssignmentDisplay(Inspector $inspector): string
    {
        $mode = $inspector->assignment_mode ?? 'whole_areas';
        $areas = $inspector->assigned_areas ?? [];
        $spaces = $inspector->assigned_spaces ?? [];
        
        // 确保数据是数组
        if (!is_array($areas)) {
            $areas = [];
        }
        if (!is_array($spaces)) {
            $spaces = [];
        }
        
        switch ($mode) {
            case 'whole_areas':
                if (empty($areas)) {
                    return '未分配';
                }
                return implode(', ', $areas);
                
            case 'area_spaces':
                if (empty($spaces)) {
                    return '未分配';
                }
                // 按区域分组显示
                $spacesByArea = [];
                foreach ($spaces as $space) {
                    if (is_array($space)) {
                        $area = $space['area'] ?? '未知区域';
                        $spaceId = $space['space_id'] ?? '未知';
                    } else {
                        $area = '未知区域';
                        $spaceId = $space;
                    }
                    $spacesByArea[$area][] = $spaceId;
                }
                $parts = [];
                foreach ($spacesByArea as $area => $spaceIds) {
                    $parts[] = $area . ': ' . implode(', ', $spaceIds);
                }
                return implode('; ', $parts);
                
            case 'cross_spaces':
                if (empty($spaces)) {
                    return '未分配';
                }
                $spaceIds = array_map(function($s) {
                    return is_array($s) ? ($s['space_id'] ?? $s) : $s;
                }, $spaces);
                return implode(', ', $spaceIds);
                
            default:
                return '未分配';
        }
    }

    /**
     * 创建巡检员
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:50',
            'phone' => 'required|string|size:11|unique:inspectors,phone',
            'password' => 'required|string|min:6',
            // 管辖模式：缺省时默认按区域管辖（历史 bug：前端表单未传此字段导致创建被 422 拦截）
            'assignment_mode' => 'nullable|in:whole_areas,area_spaces,cross_spaces',
            'assigned_areas' => 'nullable|array',
            'assigned_areas.*' => 'string',
            'assigned_spaces' => 'nullable|array',
            'assigned_spaces.*' => 'array',
            'avatar_base64' => 'nullable|string|max:3145728', // 约 2MB 图片（base64 后约 2.6MB）
        ]);

        // P2-30 修复：校验 assigned_areas 中的区域名称必须真实存在
        if (!empty($validated['assigned_areas'])) {
            $existingAreas = \App\Models\ParkingSpace::select('area')
                ->distinct()
                ->whereNotNull('area')
                ->pluck('area')
                ->toArray();
            $invalidAreas = array_diff($validated['assigned_areas'], $existingAreas);
            if (!empty($invalidAreas)) {
                return $this->error('以下区域不存在：' . implode(', ', $invalidAreas), 422);
            }
        }

        // 生成巡检员ID - P3-6: UUID
        $inspectorId = \App\Support\Ids::make('INS');

        $data = [
            'inspector_id' => $inspectorId,
            'name' => $validated['name'],
            'phone' => $validated['phone'],
            'password_hash' => Hash::make($validated['password']),
            'status' => 'active',
            'assignment_mode' => $validated['assignment_mode'] ?? 'whole_areas',
            'assigned_areas' => $validated['assigned_areas'] ?? [],
            'assigned_spaces' => $validated['assigned_spaces'] ?? [],
        ];

        // 新建严格模式：车位被占用直接拒绝（不支持改派，改派请走编辑页）
        if (in_array($data['assignment_mode'], ['area_spaces', 'cross_spaces'], true)) {
            $requestedSpaceIds = $this->extractSpaceIds($data['assigned_spaces']);
            if (! empty($requestedSpaceIds)) {
                $this->assertSpacesExist($requestedSpaceIds);
                $this->assertSpacesNotOccupied($inspectorId, $requestedSpaceIds, false);
            }
        }

        // 处理base64头像上传
        if (!empty($validated['avatar_base64'])) {
            $avatarUrl = $this->saveBase64Avatar($validated['avatar_base64'], $inspectorId);
            if ($avatarUrl) {
                $data['avatar_url'] = $avatarUrl;
            }
        }

        $inspector = Inspector::create($data);

        return $this->success([
            'inspector_id' => $inspector->inspector_id,
            'name' => $inspector->name,
            'phone' => $inspector->phone,
            'status' => $inspector->status,
            'assignment_mode' => $inspector->assignment_mode,
            'assigned_areas' => $inspector->assigned_areas,
            'assigned_spaces' => $inspector->assigned_spaces,
            'avatar_url' => $inspector->avatar_url,
        ], '巡检员创建成功');
    }

    /**
     * 获取巡检员详情
     */
    public function show(string $id): JsonResponse
    {
        $inspector = Inspector::with(['inspections' => function ($query) {
            $query->orderBy('inspect_time', 'desc')->limit(10);
        }])->find($id);

        if (! $inspector) {
            return $this->error('巡检员不存在', 404);
        }

        // 获取统计信息
        $totalInspections = $inspector->inspections()->count();
        $mismatchCount = $inspector->inspections()->where('is_mismatch', true)->count();
        
        // 格式化负责范围显示
        $assignmentDisplay = $this->formatAssignmentDisplay($inspector);

        return $this->success([
            'inspector_id' => $inspector->inspector_id,
            'name' => $inspector->name,
            'phone' => $inspector->phone,
            'status' => $inspector->status,
            'assignment_mode' => $inspector->assignment_mode ?? 'whole_areas',
            'assigned_areas' => $inspector->assigned_areas ?? [],
            'assigned_spaces' => $inspector->assigned_spaces ?? [],
            'assignment_display' => $assignmentDisplay,
            'avatar_url' => $inspector->avatar_url,
            'last_login_at' => $inspector->last_login_at?->format('Y-m-d H:i:s'),
            'created_at' => $inspector->created_at?->format('Y-m-d H:i:s'),
            'statistics' => [
                'total_inspections' => $totalInspections,
                'mismatch_count' => $mismatchCount,
            ],
            'recent_inspections' => $inspector->inspections->map(function ($inspection) {
                return [
                    'inspection_id' => $inspection->inspection_id,
                    'space_id' => $inspection->space_id,
                    'plate_number' => $inspection->plate_number,
                    'is_mismatch' => $inspection->is_mismatch,
                    'inspect_time' => $inspection->inspect_time?->format('Y-m-d H:i:s'),
                ];
            }),
        ]);
    }

    /**
     * 更新巡检员
     */
    public function update(Request $request, string $id): JsonResponse
    {
        $inspector = Inspector::find($id);

        if (! $inspector) {
            return $this->error('巡检员不存在', 404);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:50',
            'phone' => 'required|string|size:11|unique:inspectors,phone,'.$id.',inspector_id',
            'status' => 'nullable|in:active,inactive',
            'assignment_mode' => 'nullable|in:whole_areas,area_spaces,cross_spaces',
            'assigned_areas' => 'nullable|array',
            'assigned_areas.*' => 'string',
            'assigned_spaces' => 'nullable|array',
            'assigned_spaces.*' => 'array',
            'force_reassign' => 'nullable|boolean',
            'avatar_base64' => 'nullable|string|max:3145728', // 约 2MB 图片（base64 后约 2.6MB）
        ]);

        $updateData = [
            'name' => $validated['name'],
            'phone' => $validated['phone'],
            'status' => $validated['status'] ?? $inspector->status,
            'assignment_mode' => $validated['assignment_mode'] ?? $inspector->assignment_mode ?? 'whole_areas',
            'assigned_areas' => $validated['assigned_areas'] ?? $inspector->assigned_areas ?? [],
            'assigned_spaces' => $validated['assigned_spaces'] ?? $inspector->assigned_spaces ?? [],
        ];

        // 车位占用校验（B-07 配套）：车位级分配不允许与其他巡检员重叠。
        // 冲突时默认拒绝并返回负责人；前端可确认后带 force_reassign=true 原子改派
        //（同一事务内：原巡检员解绑 + 本巡检员绑定）。
        // 头像先处理（磁盘 I/O 不放进事务）
        if (!empty($validated['avatar_base64'])) {
            $avatarUrl = $this->saveBase64Avatar($validated['avatar_base64'], $inspector->inspector_id);
            if ($avatarUrl) {
                $updateData['avatar_url'] = $avatarUrl;
            }
        }

        $reassignedFrom = [];
        $requestedSpaceIds = in_array($updateData['assignment_mode'], ['area_spaces', 'cross_spaces'], true)
            ? $this->extractSpaceIds($updateData['assigned_spaces'])
            : [];

        if (! empty($requestedSpaceIds)) {
            $this->assertSpacesExist($requestedSpaceIds);

            try {
                // 关键：把"本巡检员绑定"作为回调注入校验事务内部。
                // 原实现先提交解绑事务、再单独 update，两者之间失败会让车位从
                // 原巡检员 JSON 中移除却没落到新巡检员身上（车位凭空消失）。
                $reassignedFrom = $this->assertSpacesNotOccupied(
                    $inspector->inspector_id,
                    $requestedSpaceIds,
                    (bool) $request->boolean('force_reassign'),
                    function () use ($inspector, $updateData) {
                        $inspector->update($updateData);
                    }
                );
            } catch (\Illuminate\Http\Exceptions\HttpResponseException $e) {
                throw $e;
            } catch (\Throwable $e) {
                \Log::error('巡检员分配校验失败', ['inspector_id' => $id, 'error' => $e->getMessage()]);
                return $this->error('分配校验失败，请稍后重试', 500);
            }
        } else {
            $inspector->update($updateData);
        }

        $message = '巡检员更新成功';
        if (! empty($reassignedFrom)) {
            $from = collect($reassignedFrom)->pluck('name')->unique()->implode('、');
            $message .= '（已从 ' . $from . ' 改派 ' . count($reassignedFrom) . ' 个车位）';
        }

        return $this->success([
            'inspector_id' => $inspector->inspector_id,
            'name' => $inspector->name,
            'phone' => $inspector->phone,
            'status' => $inspector->status,
            'assignment_mode' => $inspector->assignment_mode,
            'assigned_areas' => $inspector->assigned_areas,
            'assigned_spaces' => $inspector->assigned_spaces,
            'avatar_url' => $inspector->avatar_url,
            'reassigned_from' => $reassignedFrom,
        ], $message);
    }

    /**
     * 从 assigned_spaces 提取 space_id => true 映射（兼容 [{area,space_id}] 与字符串数组两种历史格式）
     */
    private function extractSpaceIds($assignedSpaces): array
    {
        $ids = [];
        if (! is_array($assignedSpaces)) {
            return $ids;
        }
        foreach ($assignedSpaces as $item) {
            $spaceId = is_array($item) ? ($item['space_id'] ?? null) : (is_string($item) ? $item : null);
            if ($spaceId !== null && $spaceId !== '') {
                $ids[$spaceId] = true;
            }
        }

        return $ids;
    }

    /**
     * 校验车位真实存在（防止误传脏数据导致打卡校验永远失配）
     */
    private function assertSpacesExist(array $requestedSpaceIds): void
    {
        $existing = \App\Models\ParkingSpace::whereIn('space_id', array_keys($requestedSpaceIds))
            ->pluck('space_id');
        if ($existing->count() !== count($requestedSpaceIds)) {
            $missing = collect($requestedSpaceIds)->keys()->diff($existing)->implode(', ');
            abort(response()->json([
                'success' => false,
                'message' => '以下车位不存在: ' . $missing,
            ], 422));
        }
    }

    /**
     * 车位占用校验 + （可选）原子改派。
     *
     * - 事务内对其他巡检员行 lockForUpdate，校验在锁内执行；
     *   两个管理员并发改派同一车位时，后到者拿到锁后发现车位仍被占（前一个事务已提交），
     *   若其未带 force 则拒绝，若带 force 则从新持有者处移除，数据始终一致。
     * - $forceReassign=false：冲突直接 409（返回 conflicts 供前端确认改派）。
     * - $forceReassign=true：从所有持有者 JSON 中移除冲突车位并落库，返回改派明细。
     */
    private function assertSpacesNotOccupied(
        string $currentInspectorId,
        array $requestedSpaceIds,
        bool $forceReassign,
        ?\Closure $onSuccess = null
    ): array {
        return \DB::transaction(function () use ($currentInspectorId, $requestedSpaceIds, $forceReassign, $onSuccess) {
            $others = Inspector::where('inspector_id', '!=', $currentInspectorId)
                ->lockForUpdate()
                ->get();

            // 找出被其他巡检员占用的车位
            $conflicts = [];   // spaceId => [Inspector, ...]
            foreach ($others as $other) {
                $otherSpaces = $other->assigned_spaces ?? [];
                if (! is_array($otherSpaces)) {
                    continue;
                }
                foreach ($otherSpaces as $item) {
                    $spaceId = is_array($item) ? ($item['space_id'] ?? '') : (string) $item;
                    if ($spaceId !== '' && isset($requestedSpaceIds[$spaceId])) {
                        $conflicts[$spaceId][] = $other;
                    }
                }
            }

            if (empty($conflicts)) {
                // 无冲突：仍需在同一事务内完成绑定
                if ($onSuccess) {
                    $onSuccess();
                }

                return [];
            }

            if (! $forceReassign) {
                $holders = collect($conflicts)
                    ->map(fn ($list, $spaceId) => $spaceId . '（' . collect($list)->pluck('name')->unique()->implode('、') . '）')
                    ->implode('、');

                abort(response()->json([
                    'success' => false,
                    'message' => '以下车位已由其他巡检员负责: ' . $holders,
                    'conflicts' => array_keys($conflicts),
                ], 409));
            }

            // 强制改派：从原巡检员 JSON 中移除冲突车位（锁内执行，原子生效）
            $reassignedFrom = [];
            foreach ($others as $other) {
                $otherSpaces = $other->assigned_spaces ?? [];
                if (! is_array($otherSpaces) || empty($otherSpaces)) {
                    continue;
                }
                $filtered = array_values(array_filter($otherSpaces, function ($item) use ($requestedSpaceIds) {
                    $spaceId = is_array($item) ? ($item['space_id'] ?? '') : (string) $item;

                    return ! isset($requestedSpaceIds[$spaceId]);
                }));
                if (count($filtered) !== count($otherSpaces)) {
                    $removed = array_values(array_diff(
                        collect($otherSpaces)->map(fn ($item) => is_array($item) ? ($item['space_id'] ?? '') : (string) $item)->all(),
                        collect($filtered)->map(fn ($item) => is_array($item) ? ($item['space_id'] ?? '') : (string) $item)->all()
                    ));

                    $other->assigned_spaces = $filtered;
                    $other->save();

                    foreach ($removed as $spaceId) {
                        $reassignedFrom[] = [
                            'space_id' => $spaceId,
                            'inspector_id' => $other->inspector_id,
                            'name' => $other->name,
                        ];
                    }
                }
            }

            // 解绑与绑定在同一事务内提交，避免"旧巡检员已删、新巡检员未加"的中间态
            if ($onSuccess) {
                $onSuccess();
            }

            return $reassignedFrom;
        });
    }

    /**
     * 保存base64头像
     */
    private function saveBase64Avatar(string $base64Data, string $inspectorId): ?string
    {
        try {
            // 解码base64
            $imageData = base64_decode($base64Data);
            if (!$imageData) {
                return null;
            }

            // 检测图片类型
            $finfo = finfo_open(FILEINFO_MIME_TYPE);
            $mimeType = finfo_buffer($finfo, $imageData);
            finfo_close($finfo);

            $extensions = [
                'image/jpeg' => 'jpg',
                'image/png' => 'png',
                'image/gif' => 'gif',
            ];

            if (!isset($extensions[$mimeType])) {
                return null;
            }

            $extension = $extensions[$mimeType];
            $filename = "inspectors/avatars/{$inspectorId}_{$extension}.{$extension}";
            $path = storage_path('app/public/' . $filename);

            // 确保目录存在
            $dir = dirname($path);
            if (!is_dir($dir)) {
                mkdir($dir, 0755, true);
            }

            // 保存文件
            file_put_contents($path, $imageData);

            return '/storage/' . $filename;
        } catch (\Exception $e) {
            \Log::error('保存头像失败: ' . $e->getMessage());
            return null;
        }
    }

    /**
     * 删除巡检员
     */
    public function destroy(string $id): JsonResponse
    {
        $inspector = Inspector::find($id);

        if (! $inspector) {
            return $this->error('巡检员不存在', 404);
        }

        // B-05 配套修复：外键已改为 RESTRICT，存在巡检/异常记录时禁止删除巡检员
        //（原实现无任何防护：外键 CASCADE 会静默删光其全部巡检记录，改 RESTRICT 后避免 500）
        $inspectionCount = \App\Models\Inspection::where('inspector_id', $id)->count();
        $reportCount = \App\Models\Report::where('inspector_id', $id)->count();
        if ($inspectionCount > 0 || $reportCount > 0) {
            return $this->error(
                "该巡检员存在业务凭证数据（巡检记录 {$inspectionCount} 条、异常上报 {$reportCount} 条），禁止删除；如需停用请将账号状态改为禁用",
                400
            );
        }

        // 撤销该巡检员的全部登录令牌
        $inspector->tokens()->delete();

        $inspector->delete();

        return $this->success(null, '巡检员删除成功');
    }

    /**
     * 重置密码
     */
    public function resetPassword(string $id): JsonResponse
    {
        // 仅超级管理员可重置巡检员密码（普通管理员无账号管控权）
        $currentAdmin = $this->getAdminUser();
        if (! $currentAdmin || ! $currentAdmin->isSuperAdmin()) {
            return $this->error('无权操作，仅超级管理员可以重置巡检员密码', 403);
        }

        $inspector = Inspector::find($id);

        if (! $inspector) {
            return $this->error('巡检员不存在', 404);
        }

        // P2-4: 弃用 123456 弱口令；改为随机 8 位强度密码，并强制首次登录改密
        $defaultPassword = self::generateRandomPassword(8);
        $inspector->password_hash = Hash::make($defaultPassword);
        $inspector->must_change_password = true;
        $inspector->save();

        // P0-1: 密码重置后清除该用户的所有 Sanctum token，确保旧 token 失效
        $inspector->tokens()->delete();

        return $this->success([
            'inspector_id' => $inspector->inspector_id,
            'default_password' => $defaultPassword,
            'must_change_password' => true,
        ], '密码重置成功，请将初始密码告知巡检员并要求其首次登录后修改');
    }

    /**
     * 生成随机初始密码（大写+小写+数字）
     */
    private static function generateRandomPassword(int $length = 8): string
    {
        $upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
        $lower = 'abcdefghijkmnpqrstuvwxyz';
        $digits = '23456789';
        $all = $upper . $lower . $digits;

        $password = '';
        $password .= $upper[random_int(0, strlen($upper) - 1)];
        $password .= $lower[random_int(0, strlen($lower) - 1)];
        $password .= $digits[random_int(0, strlen($digits) - 1)];

        for ($i = 3; $i < $length; $i++) {
            $password .= $all[random_int(0, strlen($all) - 1)];
        }

        return str_shuffle($password);
    }
}
