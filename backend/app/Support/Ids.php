<?php

namespace App\Support;

use Illuminate\Support\Str;

/**
 * 统一的业务 ID 生成器。
 *
 * 背景：各主键列为 string(32)，此前用"前缀 + 完整 UUID(36位)"生成 37~39 字符，
 * SQLite 不校验长度（测试环境全绿），生产 MySQL 严格模式直接报
 * "Data too long for column" 1406 错误（500）。
 * 本生成器保证：前缀 + 无横线 UUID 截断 = 恰好 ≤32 字符。
 */
class Ids
{
    /**
     * 主键列统一宽度
     */
    public const MAX_LENGTH = 32;

    /**
     * 生成带前缀的短 ID，总长度恒定 ≤32
     *
     * @param  string  $prefix  业务前缀，如 C / V / L / I / R / INS / TR / LR
     * @return string
     */
    public static function make(string $prefix): string
    {
        $uuidHex = str_replace('-', '', Str::uuid()->toString()); // 32位十六进制

        return $prefix . substr($uuidHex, 0, max(0, self::MAX_LENGTH - strlen($prefix)));
    }
}
