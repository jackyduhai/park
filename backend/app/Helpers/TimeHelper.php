<?php

namespace App\Helpers;

use Carbon\Carbon;

/**
 * 时间处理帮助类
 * 统一使用北京时间 (Asia/Shanghai, UTC+8)
 */
class TimeHelper
{
    /**
     * 获取当前北京时间
     */
    public static function now(): Carbon
    {
        return Carbon::now('Asia/Shanghai');
    }

    /**
     * 获取今日开始时间（北京时间）
     */
    public static function todayStart(): Carbon
    {
        return Carbon::now('Asia/Shanghai')->startOfDay();
    }

    /**
     * 获取今日结束时间（北京时间）
     */
    public static function todayEnd(): Carbon
    {
        return Carbon::now('Asia/Shanghai')->endOfDay();
    }

    /**
     * 将任意时间转换为北京时间
     */
    public static function toBeijing($time): Carbon
    {
        return Carbon::parse($time, 'Asia/Shanghai');
    }

    /**
     * 格式化时间为北京时间字符串
     */
    public static function format($time, string $format = 'Y-m-d H:i:s'): string
    {
        return self::toBeijing($time)->format($format);
    }

    /**
     * 获取本周开始时间（北京时间，周一）
     */
    public static function weekStart(): Carbon
    {
        return Carbon::now('Asia/Shanghai')->startOfWeek();
    }

    /**
     * 获取本月开始时间（北京时间）
     */
    public static function monthStart(): Carbon
    {
        return Carbon::now('Asia/Shanghai')->startOfMonth();
    }

    /**
     * 获取本月结束时间（北京时间）
     */
    public static function monthEnd(): Carbon
    {
        return Carbon::now('Asia/Shanghai')->endOfMonth();
    }
}
