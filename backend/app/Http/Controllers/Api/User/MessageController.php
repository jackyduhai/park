<?php

namespace App\Http\Controllers\Api\User;

use App\Http\Controllers\Api\Controller;
use App\Models\Message;
use Illuminate\Http\Request;

class MessageController extends Controller
{
    /**
     * 获取用户消息列表（支持分页和类型筛选，支持 customer 和 inspector）
     */
    public function index(Request $request): \Illuminate\Http\JsonResponse
    {
        $user = $this->getUser($request);

        if (! $user) {
            return $this->error('未登录', 401);
        }

        $request->validate([
            // 与小程序筛选条对应：expiry 映射到 DB 的 expiry_reminder/expiry_today
            'type' => 'nullable|in:all,expiry,mismatch,renewal,inspection',
            'is_read' => 'nullable|boolean',
            'page' => 'integer|min:1',
            'pageSize' => 'integer|min:1|max:100',
        ]);

        $page = $request->input('page', 1);
        $pageSize = $request->input('pageSize', 20);

        // 根据用户类型构建查询
        $query = $this->getMessageQuery($user);

        // 类型筛选（历史 bug：校验的是 system/inspection/lease，与 DB 枚举和小程序均不匹配）
        // ConvertEmptyStringsToNull 会把小程序传的 '' 转成 null。统一把 null/空串/'all' 视作"不筛"，
        // 与校验规则的 in:all,expiry,mismatch,renewal,inspection 口径一致。
        $type = $request->input('type', 'all') ?? 'all';
        if ($type === 'all' || $type === '') {
            // 不追加 type 过滤条件
        } elseif ($type === 'expiry') {
            $query->whereIn('type', ['expiry_reminder', 'expiry_today']);
        } else {
            $query->where('type', $type);
        }

        // 已读状态筛选
        if ($request->has('is_read')) {
            $query->where('is_read', $request->is_read);
        }

        $total = $query->count();
        $messages = $query->skip(($page - 1) * $pageSize)
            ->take($pageSize)
            ->get();

        $data = $messages->map(function ($message) {
            return [
                'id' => $message->message_id,
                'title' => $message->title,
                'content' => $message->content,
                'type' => $message->type,
                'type_text' => $this->getTypeText($message->type),
                'is_read' => $message->is_read,
                'created_at' => $message->created_at?->format('Y-m-d H:i:s'),
                'read_at' => $message->read_at?->format('Y-m-d H:i:s'),
            ];
        });

        // 获取未读消息数
        $unreadCount = $this->getMessageQuery($user)
            ->where('is_read', false)
            ->count();

        return $this->success([
            'list' => $data,
            'unread_count' => $unreadCount,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'pageSize' => $pageSize,
                'totalPages' => (int) ceil($total / $pageSize),
            ],
        ]);
    }

    /**
     * 标记消息已读
     */
    public function markAsRead(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $user = $this->getUser($request);

        if (! $user) {
            return $this->error('未登录', 401);
        }

        $query = $this->getMessageQuery($user);
        $message = $query->where('message_id', $id)->first();

        if (! $message) {
            return $this->error('消息不存在', 404);
        }

        $message->markAsRead();

        return $this->success(null, '标记已读成功');
    }

    /**
     * 获取未读消息数量
     */
    public function getUnreadCount(Request $request): \Illuminate\Http\JsonResponse
    {
        $user = $this->getUser($request);

        if (! $user) {
            return $this->error('未登录', 401);
        }

        $count = $this->getMessageQuery($user)
            ->where('is_read', false)
            ->count();

        return $this->success(['count' => $count]);
    }

    /**
     * 标记全部已读
     */
    public function markAllAsRead(Request $request): \Illuminate\Http\JsonResponse
    {
        $user = $this->getUser($request);

        if (! $user) {
            return $this->error('未登录', 401);
        }

        $this->getMessageQuery($user)
            ->where('is_read', false)
            ->update([
                'is_read' => true,
                'read_at' => now(),
            ]);

        return $this->success(null, '全部已读');
    }

    /**
     * 删除单条消息（仅能删除自己的消息）
     */
    public function destroy(Request $request, string $id): \Illuminate\Http\JsonResponse
    {
        $user = $this->getUser($request);

        if (! $user) {
            return $this->error('未登录', 401);
        }

        $message = $this->getMessageQuery($user)->where('message_id', $id)->first();

        if (! $message) {
            return $this->error('消息不存在', 404);
        }

        $message->delete();

        return $this->success(null, '删除成功');
    }

    /**
     * 清空当前用户的全部消息
     */
    public function destroyAll(Request $request): \Illuminate\Http\JsonResponse
    {
        $user = $this->getUser($request);

        if (! $user) {
            return $this->error('未登录', 401);
        }

        $this->getMessageQuery($user)->delete();

        return $this->success(null, '清空成功');
    }

    /**
     * 根据用户类型获取消息查询构建器
     */
    private function getMessageQuery($user)
    {
        $query = Message::query()->orderBy('created_at', 'desc');

        if ($user instanceof \App\Models\Inspector) {
            // 巡检员：目前消息表没有 inspector_id 字段，暂时返回空查询
            // 后续需要添加 inspector_id 字段到消息表
            $query->whereRaw('1 = 0'); // 返回空结果
        } else {
            // 车主：使用 customer_id
            $query->where('customer_id', $user->getKey());
        }

        return $query;
    }

    /**
     * 获取当前用户（支持 customer 和 inspector）
     */
    private function getUser(Request $request): ?\Illuminate\Contracts\Auth\Authenticatable
    {
        // 尝试获取 customer
        $user = $request->user('customer');
        if ($user) {
            return $user;
        }

        // 尝试获取 inspector
        $user = $request->user('inspector');
        if ($user) {
            return $user;
        }

        // 尝试从 sanctum 获取
        return $request->user();
    }

    /**
     * 获取类型文本
     * 键必须覆盖 DB 实际写入的 type（expiry_reminder / expiry_today / mismatch 等），
     * 否则车主端到期提醒与错配提醒全部显示为"其他"
     */
    private function getTypeText(string $type): string
    {
        $typeMap = [
            'system' => '系统通知',
            'inspection' => '巡检通知',
            'lease' => '租赁通知',
            'expiry_reminder' => '到期提醒',
            'expiry_today' => '到期提醒',
            'mismatch' => '错配提醒',
            'renewal' => '续租提醒',
        ];

        return $typeMap[$type] ?? '其他';
    }
}
