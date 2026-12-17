<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Report extends Model
{
    use HasFactory;

    protected $primaryKey = 'report_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'report_id',
        'inspector_id',
        'space_id',
        'type',
        'photos',
        'description',
        'status',
        'handled_by',
        'handle_note',
        'handled_at',
    ];

    /**
     * 应隐藏的属性 - 保护敏感字段
     */
    protected $hidden = [
        // 如有敏感字段，请在此添加
    ];

    protected $casts = [
        'photos' => 'array',
        'handled_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected $appends = ['type_text', 'status_text'];

    private static array $typeTextMap = [
        'occupied' => '车辆信息与登记不符',
        'damaged' => '设施损坏',
        'other' => '其他',
    ];

    private static array $statusTextMap = [
        'pending' => '待处理',
        'processing' => '处理中',
        'resolved' => '已解决',
        'rejected' => '已驳回',
    ];

    public function getTypeTextAttribute(): string
    {
        return self::$typeTextMap[$this->type] ?? ($this->type ?? '');
    }

    public function getStatusTextAttribute(): string
    {
        return self::$statusTextMap[$this->status] ?? ($this->status ?? '');
    }

    /**
     * 关联巡检员
     */
    public function inspector(): BelongsTo
    {
        return $this->belongsTo(Inspector::class, 'inspector_id', 'inspector_id');
    }

    /**
     * 关联车位
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(ParkingSpace::class, 'space_id', 'space_id');
    }
}
