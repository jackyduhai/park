<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Message extends Model
{
    use HasFactory;

    protected $primaryKey = 'message_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'message_id',
        'customer_id',
        'type',
        'title',
        'content',
        'is_read',
        'read_at',
    ];

    /**
     * 应隐藏的属性 - 保护敏感字段
     */
    protected $hidden = [
        // 如有敏感字段，请在此添加
    ];

    protected $casts = [
        'is_read' => 'boolean',
        'read_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * message_id 为字符串主键且无默认值，创建时自动生成，
     * 避免调用方漏传导致 SQL 报错（历史 bug：站内信创建全线失败）
     */
    protected static function booted(): void
    {
        static::creating(function (self $message) {
            if (! $message->message_id) {
                $message->message_id = 'MSG'.date('YmdHis').strtoupper(bin2hex(random_bytes(5)));
            }
        });
    }

    /**
     * 关联客户
     */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class, 'customer_id', 'customer_id');
    }

    /**
     * 标记为已读
     */
    public function markAsRead(): void
    {
        if (!$this->is_read) {
            $this->update([
                'is_read' => true,
                'read_at' => now('Asia/Shanghai'),
            ]);
        }
    }
}
