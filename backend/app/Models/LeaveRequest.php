<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LeaveRequest extends Model
{
    use HasFactory;

    protected $primaryKey = 'request_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'request_id',
        'customer_id',
        'reporter_type',
        'reporter_id',
        'reporter_name',
        'evidence',
        'space_id',
        'lease_id',
        'start_date',
        'end_date',
        'reason',
        'status',
        'reviewed_by',
        'reviewed_at',
        'review_note',
        'rental_id',
    ];

    protected $casts = [
        'start_date' => 'date',
        'end_date' => 'date',
        'reviewed_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    // 序列化时自动带上上报来源的中文说明，供各端列表直接展示
    protected $appends = ['reporter_type_text'];

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class, 'customer_id', 'customer_id');
    }

    public function space(): BelongsTo
    {
        return $this->belongsTo(ParkingSpace::class, 'space_id', 'space_id');
    }

    public function lease(): BelongsTo
    {
        return $this->belongsTo(SpaceLease::class, 'lease_id', 'lease_id');
    }

    /**
     * 上报来源的中文说明
     */
    public function getReporterTypeTextAttribute(): string
    {
        return self::reporterTypeTexts()[$this->reporter_type] ?? '未知来源';
    }

    /**
     * 上报来源说明字典
     */
    public static function reporterTypeTexts(): array
    {
        return [
            'customer' => '车主自助',
            'inspector' => '巡检员上报',
            'system' => '系统识别',
        ];
    }
}
