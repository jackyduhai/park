<?php

namespace App\Imports;

use App\Models\Customer;
use Illuminate\Support\Collection;
use Maatwebsite\Excel\Concerns\ToCollection;
use Maatwebsite\Excel\Concerns\WithHeadingRow;
use Maatwebsite\Excel\Concerns\WithValidation;
use Maatwebsite\Excel\Concerns\SkipsOnError;

class CustomerImport implements ToCollection, WithHeadingRow, WithValidation, SkipsOnError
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
                if (empty($row['客户编号'])) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：客户编号不能为空";
                    continue;
                }

                if (empty($row['姓名'])) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：姓名不能为空";
                    continue;
                }

                if (empty($row['手机号'])) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：手机号不能为空";
                    continue;
                }

                $customerId = trim($row['客户编号']);
                $name = trim($row['姓名']);
                $phone = trim($row['手机号']);

                // 长度校验（原 rules() 里的 max 规则对数字是按数值比较，CSV 数字型字段会误判，
                // 因此改为在此显式按字符长度校验，保证报错信息友好且准确）
                if (mb_strlen($customerId) > 50) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：客户编号不能超过50个字符";
                    continue;
                }
                if (mb_strlen($name) > 50) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：姓名不能超过50个字符";
                    continue;
                }

                // 验证手机号格式
                if (!preg_match('/^1[3-9]\d{9}$/', $phone)) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：手机号格式不正确";
                    continue;
                }

                // 检查客户编号是否已存在
                $existsById = Customer::where('customer_id', $customerId)->exists();
                if ($existsById) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：客户编号 {$customerId} 已存在";
                    continue;
                }

                // 检查手机号是否已存在
                $existsByPhone = Customer::where('phone', $phone)->exists();
                if ($existsByPhone) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：手机号 {$phone} 已被注册";
                    continue;
                }

                // 创建客户
                Customer::create([
                    'customer_id' => $customerId,
                    'name' => $name,
                    'phone' => $phone,
                    'openid' => null,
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
     * PhpSpreadsheet 读取时会把 BOM 粘在第一个表头上，键名变成 "\uFEFF客户编号"，
     * 导致 $row['客户编号'] 恒为空、整批导入逐行失败。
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
            // 避免后续 trim()、正则、长度判断出现类型不一致。
            $normalized[$cleanKey] = is_scalar($value) ? trim((string) $value) : $value;
        }

        return $normalized;
    }

    /**
     * 验证规则
     *
     * 注意：这里刻意只做 nullable（类型无关）校验。
     * 原因：CSV 中形如 13700009001 的手机会被 PhpSpreadsheet 解析成数字，
     * 用 'string' 规则会误判为「必须是字符串」而整批失败；
     * 用 'max' 规则时 Laravel 对数字是按数值大小比较（13700009001 > 50），同样误判。
     * 真实校验（非空、手机号格式、长度）已在 collection() 中显式完成。
     */
    public function rules(): array
    {
        return [
            '客户编号' => 'nullable',
            '姓名' => 'nullable',
            '手机号' => 'nullable',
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
