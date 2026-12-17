<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Redis;

/**
 * 缓存服务（备注：当前**有意未接入热路径**，见文件末尾「启用门槛」）。
 *
 * 2026-09-14 性能专项修正两处语义缺陷：
 *  1. getSpaceStatistics 原先硬编码 occupied/available/maintenance，与本项目车位状态域不符（恒返回 0）
 *     → 改为按实际 status 分组统计，不再假设枚举取值；
 *  2. getInspectionStatistics 原先用 whereDate/whereMonth 包裹 created_at（既非巡检时间口径，
 *     又会让索引失效）→ 改为 inspect_time 的范围比较，与统计接口口径一致。
 */
class CacheService
{
    /**
     * 缓存时间常量（单位：秒）
     */
    const TTL_SHORT = 300;      // 5分钟
    const TTL_MEDIUM = 3600;    // 1小时
    const TTL_LONG = 86400;     // 1天
    const TTL_WEEK = 604800;    // 1周

    /**
     * 缓存键前缀
     */
    const PREFIX = 'park:';

    /**
     * 获取缓存键
     */
    public static function key(string $name, ...$params): string
    {
        return self::PREFIX . $name . ($params ? ':' . implode(':', $params) : '');
    }

    /**
     *  remember 封装 - 自动处理缓存获取和设置
     */
    public static function remember(string $key, int $ttl, callable $callback)
    {
        return Cache::remember(self::PREFIX . $key, $ttl, $callback);
    }

    /**
     * 获取车位统计缓存
     */
    public static function getSpaceStatistics(): array
    {
        return self::remember('space:statistics', self::TTL_MEDIUM, function () {
            // 按实际 status 取值分组，避免把状态枚举硬编码在缓存层
            // （原实现写死 occupied/available/maintenance，与本项目状态域不一致，恒为 0）
            $byStatus = \App\Models\ParkingSpace::query()
                ->selectRaw('status, count(*) as c')
                ->groupBy('status')
                ->pluck('c', 'status')
                ->toArray();

            return [
                'total' => array_sum($byStatus),
                'by_status' => $byStatus,
            ];
        });
    }

    /**
     * 清除车位统计缓存
     */
    public static function clearSpaceStatistics(): void
    {
        Cache::forget(self::PREFIX . 'space:statistics');
    }

    /**
     * 获取租赁统计缓存
     */
    public static function getLeaseStatistics(): array
    {
        return self::remember('lease:statistics', self::TTL_MEDIUM, function () {
            return [
                'total' => \App\Models\SpaceLease::count(),
                'active' => \App\Models\SpaceLease::where('status', 'active')->count(),
                'expired' => \App\Models\SpaceLease::where('status', 'expired')->count(),
                'expiring_soon' => \App\Models\SpaceLease::where('status', 'active')
                    ->where('total_days', '>', 0)
                    ->notExhausted()
                    ->expiringWithin(7)
                    ->count(),
            ];
        });
    }

    /**
     * 清除租赁统计缓存
     */
    public static function clearLeaseStatistics(): void
    {
        Cache::forget(self::PREFIX . 'lease:statistics');
    }

    /**
     * 获取巡检统计缓存
     */
    public static function getInspectionStatistics(): array
    {
        return self::remember('inspection:statistics', self::TTL_SHORT, function () {
            $today = \Carbon\Carbon::today('Asia/Shanghai');

            // 性能专项（2026-09-14）：
            //  ① 口径改为 inspect_time（巡检时间），与统计接口一致（原用 created_at 属口径漂移）；
            //  ② 用 whereBetween 范围比较替代 whereDate/whereMonth，避免包裹列导致索引失效。
            return [
                'today' => \App\Models\Inspection::whereBetween('inspect_time', [
                    $today->toDateString() . ' 00:00:00',
                    $today->toDateString() . ' 23:59:59',
                ])->count(),
                'week' => \App\Models\Inspection::whereBetween('inspect_time', [
                    $today->copy()->startOfWeek()->toDateTimeString(),
                    $today->copy()->endOfWeek()->toDateTimeString(),
                ])->count(),
                'month' => \App\Models\Inspection::whereBetween('inspect_time', [
                    $today->copy()->startOfMonth()->toDateTimeString(),
                    $today->copy()->endOfMonth()->toDateTimeString(),
                ])->count(),
            ];
        });
    }

    /**
     * 清除巡检统计缓存
     */
    public static function clearInspectionStatistics(): void
    {
        Cache::forget(self::PREFIX . 'inspection:statistics');
    }

    /**
     * 获取区域列表缓存
     */
    public static function getAreaList(): array
    {
        return self::remember('area:list', self::TTL_LONG, function () {
            return \App\Models\ParkingSpace::select('area')
                ->distinct()
                ->pluck('area')
                ->toArray();
        });
    }

    /**
     * 清除区域列表缓存
     */
    public static function clearAreaList(): void
    {
        Cache::forget(self::PREFIX . 'area:list');
    }

    /**
     * 获取用户会话缓存
     */
    public static function getUserSession(int $userId): ?array
    {
        return Cache::get(self::PREFIX . 'user:session:' . $userId);
    }

    /**
     * 设置用户会话缓存
     */
    public static function setUserSession(int $userId, array $data, int $ttl = self::TTL_LONG): void
    {
        Cache::put(self::PREFIX . 'user:session:' . $userId, $data, $ttl);
    }

    /**
     * 清除用户会话缓存
     */
    public static function clearUserSession(int $userId): void
    {
        Cache::forget(self::PREFIX . 'user:session:' . $userId);
    }

    /**
     * 获取仪表盘数据缓存
     */
    public static function getDashboardData(): array
    {
        return self::remember('dashboard:data', self::TTL_SHORT, function () {
            return [
                'spaces' => self::getSpaceStatistics(),
                'leases' => self::getLeaseStatistics(),
                'inspections' => self::getInspectionStatistics(),
                'timestamp' => now()->toDateTimeString(),
            ];
        });
    }

    /**
     * 清除仪表盘数据缓存
     */
    public static function clearDashboardData(): void
    {
        Cache::forget(self::PREFIX . 'dashboard:data');
    }

    /**
     * 批量清除缓存
     */
    public static function clearByPattern(string $pattern): void
    {
        if (config('cache.default') === 'redis') {
            $redis = Redis::connection('cache');
            $keys = $redis->keys(self::PREFIX . $pattern . '*');
            if (!empty($keys)) {
                $redis->del(...$keys);
            }
        } else {
            Cache::flush();
        }
    }

    /**
     * 清除所有应用缓存
     */
    public static function clearAll(): void
    {
        self::clearSpaceStatistics();
        self::clearLeaseStatistics();
        self::clearInspectionStatistics();
        self::clearAreaList();
        self::clearDashboardData();
    }

    /**
     * 获取缓存状态
     */
    public static function getStatus(): array
    {
        $driver = config('cache.default');
        $connected = false;

        if ($driver === 'redis') {
            try {
                Redis::ping();
                $connected = true;
            } catch (\Exception $e) {
                $connected = false;
            }
        }

        return [
            'driver' => $driver,
            'connected' => $connected,
            'prefix' => self::PREFIX,
        ];
    }
}

/*
 * 启用门槛（2026-09-14 性能专项结论）
 * ------------------------------------------------------------------
 * 本服务当前全仓零引用，是**有意的**：实测相关接口的成本已经很低，缓存收益不足以覆盖一致性风险。
 *   /api/areas（6 区）        ：6 条 SQL、约 1KB
 *   /api/user/leases（无分页）：4 条 SQL、1841 字节
 *   可用车位（limit 300）     ：4 条 SQL、785 字节
 * 而 area:list 之类键缓存的是「会随巡检变化的统计」，一旦接入却无失效点，会直接把旧数字显示给用户，
 * 这与「缓存不能破坏业务数据一致性」的红线冲突。
 *
 * 因此新增使用前必须先落实两件事，缺一不可：
 *   1. 失效点：在对应写路径（Inspection / ParkingSpace / SpaceLease 的 saved/deleted）调用相应的 clear*()，
 *      或设定足够短且业务可接受的 TTL（并明确告知使用方可能存在的最长陈旧时间）；
 *   2. 口径：确认被缓存的不是「按当前用户/今日动态变化」的数据。
 *
 * 已完成：本文件内两处会被误用的语义缺陷（车位状态硬编码、巡检统计用 created_at + whereDate/whereMonth）
 * 已修正。当前推荐做法是**不接缓存**，先把查询与索引治理好（已做），收益更确定。
 */
