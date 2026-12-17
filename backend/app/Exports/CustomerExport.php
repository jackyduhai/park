<?php

namespace App\Exports;

use App\Models\Customer;
use Maatwebsite\Excel\Concerns\FromQuery;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMapping;

/**
 * 客户数据导出
 *
 * 补齐后台「导出客户数据」功能（前端 ExportModule.exportCustomers 调用
 * GET /api/admin/customers/export，此前后端无对应路由与实现 → 404）。
 */
class CustomerExport implements FromQuery, WithHeadings, WithMapping, ShouldAutoSize
{
    private string $keyword;

    public function __construct(?string $keyword = null)
    {
        $this->keyword = $keyword ?? '';
    }

    public function query()
    {
        $query = Customer::query()->with(['vehicles', 'leases.space']);

        if ($this->keyword !== '') {
            $kw = $this->keyword;
            $query->where(function ($q) use ($kw) {
                $q->where('name', 'like', "%{$kw}%")
                  ->orWhere('phone', 'like', "%{$kw}%");
            });
        }

        return $query->orderBy('created_at', 'desc');
    }

    public function headings(): array
    {
        return ['客户ID', '姓名', '手机号', '车牌号', '租赁车位', '状态', '创建时间'];
    }

    public function map($customer): array
    {
        $plates = $customer->vehicles->pluck('plate_number')->filter()->implode(', ');

        // 合并租约车牌与车辆表车牌，去重（多车牌客户）
        $leasePlates = [];
        foreach ($customer->leases as $lease) {
            foreach ($lease->plateNumbers() as $p) {
                $leasePlates[] = $p;
            }
        }
        $allPlates = array_values(array_unique(array_filter(array_merge(
            $plates !== '' ? explode(', ', $plates) : [],
            $leasePlates
        ))));

        $spaces = $customer->leases
            ->flatMap(fn ($lease) => $lease->allSpaceIds())
            ->unique()
            ->implode(', ');

        return [
            $customer->customer_id,
            $customer->name ?? '',
            $customer->phone ?? '',
            implode(', ', $allPlates),
            $spaces,
            $customer->status ?? '',
            $customer->created_at?->format('Y-m-d H:i:s') ?? '',
        ];
    }

    public static function getFileName(): string
    {
        return '客户数据_' . now()->format('Ymd_His') . '.xlsx';
    }
}
