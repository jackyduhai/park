<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TemporaryRental extends Model
{
    use HasFactory;

    protected $primaryKey = 'rental_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'rental_id',
        'space_id',
        'lease_id',
        'start_date',
        'end_date',
        'plate_numbers',
        'temp_customer_name',
        'temp_customer_phone',
        'status',
        'created_by',
        'remark',
    ];

    protected $casts = [
        'start_date' => 'date',
        'end_date' => 'date',
        'plate_numbers' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 命中检测：给定的车位+日期是否被某个活跃的临时出租覆盖。
     * 调用方可以额外检查车牌是否在授权列表中。
     */
    public static function coversSpace(string $spaceId, string $date, ?string $plateNumber = null): ?self
    {
        $q = static::query()
            ->where('space_id', $spaceId)
            ->where('status', 'active')
            ->whereDate('start_date', '<=', $date)
            ->whereDate('end_date', '>=', $date);

        $rental = $q->first();
        if (! $rental) return null;

        // 车牌匹配：plate_numbers 为空 = 纯闲置登记（无免扣车辆）→ 不匹配任何车牌。
        // 闲置申报/临时出租的语义（按产品确认）：登记车辆停放照常扣减（巡检端会收到
        // "已申报闲置但实际停放"提醒），只有明确登记在授权名单里的临时车辆才免扣。
        // 旧的"空名单 = 任意车牌免检"分支是 B-14 所述白名单后门，已关闭。
        $plates = $rental->plate_numbers;
        if (! is_array($plates) || count($plates) === 0) {
            return null;
        }
        $normalized = strtoupper(preg_replace('/[\s\x{00B7}\x{30FB}\x{2022}\x{FF65}\-]/u', '', $plateNumber ?? ''));
        $match = false;
        foreach ($plates as $p) {
            if (is_string($p) && strtoupper(preg_replace('/[\s\x{00B7}\x{30FB}\x{2022}\x{FF65}\-]/u', '', $p)) === $normalized) {
                $match = true; break;
            }
        }
        if (! $match) return null;
        return $rental;
    }

    public function space(): BelongsTo
    {
        return $this->belongsTo(ParkingSpace::class, 'space_id', 'space_id');
    }

    public function lease(): BelongsTo
    {
        return $this->belongsTo(SpaceLease::class, 'lease_id', 'lease_id');
    }
}
