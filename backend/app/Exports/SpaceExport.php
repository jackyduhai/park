<?php

namespace App\Exports;

use App\Models\ParkingSpace;
use Maatwebsite\Excel\Concerns\FromQuery;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMapping;

/**
 * 车位数据导出
 *
 * 补齐后台「导出车位数据」功能（前端 ExportModule.exportSpaces 调用
 * GET /api/admin/spaces/export，此前后端无对应路由与实现 → 404）。
 */
class SpaceExport implements FromQuery, WithHeadings, WithMapping, ShouldAutoSize
{
    private string $area;
    private string $keyword;

    /**
     * BUG-016：lease hasOne 只匹配主车位，附加车位的租约信息用统一映射兜底。
     * 构造时按同样筛选预建「车位 → 生效租约」映射，导出行内直接查表，避免逐行点查。
     */
    private \Illuminate\Support\Collection $leaseBySpace;

    public function __construct(?string $area = null, ?string $keyword = null)
    {
        $this->area = $area ?? '';
        $this->keyword = $keyword ?? '';

        $ids = ParkingSpace::query()
            ->when($this->area !== '', fn ($q) => $q->where('area', $this->area))
            ->when($this->keyword !== '', fn ($q) => $q->where(function ($w) {
                $kw = $this->keyword;
                $w->where('space_id', 'like', "%{$kw}%")
                  ->orWhere('location_desc', 'like', "%{$kw}%");
            }))
            ->pluck('space_id')
            ->all();
        $this->leaseBySpace = \App\Models\SpaceLease::mapBySpace($ids, ['customer', 'vehicle']);
    }

    public function query()
    {
        $query = ParkingSpace::query();

        if ($this->area !== '') {
            $query->where('area', $this->area);
        }

        if ($this->keyword !== '') {
            $kw = $this->keyword;
            $query->where(function ($q) use ($kw) {
                $q->where('space_id', 'like', "%{$kw}%")
                  ->orWhere('location_desc', 'like', "%{$kw}%");
            });
        }

        return $query->orderBy('area')->orderBy('space_id');
    }

    public function headings(): array
    {
        return ['车位编号', '区域', '位置描述', '状态', '租户', '联系电话', '绑定车牌', '合同截止日'];
    }

    public function map($space): array
    {
        // BUG-016：统一映射（主车位 + space_ids 附加车位），取代 hasOne lease 关系
        $lease = $this->leaseBySpace->get($space->space_id);
        $customer = $lease?->customer;

        $plate = $lease?->vehicle?->plate_number
            ?? ($lease ? implode(', ', $lease->plateNumbers()) : '');

        $endDate = '';
        if ($lease && $lease->lease_start_date && (int) ($lease->total_days ?? 0) > 0) {
            $endDate = $lease->lease_start_date->copy()
                ->addDays((int) $lease->total_days)
                ->format('Y-m-d');
        }

        return [
            $space->space_id,
            $space->area ?? '',
            $space->location_desc ?? '',
            $lease ? '已租赁' : '空闲',
            $customer?->name ?? '',
            $customer?->phone ?? '',
            $plate,
            $endDate,
        ];
    }

    public static function getFileName(): string
    {
        return '车位列表_' . now()->format('Ymd_His') . '.xlsx';
    }
}
