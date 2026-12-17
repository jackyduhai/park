<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Inspection extends Model
{
    use HasFactory;

    protected $primaryKey = 'inspection_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'inspection_id',
        'space_id',
        'plate_number',
        'vehicle_id',
        'customer_id',
        'inspector_id',
        'inspector_name',
        'photo_url',
        'photo_key',
        'inspect_time',
        'is_mismatch',
        'mismatch_reason',
        'is_temporary',
        'request_id',
        'photo_status',
        'photo_archive_date',
        'sync_status',
    ];

    /**
     * 应隐藏的属性 - 保护敏感字段
     */
    protected $hidden = [
        'photo_key',
    ];

    protected $casts = [
        'inspect_time' => 'datetime',
        'is_mismatch' => 'boolean',
        'is_temporary' => 'boolean',
        'photo_archive_date' => 'date',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 关联车位
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(ParkingSpace::class, 'space_id', 'space_id');
    }

    /**
     * 关联巡检员
     */
    public function inspector(): BelongsTo
    {
        return $this->belongsTo(Inspector::class, 'inspector_id', 'inspector_id');
    }
}
