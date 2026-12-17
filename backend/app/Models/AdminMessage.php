<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AdminMessage extends Model
{
    use HasFactory;

    protected $table = 'admin_messages';

    protected $primaryKey = 'message_id';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'message_id',
        'admin_id',
        'type',
        'title',
        'content',
        'related_object',
        'related_object_id',
        'is_read',
        'read_at',
    ];

    protected $casts = [
        'is_read' => 'boolean',
        'read_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 关联管理员
     */
    public function admin(): BelongsTo
    {
        // admins 表主键为自增 id（int），admin_messages.admin_id 存其字符串形式，MySQL 会自动转换
        return $this->belongsTo(Admin::class, 'admin_id', 'id');
    }

    /**
     * 公共消息的按人已读记录（仅 admin_id IS NULL 的消息会产生记录）
     */
    public function reads(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(AdminMessageRead::class, 'message_id', 'message_id');
    }

    /**
     * 是否为公共消息（对全体管理员可见）
     */
    public function isPublic(): bool
    {
        return $this->admin_id === null || $this->admin_id === '';
    }

    /**
     * 「对某管理员而言的已读状态」SQL 表达式。
     *
     * 公共消息看 admin_message_reads，专属消息看 is_read 列。
     * 表达式求值为 1（已读）/ 0（未读）。
     *
     * @return array{0: string, 1: array<int, string>} [表达式, 绑定参数]
     */
    public static function readStateExpression(?string $adminId): array
    {
        if ($adminId === null || $adminId === '') {
            return ['admin_messages.is_read', []];
        }

        $sql = 'CASE WHEN admin_messages.admin_id IS NULL'
            .' THEN EXISTS (SELECT 1 FROM admin_message_reads amr'
            .' WHERE amr.message_id = admin_messages.message_id AND amr.admin_id = ?)'
            .' ELSE admin_messages.is_read END';

        return [$sql, [(string) $adminId]];
    }

    /**
     * 作用域：对某管理员可见（专属消息 + 公共消息）
     */
    public function scopeVisibleTo($query, ?string $adminId)
    {
        if ($adminId === null || $adminId === '') {
            return $query;
        }

        return $query->where(function ($q) use ($adminId) {
            $q->where('admin_id', $adminId)
                ->orWhereNull('admin_id');
        });
    }

    /**
     * 作用域：附加「该管理员视角的已读状态」为 is_read_effective 列
     */
    public function scopeWithReadState($query, ?string $adminId)
    {
        [$expr, $bindings] = self::readStateExpression($adminId);

        // 注意：必须先显式 select 全表列。Eloquent 一旦指定了 select/selectRaw，
        // 默认的 `select *` 会被替换掉，只保留计算列，导致其余字段全部为 null。
        return $query->select('admin_messages.*')
            ->selectRaw("({$expr}) AS is_read_effective", $bindings);
    }

    /**
     * 作用域：按「该管理员视角」筛选未读 / 已读
     */
    public function scopeReadStateIs($query, ?string $adminId, bool $isRead)
    {
        [$expr, $bindings] = self::readStateExpression($adminId);

        return $query->whereRaw("({$expr}) = ?", array_merge($bindings, [$isRead ? 1 : 0]));
    }

    /**
     * 标记该消息对某管理员已读
     */
    public function markReadBy(?string $adminId): void
    {
        if ($this->isPublic() && $adminId !== null && $adminId !== '') {
            AdminMessageRead::markRead((string) $adminId, (string) $this->message_id);

            return;
        }

        $this->markAsRead();
    }

    /**
     * 判断该消息对某管理员是否已读
     */
    public function isReadBy(?string $adminId): bool
    {
        if ($this->isPublic() && $adminId !== null && $adminId !== '') {
            return AdminMessageRead::hasRead((string) $adminId, (string) $this->message_id);
        }

        return (bool) $this->is_read;
    }

    /**
     * 标记为已读
     */
    public function markAsRead(): void
    {
        if (! $this->is_read) {
            $this->update([
                'is_read' => true,
                'read_at' => now('Asia/Shanghai'),
            ]);
        }
    }

    /**
     * 标记为未读
     */
    public function markAsUnread(): void
    {
        if ($this->is_read) {
            $this->update([
                'is_read' => false,
                'read_at' => null,
            ]);
        }
    }

    /**
     * 作用域：未读消息
     */
    public function scopeUnread($query)
    {
        return $query->where('is_read', false);
    }

    /**
     * 作用域：已读消息
     */
    public function scopeRead($query)
    {
        return $query->where('is_read', true);
    }

    /**
     * 作用域：按类型筛选
     */
    public function scopeOfType($query, string $type)
    {
        return $query->where('type', $type);
    }

    /**
     * 获取未读消息数量
     */
    public static function getUnreadCount(?string $adminId = null): int
    {
        return self::query()
            ->visibleTo($adminId)
            ->readStateIs($adminId, false)
            ->count();
    }

    /**
     * 批量标记为已读（按管理员维度）
     *
     * 专属消息：更新 admin_messages.is_read；
     * 公共消息：写入 admin_message_reads，不影响其他管理员的未读状态。
     */
    public static function markAllAsRead(?string $adminId = null): int
    {
        if ($adminId === null || $adminId === '') {
            // 未指定管理员：退化为标记全部未读消息（仅限系统内部调用）
            return self::query()
                ->where('is_read', false)
                ->update([
                    'is_read' => true,
                    'read_at' => now('Asia/Shanghai'),
                ]);
        }

        // 1. 专属消息：直接改状态位
        $personal = self::query()
            ->where('is_read', false)
            ->where('admin_id', $adminId)
            ->update([
                'is_read' => true,
                'read_at' => now('Asia/Shanghai'),
            ]);

        // 2. 公共消息：逐条写入按人已读记录
        $publicIds = self::query()
            ->whereNull('admin_id')
            ->where('is_read', false)
            ->pluck('message_id');

        $marked = 0;
        foreach ($publicIds as $messageId) {
            $exists = AdminMessageRead::query()
                ->where('admin_id', (string) $adminId)
                ->where('message_id', (string) $messageId)
                ->exists();

            if (! $exists) {
                AdminMessageRead::markRead((string) $adminId, (string) $messageId);
                $marked++;
            }
        }

        return $personal + $marked;
    }

    /**
     * 创建系统消息
     */
    public static function createSystemMessage(
        string $title,
        string $content,
        ?string $adminId = null,
        ?string $relatedObject = null,
        ?string $relatedObjectId = null
    ): self {
        return self::create([
            'message_id' => 'msg_'.time().'_'.rand(1000, 9999),
            'admin_id' => $adminId,
            'type' => 'system',
            'title' => $title,
            'content' => $content,
            'related_object' => $relatedObject,
            'related_object_id' => $relatedObjectId,
            'is_read' => false,
        ]);
    }

    /**
     * 创建通知消息
     */
    public static function createNotification(
        string $title,
        string $content,
        ?string $adminId = null,
        ?string $relatedObject = null,
        ?string $relatedObjectId = null
    ): self {
        return self::create([
            'message_id' => 'msg_'.time().'_'.rand(1000, 9999),
            'admin_id' => $adminId,
            'type' => 'notification',
            'title' => $title,
            'content' => $content,
            'related_object' => $relatedObject,
            'related_object_id' => $relatedObjectId,
            'is_read' => false,
        ]);
    }

    /**
     * 创建告警消息
     */
    public static function createAlert(
        string $title,
        string $content,
        ?string $adminId = null,
        ?string $relatedObject = null,
        ?string $relatedObjectId = null
    ): self {
        return self::create([
            'message_id' => 'msg_'.time().'_'.rand(1000, 9999),
            'admin_id' => $adminId,
            'type' => 'alert',
            'title' => $title,
            'content' => $content,
            'related_object' => $relatedObject,
            'related_object_id' => $relatedObjectId,
            'is_read' => false,
        ]);
    }
}
