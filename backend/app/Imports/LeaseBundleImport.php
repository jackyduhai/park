<?php

namespace App\Imports;

use App\Services\LeaseService;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Maatwebsite\Excel\Concerns\SkipsOnError;
use Maatwebsite\Excel\Concerns\ToCollection;
use Maatwebsite\Excel\Concerns\WithHeadingRow;
use Maatwebsite\Excel\Concerns\WithValidation;

/**
 * 「客户 + 车牌 + 租约」一体化导入
 *
 * 背景：原先建一条完整租赁需要分三步导入（先导客户，再导车位，最后手工建租约），
 * 任一步出错都要回头排查，且三步之间靠人工对齐字段。本类把三步合并为一张表：
 * 一行 = 一个客户 + 若干车牌 + 若干车位 + 一段租期，落库即是一条可用租约。
 *
 * 表头（顺序无关，按中文名取值，错一个字该列会整列取空）：
 *   客户姓名 | 手机号 | 车牌号 | 车位号 | 开始日期 | 结束日期 | 金额(可选)
 *
 * 多值列用中文顿号、英文逗号或空格分隔，例如：
 *   车牌号：辽A12345、辽A54321
 *   车位号：A-001,A-002
 *
 * 租约创建统一走 App\Services\LeaseService::create，
 * 与管理员手工建租约是同一实现（并发锁、可用性校验、客户/车辆复用、车位状态翻转都不重复写一遍）。
 *
 * Laravel Excel 三个已知坑，本类已全部规避（详见项目记忆「Laravel Excel 导入三个已知坑」）：
 *   1. 不使用 SkipsErrors trait —— 它会声明 protected $errors，与本类的 $errors 冲突，
 *      PHP 类组合期直接 Fatal Error，类根本无法实例化。本类自行实现 onError()。
 *   2. 中文表头依赖 config('excel.imports.heading_row.formatter') = 'none'，
 *      否则 Str::slug() 会把中文剥成空串，多个表头塌缩成同一个 '' 键，整批失败。
 *   3. 不用类型敏感校验规则（string/max）—— CSV 数字单元格会被解析成 int，
 *      'string' 误判失败、'max' 对数字按数值大小比较。规则一律 nullable，
 *      真实校验在 collection() 内显式做（报错也更友好）。
 */
class LeaseBundleImport implements ToCollection, WithHeadingRow, WithValidation, SkipsOnError
{
    private int $successCount = 0;
    private int $failCount = 0;
    private array $errors = [];

    public function collection(Collection $rows): void
    {
        foreach ($rows as $index => $row) {
            // +2：第 1 行是表头，$index 从 0 起
            $rowNumber = $index + 2;

            try {
                $row = $this->normalizeRow($row);

                // 整行为空则跳过（表格末尾常见空行），不计入失败
                if ($this->isBlankRow($row)) {
                    continue;
                }

                $error = null;
                $payload = $this->buildPayload($row, $error);

                if ($payload === null) {
                    $this->failCount++;
                    $this->errors[] = "第{$rowNumber}行：{$error}";
                    continue;
                }

                // 与管理员手工建租约共用同一实现
                app(LeaseService::class)->create($payload);

                $this->successCount++;
            } catch (\InvalidArgumentException $e) {
                // 服务内的业务校验失败（手机号格式、日期区间等），属可预期错误
                $this->failCount++;
                $this->errors[] = "第{$rowNumber}行：{$e->getMessage()}";
            } catch (\RuntimeException $e) {
                // 车位占用冲突等业务拒绝
                $this->failCount++;
                $this->errors[] = "第{$rowNumber}行：{$e->getMessage()}";
            } catch (\Throwable $e) {
                $this->failCount++;
                $this->errors[] = "第{$rowNumber}行：导入失败（{$e->getMessage()}）";
            }
        }
    }

    /**
     * 从一行数据构造 LeaseService::create 的入参
     *
     * @param  string|null  $error  失败原因（出参）
     * @return array|null 成功返回入参，失败返回 null 并写回 $error
     */
    private function buildPayload(array $row, ?string &$error): ?array
    {
        foreach (['客户姓名', '手机号', '车牌号', '车位号', '开始日期', '结束日期'] as $field) {
            if (($row[$field] ?? '') === '') {
                $error = "{$field}不能为空";
                return null;
            }
        }

        $phone = $row['手机号'];
        if (! preg_match('/^1[3-9]\d{9}$/', $phone)) {
            $error = "手机号格式不正确（{$phone}）";
            return null;
        }

        $plateNumbers = $this->splitMulti($row['车牌号']);
        if (empty($plateNumbers)) {
            $error = '车牌号不能为空';
            return null;
        }

        $spaceIds = $this->splitMulti($row['车位号']);
        if (empty($spaceIds)) {
            $error = '车位号不能为空';
            return null;
        }

        // 车位必须已存在（租约靠 space_id 关联，车位本身请先用「车位导入模板」建好）
        $missing = array_values(array_diff(
            $spaceIds,
            \App\Models\ParkingSpace::whereIn('space_id', $spaceIds)->pluck('space_id')->all()
        ));
        if (! empty($missing)) {
            $error = '车位号不存在：'.implode('、', $missing).'（请先用「车位导入模板」建好车位）';
            return null;
        }

        $startDate = $this->parseDate($row['开始日期']);
        if ($startDate === null) {
            $error = "开始日期无法识别（{$row['开始日期']}），建议格式 2026-09-01";
            return null;
        }

        $endDate = $this->parseDate($row['结束日期']);
        if ($endDate === null) {
            $error = "结束日期无法识别（{$row['结束日期']}），建议格式 2026-12-31";
            return null;
        }

        if ($endDate->lt($startDate)) {
            $error = '结束日期不能早于开始日期';
            return null;
        }

        $amount = null;
        if (($row['金额'] ?? '') !== '') {
            if (! is_numeric($row['金额'])) {
                $error = "金额必须是数字（{$row['金额']}）";
                return null;
            }
            $amount = (float) $row['金额'];
            if ($amount < 0) {
                $error = '金额不能为负数';
                return null;
            }
        }

        // 同一行内车牌/车位去重，避免重复落库造成数据噪音
        return [
            'customer_name' => $row['客户姓名'],
            'phone' => $phone,
            'plate_numbers' => array_values(array_unique($plateNumbers)),
            'space_ids' => array_values(array_unique($spaceIds)),
            'lease_start_date' => $startDate->format('Y-m-d'),
            'lease_end_date' => $endDate->format('Y-m-d'),
            'total_amount' => $amount,
        ];
    }

    /**
     * 拆分多值单元格
     *
     * 支持中文顿号、中文/英文逗号、分号、斜杠与空白分隔，
     * 因为运营在 Excel 里填「辽A12345、辽A54321」和「辽A12345,辽A54321」都很常见。
     */
    private function splitMulti(?string $value): array
    {
        $value = trim((string) $value);
        if ($value === '') {
            return [];
        }

        $parts = preg_split('/[、,，;；\/\s]+/u', $value) ?: [];

        return array_values(array_filter(array_map('trim', $parts), fn ($v) => $v !== ''));
    }

    /**
     * 解析日期
     *
     * 两种来源都要兼容：
     *   1. Excel 日期单元格 —— 读出来是序列号（如 45291），走 excelToDateTimeObject 转换
     *      （若直接当字符串处理会被解析成毫不知名的日期）
     *   2. 文本日期 —— 常见写法 2026-09-01 / 2026/9/1 / 2026.9.1 统一归一化后交给 Carbon
     */
    private function parseDate(string $value): ?Carbon
    {
        $value = trim($value);
        if ($value === '') {
            return null;
        }

        // Excel 日期序列号：合理区间取 20000（1954年）～ 80000（2119年）
        if (is_numeric($value)) {
            $num = (float) $value;
            if ($num > 20000 && $num < 80000) {
                try {
                    return Carbon::instance(
                        \PhpOffice\PhpSpreadsheet\Shared\Date::excelToDateTimeObject($num)
                    )->startOfDay();
                } catch (\Throwable $e) {
                    return null;
                }
            }

            return null;
        }

        try {
            return Carbon::parse(str_replace(['.', '/'], '-', $value))->startOfDay();
        } catch (\Throwable $e) {
            return null;
        }
    }

    /**
     * 整行是否为空（表格末尾的空行，跳过且不计失败）
     */
    private function isBlankRow(array $row): bool
    {
        foreach ($row as $value) {
            if (is_string($value) && trim($value) !== '') {
                return false;
            }
            if (! is_string($value) && ! empty($value)) {
                return false;
            }
        }

        return true;
    }

    /**
     * 表头键名归一化
     *
     * 运维现实：后台下载的 CSV 模板带 UTF-8 BOM（用于 Excel 正确识别中文），
     * PhpSpreadsheet 会把 BOM 粘在第一个表头上，键名变成 "\uFEFF客户姓名"，
     * 导致该列恒为空、整批逐行失败。这里统一去掉 BOM 与首尾空白。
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
     * 刻意只做 nullable（类型无关）校验，原因见类注释与项目记忆：
     * 'string' 会被 CSV 的数字单元格误判，'max' 对数字是按数值大小比较。
     * 真实校验（非空、手机号格式、日期、金额）已在 buildPayload() 中显式完成。
     */
    public function rules(): array
    {
        return [
            '客户姓名' => 'nullable',
            '手机号' => 'nullable',
            '车牌号' => 'nullable',
            '车位号' => 'nullable',
            '开始日期' => 'nullable',
            '结束日期' => 'nullable',
            '金额' => 'nullable',
        ];
    }

    public function customValidationMessages(): array
    {
        return [];
    }

    public function getResult(): array
    {
        return [
            'success' => $this->successCount,
            'failed' => $this->failCount,
            'total' => $this->successCount + $this->failCount,
            'errors' => $this->errors,
        ];
    }

    public function getSuccessCount(): int
    {
        return $this->successCount;
    }

    public function getFailCount(): int
    {
        return $this->failCount;
    }

    public function getErrors(): array
    {
        return $this->errors;
    }

    public function onError(\Throwable $e): void
    {
        $this->errors[] = $e->getMessage();
    }
}
