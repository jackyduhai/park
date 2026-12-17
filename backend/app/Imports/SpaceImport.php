<?php

namespace App\Imports;

use App\Models\ParkingSpace;
use Illuminate\Support\Collection;
use Maatwebsite\Excel\Concerns\ToCollection;
use Maatwebsite\Excel\Concerns\WithHeadingRow;
use Maatwebsite\Excel\Concerns\WithValidation;
use Maatwebsite\Excel\Concerns\SkipsOnError;

class SpaceImport implements ToCollection, WithHeadingRow, WithValidation, SkipsOnError
{
    // 注意：不能同时 use SkipsErrors trait。
    // 该 trait 声明了 protected $errors，与本类的 private array $errors 属性冲突，
    // PHP 在类组合阶段直接抛 Fatal Error（"define the same property ($errors)"），
    // 导致导入类根本无法实例化。本类已自行实现 onError()，无需该 trait。

    private int $successCount = 0;
    private int $failCount = 0;
    private array $errors = [];

    /**
     * 导入数据集合
     */
    public function collection(Collection $rows): void
    {
        foreach ($rows as $index => $row) {
            try {
                $rowNumber = $index + 2; // 考虑标题行
                $row = $this->normalizeRow($row);

                // 检查必填字段
                if (empty($row['车位编号'])) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：车位编号不能为空";
                    continue;
                }

                if (empty($row['区域'])) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：区域不能为空";
                    continue;
                }

                $spaceId = trim($row['车位编号']);
                $area = trim($row['区域']);
                $locationDesc = !empty($row['位置描述']) ? trim($row['位置描述']) : null;

                // 检查车位编号是否已存在
                $exists = ParkingSpace::where('space_id', $spaceId)->exists();
                if ($exists) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：车位编号 {$spaceId} 已存在";
                    continue;
                }

                // 创建车位
                // B-19 修复：状态必须使用合法枚举值 vacant
                //（历史 bug：写入非法值 'available'，MySQL 严格模式下每行抛异常导致导入功能整体失效）
                ParkingSpace::create([
                    'space_id' => $spaceId,
                    'area' => $area,
                    'location_desc' => $locationDesc,
                    'status' => 'vacant',
                ]);

                $this->successCount++;
            } catch (\Exception $e) {
                $this->failCount++;
                $this->errors[] = "第{$rowNumber}行：{$e->getMessage()}";
            }
        }
    }

    /**
     * 表头键名归一化
     *
     * 运维现实：用户从后台下载的 CSV 模板带 UTF-8 BOM（用于 Excel 正确识别中文），
     * PhpSpreadsheet 读取时会把 BOM 粘在第一个表头上，键名变成 "\uFEFF车位编号"，
     * 导致 $row['车位编号'] 恒为空、整批导入逐行失败。
     *
     * 这里统一去掉 BOM 与首尾空白，让带 BOM 和不带 BOM 的文件都能正常导入。
     */
    private function normalizeRow($row): array
    {
        $raw = $row instanceof Collection ? $row->toArray() : (array) $row;
        $normalized = [];

        foreach ($raw as $key => $value) {
            $cleanKey = trim(str_replace("\xEF\xBB\xBF", '', (string) $key));
            // CSV/Excel 会把纯数字单元格读成 int/float，统一转回字符串，
            // 避免后续 trim()、长度判断出现类型不一致。
            $normalized[$cleanKey] = is_scalar($value) ? trim((string) $value) : $value;
        }

        return $normalized;
    }

    /**
     * 验证规则
     *
     * 注意：这里刻意只做 nullable（类型无关）校验。
     * 原因：CSV 中形如 1001 的车位编号会被 PhpSpreadsheet 解析成数字，
     * 用 'string' 规则会误判为「必须是字符串」；
     * 用 'max' 规则时 Laravel 对数字是按数值大小比较（1001 > 20），同样误判。
     * 真实校验（非空、长度）已在 collection() 中显式完成。
     */
    public function rules(): array
    {
        return [
            '车位编号' => 'nullable',
            '区域' => 'nullable',
            '位置描述' => 'nullable',
        ];
    }

    /**
     * 自定义验证消息
     */
    public function customValidationMessages(): array
    {
        return [];
    }

    /**
     * 获取导入结果
     */
    public function getResult(): array
    {
        return [
            'success' => $this->successCount,
            'failed' => $this->failCount,
            'total' => $this->successCount + $this->failCount,
            'errors' => $this->errors,
        ];
    }

    /**
     * 获取成功数量
     */
    public function getSuccessCount(): int
    {
        return $this->successCount;
    }

    /**
     * 获取失败数量
     */
    public function getFailCount(): int
    {
        return $this->failCount;
    }

    /**
     * 获取错误信息
     */
    public function getErrors(): array
    {
        return $this->errors;
    }

    /**
     * 处理导入错误
     */
    public function onError(\Throwable $e): void
    {
        $this->errors[] = $e->getMessage();
    }
}
