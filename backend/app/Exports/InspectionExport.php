<?php

namespace App\Exports;

use App\Models\Inspection;
use Maatwebsite\Excel\Concerns\FromQuery;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMapping;
use Maatwebsite\Excel\Concerns\WithColumnFormatting;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use PhpOffice\PhpSpreadsheet\Shared\Date;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;

class InspectionExport implements FromQuery, WithHeadings, WithMapping, WithColumnFormatting, ShouldAutoSize
{
    private string $startDate = '';
    private string $endDate = '';
    private string $spaceId = '';
    private string $inspectorId = '';
    private ?bool $isMismatch = null;
    private string $keyword = '';

    public function __construct(
        ?string $startDate = null,
        ?string $endDate = null,
        ?string $spaceId = null,
        ?string $inspectorId = null,
        ?bool $isMismatch = null,
        ?string $keyword = null
    ) {
        // 修复：未传筛选参数时构造器收到 null，直接赋给 string 类型属性会抛 TypeError 导致导出 500
        $this->startDate = $startDate ?? '';
        $this->endDate = $endDate ?? '';
        $this->spaceId = $spaceId ?? '';
        $this->inspectorId = $inspectorId ?? '';
        $this->isMismatch = $isMismatch;
        $this->keyword = $keyword ?? '';
    }

    /**
     * 查询构造器
     */
    public function query()
    {
        $query = Inspection::query()
            ->with(['space', 'inspector']);

        // 日期范围筛选
        if ($this->startDate) {
            $query->whereDate('inspect_time', '>=', $this->startDate);
        }

        if ($this->endDate) {
            $query->whereDate('inspect_time', '<=', $this->endDate);
        }

        // 车位筛选
        if ($this->spaceId) {
            $query->where('space_id', $this->spaceId);
        }

        // 巡检员筛选
        if ($this->inspectorId) {
            $query->where('inspector_id', $this->inspectorId);
        }

        // 是否异常筛选
        if ($this->isMismatch !== null) {
            $query->where('is_mismatch', $this->isMismatch);
        }

        // 关键词搜索（车位编号或车牌号）
        if ($this->keyword) {
            $query->where(function ($q) {
                $q->where('space_id', 'like', '%' . $this->keyword . '%')
                  ->orWhere('plate_number', 'like', '%' . $this->keyword . '%');
            });
        }

        return $query->orderBy('inspect_time', 'desc');
    }

    /**
     * 表头
     */
    public function headings(): array
    {
        return [
            '巡检记录ID',
            '车位编号',
            '区域',
            '车牌号',
            '巡检员ID',
            '巡检员姓名',
            '巡检时间',
            '是否异常',
            '异常原因',
            '是否临时车辆',
            '照片状态',
            '同步状态',
        ];
    }

    /**
     * 数据映射
     */
    public function map($inspection): array
    {
        // 处理区域名称，确保以"区"结尾
        $areaName = $inspection->space?->area ?? '';
        if ($areaName && !str_ends_with($areaName, '区')) {
            $areaName .= '区';
        }

        // 处理巡检时间格式（Y-m-d H:i:s）
        $inspectTime = '';
        if ($inspection->inspect_time) {
            $inspectTime = $inspection->inspect_time->format('Y-m-d H:i:s');
        }

        return [
            $inspection->inspection_id,
            $inspection->space_id,
            $areaName,
            $inspection->plate_number ?? '',
            $inspection->inspector_id ?? '',
            $inspection->inspector_name ?? '',
            $inspectTime,
            $inspection->is_mismatch ? '是' : '否',
            $inspection->mismatch_reason ?? '',
            $inspection->is_temporary ? '是' : '否',
            $this->getPhotoStatusText($inspection->photo_status),
            $this->getSyncStatusText($inspection->sync_status),
        ];
    }

    /**
     * 列格式
     */
    public function columnFormats(): array
    {
        return [
            // 巡检时间为文本格式，确保显示完整
            'G' => NumberFormat::FORMAT_TEXT,
        ];
    }

    /**
     * 获取照片状态文本
     */
    private function getPhotoStatusText(?string $status): string
    {
        return match ($status) {
            'pending' => '待处理',
            'uploaded' => '已上传',
            'archived' => '已归档',
            'failed' => '失败',
            default => '-',
        };
    }

    /**
     * 获取同步状态文本
     */
    private function getSyncStatusText(?string $status): string
    {
        return match ($status) {
            'pending' => '待同步',
            'synced' => '已同步',
            'failed' => '失败',
            default => '-',
        };
    }

    /**
     * 获取导出文件名
     */
    public static function getFileName(): string
    {
        return '巡检记录_' . now()->format('Ymd_His') . '.xlsx';
    }
}
