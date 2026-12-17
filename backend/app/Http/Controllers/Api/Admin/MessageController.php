<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\AdminMessage;
use App\Models\AdminMessageRead;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MessageController extends AdminBaseController
{
    /**
     * 当前管理员 ID（字符串形式，用于消息可见性与按人已读判定）
     */
    private function adminIdString(): ?string
    {
        $id = $this->getAdminId();

        return $id === null ? null : (string) $id;
    }

    /**
     * 获取消息列表
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'type' => 'nullable|in:system,notification,alert,all',
            'is_read' => 'nullable|boolean',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);
        $adminId = $this->adminIdString();

        // 可见范围：本人的专属消息 + 公共消息；已读状态按「当前管理员视角」计算
        $query = AdminMessage::query()->visibleTo($adminId)->withReadState($adminId);

        // 类型筛选
        if ($request->has('type') && $request->type !== 'all') {
            $query->where('type', $request->type);
        }

        // 已读状态筛选（公共消息的已读状态来自 admin_message_reads）
        if ($request->has('is_read')) {
            $query->readStateIs($adminId, $request->boolean('is_read'));
        }

        $total = $query->count();
        $messages = $query->orderBy('created_at', 'desc')
            ->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        $data = $messages->map(function ($message) use ($adminId) {
            $isRead = $message->is_read_effective !== null
                ? (bool) $message->is_read_effective
                : $message->isReadBy($adminId);

            return [
                'message_id' => $message->message_id,
                'type' => $message->type,
                'title' => $message->title,
                'content' => $message->content,
                'is_read' => $isRead,
                'read_at' => $message->read_at?->format('Y-m-d H:i:s'),
                'related_object' => $message->related_object,
                'related_object_id' => $message->related_object_id,
                'created_at' => $message->created_at?->format('Y-m-d H:i:s'),
            ];
        });

        return $this->paginate($data, $total, $page, $pageSize);
    }

    /**
     * 标记消息为已读
     */
    public function markAsRead(Request $request, string $id): JsonResponse
    {
        $adminId = $this->adminIdString();

        $message = AdminMessage::query()->visibleTo($adminId)->find($id);

        if (! $message) {
            return $this->error('消息不存在', 404);
        }

        $message->markReadBy($adminId);

        return $this->success([
            'message_id' => $message->message_id,
            'is_read' => $message->isReadBy($adminId),
            'read_at' => $this->resolveReadAt($message, $adminId),
        ], '标记已读成功');
    }

    /**
     * 取「该管理员视角」的已读时间（公共消息取自按人已读记录）
     */
    private function resolveReadAt(AdminMessage $message, ?string $adminId): ?string
    {
        if ($message->isPublic() && $adminId) {
            $row = AdminMessageRead::query()
                ->where('admin_id', $adminId)
                ->where('message_id', $message->message_id)
                ->first();

            return $row?->read_at?->format('Y-m-d H:i:s');
        }

        return $message->read_at?->format('Y-m-d H:i:s');
    }

    /**
     * 批量标记消息为已读
     */
    public function markAllAsRead(Request $request): JsonResponse
    {
        $request->validate([
            'message_ids' => 'nullable|array',
            'message_ids.*' => 'string',
        ]);

        $adminId = $this->adminIdString();

        // 如果提供了消息ID列表，则只标记这些消息
        if ($request->has('message_ids')) {
            $messageIds = $request->input('message_ids');

            $messages = AdminMessage::query()
                ->whereIn('message_id', $messageIds)
                ->visibleTo($adminId)
                ->get();

            $count = 0;
            foreach ($messages as $message) {
                if ($message->isReadBy($adminId)) {
                    continue;
                }
                $message->markReadBy($adminId);
                $count++;
            }
        } else {
            // 否则标记所有未读消息（公共消息按人记录，不影响其他管理员）
            $count = AdminMessage::markAllAsRead($adminId);
        }

        return $this->success([
            'marked_count' => $count,
        ], "成功标记 {$count} 条消息为已读");
    }

    /**
     * 获取未读消息数量
     */
    public function getUnreadCount(Request $request): JsonResponse
    {
        $adminId = $this->adminIdString();

        $totalUnread = AdminMessage::getUnreadCount($adminId);

        // 各类型未读数量（同样按当前管理员视角计算）
        $typeCounts = AdminMessage::query()
            ->select('type')
            ->selectRaw('COUNT(*) as count')
            ->visibleTo($adminId)
            ->readStateIs($adminId, false)
            ->groupBy('type')
            ->pluck('count', 'type')
            ->toArray();

        return $this->success([
            'total' => $totalUnread,
            'by_type' => [
                'system' => $typeCounts['system'] ?? 0,
                'notification' => $typeCounts['notification'] ?? 0,
                'alert' => $typeCounts['alert'] ?? 0,
            ],
        ]);
    }

    /**
     * 删除消息
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $adminId = $this->adminIdString();

        $message = AdminMessage::query()->visibleTo($adminId)->find($id);

        if (! $message) {
            return $this->error('消息不存在', 404);
        }

        $message->delete();

        // 同步清理按人已读记录，避免孤儿行
        AdminMessageRead::query()->where('message_id', $message->message_id)->delete();

        return $this->success(null, '消息删除成功');
    }

    /**
     * 获取消息详情
     */
    public function show(Request $request, string $id): JsonResponse
    {
        $adminId = $this->adminIdString();

        $message = AdminMessage::query()->visibleTo($adminId)->find($id);

        if (! $message) {
            return $this->error('消息不存在', 404);
        }

        // 自动标记为已读（按当前管理员记录）
        $message->markReadBy($adminId);

        return $this->success([
            'message_id' => $message->message_id,
            'type' => $message->type,
            'title' => $message->title,
            'content' => $message->content,
            'is_read' => $message->isReadBy($adminId),
            'read_at' => $this->resolveReadAt($message, $adminId),
            'related_object' => $message->related_object,
            'related_object_id' => $message->related_object_id,
            'created_at' => $message->created_at?->format('Y-m-d H:i:s'),
            'updated_at' => $message->updated_at?->format('Y-m-d H:i:s'),
        ]);
    }
}
