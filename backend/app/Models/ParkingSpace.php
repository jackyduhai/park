<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class ParkingSpace extends Model
{
    use HasFactory;

    protected $primaryKey = 'space_id';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'space_id',
        'area',
        'location_desc',
        'status',
    ];

    /**
     * 应隐藏的属性 - 保护敏感字段
     */
    protected $hidden = [
        // 如有敏感字段，请在此添加
    ];

    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * 关联当前有效租赁
     */
    public function lease(): HasOne
    {
        return $this->hasOne(SpaceLease::class, 'space_id', 'space_id')
                    ->where('status', 'active');
    }

    /**
     * 关联当前有效租赁（别名）
     */
    public function activeLease(): HasOne
    {
        return $this->lease();
    }

    /**
     * 解析覆盖本车位的当前有效租约（主车位 space_id 或 space_ids 附加车位均命中）。
     *
     * 替代 activeLease() hasOne 关系：该关系只能匹配主 space_id，
     * 会导致多车位租约（B-04）的附加车位在「巡检错配通知 / 区域列表 / 搜索结果」中漏判租约，
     * 表现为：附加车位错配通知被静默跳过、区域列表 leased 统计少算、巡检端看不到租户。
     * 统一口径见 SpaceLease::mapBySpace()（BUG-014/016/017 唯一入口）。
     */
    public function resolveActiveLease(): ?SpaceLease
    {
        return SpaceLease::mapBySpace([$this->space_id])->get($this->space_id);
    }

    /**
     * 关联所有租赁
     */
    public function leases(): HasMany
    {
        return $this->hasMany(SpaceLease::class, 'space_id', 'space_id');
    }

    /**
     * 关联巡检记录
     */
    public function inspections(): HasMany
    {
        return $this->hasMany(Inspection::class, 'space_id', 'space_id');
    }
}
