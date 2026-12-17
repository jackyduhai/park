<?php

namespace App\Http\Controllers\Api;

use App\Models\ParkingSpace;
use App\Models\Report;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class ReportController extends Controller
{
    /**
     * 获取异常上报列表
     */
    public function index(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'status' => 'nullable|in:pending,processing,resolved',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        $query = Report::with(['space', 'inspector'])
            ->orderBy('created_at', 'desc');

        if ($request->has('status')) {
            $query->where('status', $request->status);
        }

        // 巡检员只能看自己的上报（Inspector 主键为 inspector_id，误用 ->id 会导致结果恒为空）
        if ($request->user('inspector')) {
            $query->where('inspector_id', $request->user('inspector')->inspector_id);
        }

        $total = $query->count();
        $reports = $query->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        $data = $reports->map(function ($report) {
            return [
                'id' => $report->report_id,
                'space' => [
                    'id' => $report->space?->space_id,
                    'space_no' => $report->space?->space_id,
                    'area' => $report->space?->area,
                ],
                'type' => $report->type,
                'type_text' => $report->type_text,
                'description' => $report->description,
                'photos' => $report->photos,
                'status' => $report->status,
                'status_text' => $report->status_text,
                'inspector' => [
                    'id' => $report->inspector?->inspector_id,
                    'name' => $report->inspector?->name,
                ],
                'created_at' => $report->created_at?->format('Y-m-d H:i:s'),
                'handled_at' => $report->handled_at?->format('Y-m-d H:i:s'),
                'handle_note' => $report->handle_note,
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 创建异常上报
     */
    public function store(Request $request): \Illuminate\Http\JsonResponse
    {
        // photos 有两种提交形态，校验规则不能混用：
        //   ① 文件数组（直接上传）  ② 字符串数组（先调 upload-photo 拿到 URL）
        // 原实现对文件形态完全不设防（无 image/mimes/max），可上传 .php 并通过
        // /storage/reports/*.php 被 php-fpm 解析执行（P0）。此处按形态分别收紧。
        $rules = [
            'space_id' => 'required|exists:parking_spaces,space_id',
            // P2-2: 与 DB reports.type enum('occupied','damaged','other') 保持一致
            'type' => 'required|in:occupied,damaged,other',
            'description' => 'required|string|max:1000',
        ];

        if ($request->hasFile('photos')) {
            // 文件形态：必须是图片、限制格式与单张大小，并限制最多 9 张（与原字符串形态一致）
            $rules['photos'] = 'array|max:9';
            $rules['photos.*'] = 'required|file|image|mimes:jpeg,jpg,png,webp|max:5120';
        } else {
            // 字符串形态：URL 白名单式宽松校验，同样限制最多 9 条
            $rules['photos'] = 'nullable|array|max:9';
            $rules['photos.*'] = 'nullable|string|max:500';
        }

        $request->validate($rules);

        $inspector = $request->user('inspector');
        if (! $inspector) {
            return $this->error('未登录', 401);
        }

        // 辖区校验：巡检员只能对负责范围内的车位上报（原实现不校验，任意巡检员
        // 可对任何车位提交上报，产生越权数据）。
        // 说明：辖区配置为空时不阻断，避免误伤历史遗留账号的正常上报。
        $space = ParkingSpace::where('space_id', $request->space_id)->first();
        if ($space) {
            $mode = $inspector->assignment_mode ?? 'whole_areas';

            if ($mode === 'whole_areas') {
                $assignedAreas = $inspector->assigned_areas ?? [];
                if (is_array($assignedAreas) && ! empty($assignedAreas)
                    && ! in_array($space->area, $assignedAreas, true)) {
                    return $this->error('该车位所在区域不在您的负责范围内', 403);
                }
            } else {
                $assignedSpaces = $inspector->assigned_spaces ?? [];
                $allowedSpaceIds = [];
                foreach ((array) $assignedSpaces as $item) {
                    $allowedSpaceIds[] = is_array($item) ? ($item['space_id'] ?? '') : (string) $item;
                }
                $allowedSpaceIds = array_filter($allowedSpaceIds);

                if (! empty($allowedSpaceIds) && ! in_array($space->space_id, $allowedSpaceIds, true)) {
                    return $this->error('该车位不在您的负责范围内', 403);
                }
            }
        }

        // 上传照片：优先处理文件上传，其次接受已上传的 URL 字符串
        $photoUrls = [];
        if ($request->hasFile('photos')) {
            foreach ($request->file('photos') as $photo) {
                // 纵深防御：校验规则已限 9 张，此处再兜底一次，防止规则被后续改动绕过
                if (count($photoUrls) >= 9) {
                    return $this->error('照片最多 9 张', 422);
                }
                $path = $photo->store('reports', 'public');
                $photoUrls[] = Storage::disk('public')->url($path);
            }
        } elseif (is_array($request->input('photos'))) {
            foreach ($request->input('photos') as $photo) {
                if (is_string($photo) && $photo !== '') {
                    if (count($photoUrls) >= 9 || strlen($photo) > 500) {
                        return $this->error('照片参数不合法', 422);
                    }
                    $photoUrls[] = $photo;
                }
            }
        }

        // P3-6: report_id 主键不自增，必须显式赋值（UUID）
        $report = Report::create([
            'report_id' => \App\Support\Ids::make('R'),
            'space_id' => $request->space_id,
            'inspector_id' => $inspector->inspector_id,
            'type' => $request->type,
            'description' => $request->description,
            'photos' => $photoUrls,
            'status' => 'pending',
        ]);

        return $this->success([
            'id' => $report->report_id,
            'type' => $report->type,
            'type_text' => $report->type_text,
            'status' => $report->status,
            'status_text' => $report->status_text,
            'created_at' => $report->created_at?->format('Y-m-d H:i:s'),
        ], '异常上报成功');
    }

    /**
     * 获取异常上报详情
     */
    public function show(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $report = Report::with(['space', 'inspector'])->find($id);

        if (! $report) {
            return $this->error('异常上报不存在', 404);
        }

        // P2-7: 水平越权防护 - 巡检员只能查看自己的上报
        $inspector = $request->user('inspector');
        if ($inspector && $report->inspector_id !== $inspector->inspector_id) {
            return $this->error('无权查看该上报', 403);
        }

        return $this->success([
            'id' => $report->report_id,
            'space' => [
                'space_id' => $report->space?->space_id,
                'space_no' => $report->space?->space_id,
                'area' => $report->space?->area,
            ],
            'type' => $report->type,
            'type_text' => $report->type_text,
            'description' => $report->description,
            'photos' => $report->photos,
            'status' => $report->status,
            'status_text' => $report->status_text,
            'inspector' => [
                'id' => $report->inspector?->inspector_id,
                'name' => $report->inspector?->name,
            ],
            'created_at' => $report->created_at?->format('Y-m-d H:i:s'),
            'handled_at' => $report->handled_at?->format('Y-m-d H:i:s'),
            'handle_note' => $report->handle_note,
        ]);
    }

    /**
     * 更新异常上报状态(管理员)
     */
    public function updateStatus(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'status' => 'required|in:processing,resolved',
            // 巡检员处理时填写的备注，落库到 reports.handle_note
            'handle_note' => 'nullable|string|max:500',
        ]);

        $report = Report::find($id);

        if (! $report) {
            return $this->error('异常上报不存在', 404);
        }

        // P2-7: 越权防护 - 巡检员只能更新"自己上报且仍在 pending/processing 状态"的报告，
        // 不能修改他人上报，也不能直接变 resolved。
        $inspector = $request->user('inspector');
        if ($inspector && $report->inspector_id !== $inspector->inspector_id) {
            return $this->error('无权处理他人上报', 403);
        }
        if ($inspector && $request->status === 'resolved') {
            return $this->error('巡检员不能直接标记为已解决，请提交给管理员处理', 403);
        }

        // 状态机：resolved 为终态，禁止回退（原实现可把管理员已 resolved 的报告改回
        // processing，且 handled_at / handle_note 残留，产生"已处理却显示处理中"的脏数据）
        if ($report->status === 'resolved') {
            return $this->error('该上报已处理完成，不可再变更状态', 400);
        }
        // 巡检员侧只能做 pending → processing 的推进
        if ($inspector && $report->status !== 'pending') {
            return $this->error('该上报已在处理中，无法再次更新', 400);
        }

        // 注意：reports 表没有 resolved_at / resolution_note 列，实际列为 handled_at / handle_note
        $updateData = ['status' => $request->status];

        if ($request->filled('handle_note')) {
            $updateData['handle_note'] = $request->input('handle_note');
        }
        if ($request->status === 'resolved') {
            $updateData['handled_at'] = now('Asia/Shanghai');
        }

        $report->update($updateData);

        return $this->success([
            'id' => $report->report_id,
            'status' => $report->status,
            'status_text' => $report->status_text,
            'handled_at' => $report->handled_at?->format('Y-m-d H:i:s'),
            'handle_note' => $report->handle_note,
        ], '状态更新成功');
    }

    /**
     * P3-10: 提交异常上报（巡检员专用）
     * 该方法早期实现，现已由 store() 替代。保留作为向后兼容 stub，统一返回 410。
     * @deprecated since 2026-09; use store() instead.
     */
    public function submitReport(Request $request): \Illuminate\Http\JsonResponse
    {
        return $this->error('该接口已废弃，请使用 POST /api/reports', 410);
    }

    /**
     * P3-10: 上传照片（用于异常上报）
     * 该方法已被巡检专用上传接口替代。
     * @deprecated since 2026-09; use POST /api/inspections/upload-photo instead.
     */
    public function uploadPhoto(Request $request): \Illuminate\Http\JsonResponse
    {
        return $this->error('该接口已废弃，请使用 POST /api/inspections/upload-photo', 410);
    }
}
