<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * 公共消息的按管理员已读记录。
 *
 * 仅用于 admin_messages.admin_id IS NULL 的公共消息；
 * 专属消息（admin_id 非空）的已读状态直接存在 admin_messages.is_read 上。
 */
class AdminMessageRead extends Model
{
    protected $table = 'admin_message_reads';

    public $timestamps = false;

    protected $fillable = [
        'admin_id',
        'message_id',
        'read_at',
    ];

    protected $casts = [
        'read_at' => 'datetime',
    ];

    public function message(): BelongsTo
    {
        return $this->belongsTo(AdminMessage::class, 'message_id', 'message_id');
    }

    /**
     * 记录某管理员已读某条公共消息（重复调用幂等）
     */
    public static function markRead(string $adminId, string $messageId): void
    {
        static::query()->updateOrInsert(
            [
                'admin_id' => (string) $adminId,
                'message_id' => (string) $messageId,
            ],
            [
                'read_at' => now('Asia/Shanghai'),
            ]
        );
    }

    /**
     * 判断某管理员是否已读某条公共消息
     */
    public static function hasRead(string $adminId, string $messageId): bool
    {
        return static::query()
            ->where('admin_id', (string) $adminId)
            ->where('message_id', (string) $messageId)
            ->exists();
    }
}
