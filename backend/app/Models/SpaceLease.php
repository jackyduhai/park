<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

class SpaceLease extends Model
{
    use HasFactory;

    protected $primaryKey = 'lease_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'lease_id',
        'space_id',
        'space_ids',
        'customer_id',
        'vehicle_id',
        'plate_numbers',
        'total_days',
        'used_days',
        'total_amount',
        'lease_start_date',
        'status',
    ];

    protected $hidden = [
        // 隐藏敏感字段
    ];

    protected $casts = [
        'lease_start_date' => 'date',
        'end_date' => 'date',
        'space_ids' => 'array',
        'plate_numbers' => 'array',
        'total_amount' => 'decimal:2',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 模型保存前自动计算 end_date（用于 SQLite 等不支持 GENERATED COLUMN 的引擎）
     * 注意：end_date 现在仅作为合同参考截止日，过期判断以 used_days/total_days 为准。
     */
    protected static function booted(): void
    {
        static::saving(function (self $lease) {
            $driver = \Illuminate\Support\Facades\DB::connection()->getDriverName();
            if ($driver !== 'mysql' && $lease->lease_start_date && $lease->total_days) {
                $lease->setAttribute('end_date', $lease->lease_start_date->copy()->addDays($lease->total_days)->toDateString());
            }
        });
    }

    /**
     * 查询作用域（全系统统一的租约额度/到期判定）。
     * 替代散落在 Controller / Service / Command 中的同义 whereRaw，
     * 修复「同一业务规则多处实现、口径易漂移」问题（BUG-012）。
     * 业务口径见 isUsageExhausted()/isExpired()：以 used_days vs total_days 为准。
     */

    /**
     * 额度未耗尽：COALESCE(used_days, 0) < total_days
     */
    public function scopeNotExhausted($query)
    {
        return $query->whereRaw('COALESCE(used_days, 0) < total_days');
    }

    /**
     * 额度已用尽（纯额度口径）：COALESCE(used_days, 0) >= total_days
     */
    public function scopeExhausted($query)
    {
        return $query->whereRaw('COALESCE(used_days, 0) >= total_days');
    }

    /**
     * 仍有剩余天数（total_days - used_days > 0）
     */
    public function scopeHasRemaining($query)
    {
        return $query->whereRaw('(total_days - COALESCE(used_days, 0)) > 0');
    }

    /**
     * 距到期 ≤ $days 天（含已用尽）：(total_days - COALESCE(used_days, 0)) <= $days
     */
    public function scopeExpiringWithin($query, $days)
    {
        return $query->whereRaw('(total_days - COALESCE(used_days, 0)) <= ?', [$days]);
    }

    /**
     * 「有效或无限额」：total_days <= 0（不计额度）OR 额度未耗尽。
     * 替代巡检/后台判定「该租约是否仍应扣减」时散落的 orWhereRaw 组合。
     */
    public function scopeEffectiveOrNoQuota($query)
    {
        return $query->where(function ($q) {
            $q->where('total_days', '<=', 0)
              ->orWhereRaw('COALESCE(used_days, 0) < total_days');
        });
    }

    /**
     * 覆盖单个车位的租约：主车位 space_id 命中，或附加车位 space_ids(JSON) 命中。
     * 统一「按车位反查租约」口径（B-04）：巡检端、后台巡检列表、报表登记车牌、
     * 闲置审批车牌校验、到期命令过滤必须共用本作用域，
     * 禁止再手写 where('space_id',..) 单边查询漏掉附加车位（BUG-014）。
     */
    public function scopeCoveringSpace($query, string $spaceId)
    {
        return $query->where(function ($q) use ($spaceId) {
            $q->where('space_id', $spaceId)
              ->orWhereJsonContains('space_ids', $spaceId);
        });
    }

    /**
     * 覆盖给定任一车位的租约（批量版，供列表页一次取回后按 allSpaceIds() 建映射）。
     */
    public function scopeCoveringAnySpace($query, array $spaceIds)
    {
        return $query->where(function ($q) use ($spaceIds) {
            $q->whereIn('space_id', $spaceIds);
            foreach ($spaceIds as $sid) {
                $q->orWhereJsonContains('space_ids', $sid);
            }
        });
    }

    /**
     * 批量构建「车位 → 当前生效租约」映射（全系统统一口径，BUG-014/016）。
     * 主车位与 space_ids 附加车位均命中；同一车位命中多条时取 lease_start_date 最新
     * （与 LeaveRequestService::resolveActiveLease 口径一致）。
     * 调用方：后台巡检列表（预期车牌）、车位列表/详情/导出（当前租约展示）。
     * 注意：ParkingSpace::lease() hasOne 关系只能匹配主车位，附加车位场景一律用本方法。
     */
    public static function mapBySpace(array $spaceIds, array $with = []): \Illuminate\Support\Collection
    {
        if ($spaceIds === []) {
            return collect();
        }

        return self::query()
            ->where('status', 'active')
            ->coveringAnySpace($spaceIds)
            ->when($with !== [], fn ($q) => $q->with($with))
            ->get()
            ->reduce(function ($map, $lease) use ($spaceIds) {
                foreach (array_intersect($lease->allSpaceIds(), $spaceIds) as $sid) {
                    $existing = $map->get($sid);
                    if (! $existing || $lease->lease_start_date > $existing->lease_start_date) {
                        $map->put($sid, $lease);
                    }
                }

                return $map;
            }, collect());
    }

    /**
     * 业务口径（全系统唯一）：按「使用额度」计费
     * 签约 N 天额度，可跨不连续日期使用，额度用完才结束。
     * end_date 仅为合同参考截止日，不作为过期依据。
     */

    /**
     * 剩余可用天数 = total_days - used_days
     * 已过期/已终止的租约一律返回 0，避免"已过期却仍显示剩余 N 天"。
     */
    public function getRemainingDaysAttribute(): int
    {
        if (in_array($this->status, ['expired', 'terminated'], true)) {
            return 0;
        }

        $total = (int) ($this->total_days ?? 0);
        $used = (int) ($this->used_days ?? 0);

        return max(0, $total - $used);
    }

    /**
     * 额度是否已用尽（纯额度口径，不依赖状态字段）
     */
    public function isUsageExhausted(): bool
    {
        $total = (int) ($this->total_days ?? 0);

        return $total > 0 && (int) ($this->used_days ?? 0) >= $total;
    }

    /**
     * 是否已结束：状态为 expired（自然额度耗尽）或 terminated（人工退租），或额度已用尽
     * B-11: terminated 是人工退租，与自然到期区分，二者均视为已结束
     */
    public function isExpired(): bool
    {
        if (in_array($this->status, ['expired', 'terminated'], true)) {
            return true;
        }

        return $this->isUsageExhausted();
    }

    /**
     * 检查租约额度是否即将用完（默认 7 天内）
     */
    public function isExpiringSoon(int $days = 7): bool
    {
        if ($this->isExpired()) {
            return false;
        }

        return $this->getRemainingDaysAttribute() <= $days;
    }

    /**
     * 合同参考截止日（end_date 缺失时用 start + total_days 兜底）
     */
    public function getContractEndDateAttribute(): ?string
    {
        if ($this->end_date) {
            return $this->end_date->format('Y-m-d');
        }

        if ($this->lease_start_date && (int) ($this->total_days ?? 0) > 0) {
            return $this->lease_start_date->copy()
                ->addDays((int) $this->total_days)
                ->format('Y-m-d');
        }

        return null;
    }

    /**
     * B-04 口径统一：租约覆盖的全部车位（主车位 + space_ids 附加车位）
     * 在线扣减（InspectionController）、重算命令（RecalculateUsedDays）、
     * 报表计算器（RemainingDaysCalculator）三处必须共用本方法，禁止各自实现。
     */
    public function allSpaceIds(): array
    {
        $extra = $this->space_ids;
        if (! is_array($extra)) {
            $extra = $extra ? [$extra] : [];
        }

        return array_values(array_unique(array_filter(array_merge([$this->space_id], $extra))));
    }

    /**
     * 租约全部有效车牌（原文，未归一化）。
     * 车牌解析的唯一入口：plate_numbers 兼容字符串/数组/元素内逗号分隔三种
     * 存储形态；为空时回退租约登记车辆的车牌。
     */
    public function plateNumbers(): array
    {
        $plates = [];
        $push = function ($item) use (&$plates) {
            if (is_string($item) && str_contains($item, ',')) {
                foreach (array_map('trim', explode(',', $item)) as $p) {
                    $plates[] = $p;
                }
            } elseif (is_string($item) && $item !== '') {
                $plates[] = $item;
            }
        };

        $raw = $this->plate_numbers;
        if (is_string($raw)) {
            $push($raw);
        } elseif (is_array($raw)) {
            foreach ($raw as $item) {
                $push($item);
            }
        }

        // plate_numbers 为空时回退租约登记车辆的车牌
        if (empty($plates) && $this->vehicle_id) {
            $vehicle = Vehicle::find($this->vehicle_id);
            if ($vehicle && $vehicle->plate_number) {
                $plates[] = (string) $vehicle->plate_number;
            }
        }

        return array_values(array_unique(array_filter($plates)));
    }

    /**
     * B-04 口径统一：租约全部有效车牌（plateNumbers() 结果统一归一化）。
     * 归一化规则与 InspectionController::normalizePlateNumber 一致：
     * 去除空格/点号/横杠/全角中点等特殊字符并转大写。
     */
    public function normalizedPlateNumbers(): array
    {
        $normalize = fn (string $p): string => strtoupper(
            (string) preg_replace('/[\s\x{00B7}\x{30FB}\x{2022}\x{FF65}\-]/u', '', $p)
        );

        return array_values(array_unique(array_filter(array_map($normalize, $this->plateNumbers()))));
    }

    /**
     * 关联车位
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(ParkingSpace::class, 'space_id', 'space_id');
    }

    /**
     * 关联客户
     */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class, 'customer_id', 'customer_id');
    }

    /**
     * 关联车辆（按租约登记的 vehicle_id）
     * 历史实现为 hasOne(customer_id)，多车客户会取到任意一辆车，
     * 导致详情页/到期提醒展示错误车牌；必须按租约自身的 vehicle_id 关联
     */
    public function vehicle(): BelongsTo
    {
        return $this->belongsTo(Vehicle::class, 'vehicle_id', 'vehicle_id');
    }
}
