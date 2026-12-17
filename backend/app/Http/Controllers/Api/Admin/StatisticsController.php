<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Inspection;
use App\Models\ParkingSpace;
use App\Models\Report;
use App\Models\SpaceLease;
use App\Models\Customer;
use App\Models\Inspector;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class StatisticsController extends AdminBaseController
{
    /**
     * 仪表盘数据
     */
    public function dashboard(): JsonResponse
    {
        // 使用北京时间（Asia/Shanghai）
        $today = Carbon::now('Asia/Shanghai')->startOfDay();

        // 总车位数
        $totalSpaces = ParkingSpace::count();

        // 已租赁数：按车位表统计（历史口径按 active 租约数统计，
        // 多车位租约 space_ids 中的车位被漏计，导致可用车位虚高）
        $leasedSpaces = ParkingSpace::where('status', 'leased')->count();

        // 已到期/已退租租约数（历史 bug：前端恒展示 0）
        $expiredLeases = SpaceLease::where('status', 'expired')->count();

        // 总客户数
        $totalCustomers = Customer::count();

        // 总巡检员数
        $totalInspectors = Inspector::where('status', 'active')->count();

        // 今日巡检数 - 使用日期范围确保时区正确
        $todayEnd = $today->copy()->endOfDay();
        $todayInspections = Inspection::whereBetween('inspect_time', [$today, $todayEnd])->count();
        $todayMismatches = Inspection::whereBetween('inspect_time', [$today, $todayEnd])
            ->where('is_mismatch', true)
            ->count();

        // 待处理异常数
        $pendingReports = Report::where('status', 'pending')->count();

        // 即将到期租赁（7天内，基于额度口径；used_days 为 NULL 时按 0 处理）
        $expiringLeases = SpaceLease::where('status', 'active')
            ->hasRemaining()
            ->expiringWithin(7)
            ->count();

        // 本月新增租赁
        $monthStart = $today->copy()->startOfMonth();
        $newLeasesThisMonth = SpaceLease::whereDate('created_at', '>=', $monthStart)->count();

        return $this->success([
            'overview' => [
                'total_spaces' => $totalSpaces,
                'leased_spaces' => $leasedSpaces,
                'available_spaces' => $totalSpaces - $leasedSpaces,
                'total_customers' => $totalCustomers,
                'total_inspectors' => $totalInspectors,
            ],
            // 前端兼容字段（直接返回统计数据）
            'today_inspections' => $todayInspections,
            'mismatch_count' => $todayMismatches,
            'expiring_count' => $expiringLeases,
            'expired_count' => $expiredLeases,
            // 详细数据结构
            'today' => [
                'inspections' => $todayInspections,
                'mismatches' => $todayMismatches,
                'pending_reports' => $pendingReports,
            ],
            'leases' => [
                'expiring_soon' => $expiringLeases,
                'new_this_month' => $newLeasesThisMonth,
            ],
        ]);
    }

    /**
     * 获取巡检趋势（近7天）
     */
    public function inspectionTrend(): JsonResponse
    {
        $endDate = Carbon::now('Asia/Shanghai')->endOfDay();
        $startDate = Carbon::now('Asia/Shanghai')->subDays(6)->startOfDay();

        $dates = [];
        $inspections = [];
        $mismatches = [];

        // 使用日期范围查询，避免时区问题
        for ($i = 6; $i >= 0; $i--) {
            $date = Carbon::now('Asia/Shanghai')->subDays($i)->startOfDay();
            $dateEnd = $date->copy()->endOfDay();
            $dates[] = $date->format('m-d');

            $total = Inspection::whereBetween('inspect_time', [$date, $dateEnd])->count();
            $mismatch = Inspection::whereBetween('inspect_time', [$date, $dateEnd])
                ->where('is_mismatch', true)
                ->count();

            $inspections[] = $total;
            $mismatches[] = $mismatch;
        }

        return $this->success([
            'labels' => $dates,
            'datasets' => [
                [
                    'label' => '巡检次数',
                    'data' => $inspections,
                    'borderColor' => '#1890ff',
                    'backgroundColor' => 'rgba(24, 144, 255, 0.1)',
                ],
                [
                    'label' => '错配次数',
                    'data' => $mismatches,
                    'borderColor' => '#f5222d',
                    'backgroundColor' => 'rgba(245, 34, 45, 0.1)',
                ],
            ],
        ]);
    }

    /**
     * 获取巡检员活跃度排行
     */
    public function inspectorRanking(): JsonResponse
    {
        $today = Carbon::now('Asia/Shanghai')->endOfDay();
        $weekStart = Carbon::now('Asia/Shanghai')->subDays(6)->startOfDay();

        $ranking = Inspection::whereBetween('inspect_time', [$weekStart, $today])
            ->select('inspector_id', 'inspector_name')
            ->selectRaw('count(*) as total_count, sum(case when is_mismatch = 1 then 1 else 0 end) as mismatch_count')
            ->groupBy('inspector_id', 'inspector_name')
            ->orderByDesc('total_count')
            ->limit(10)
            ->get();

        $data = $ranking->map(function ($item) {
            return [
                'inspector_id' => $item->inspector_id,
                'inspector_name' => $item->inspector_name ?? '未知',
                'total_count' => $item->total_count,
                'mismatch_count' => $item->mismatch_count,
            ];
        });

        return $this->success($data);
    }

    /**
     * 获取即将到期的租赁
     */
    public function expiringLeases(): JsonResponse
    {
        $today = Carbon::now('Asia/Shanghai')->startOfDay();

        $leases = SpaceLease::with(['customer', 'space', 'vehicle'])
            ->where('status', 'active')
            ->hasRemaining()
            ->expiringWithin(7)
            ->orderByRaw('(total_days - COALESCE(used_days, 0)) ASC')
            ->limit(10)
            ->get();

        $data = $leases->map(function ($lease) {
            $remainingDays = $lease->remaining_days;
            $endDate = $lease->lease_start_date?->copy()->addDays($lease->total_days);

            return [
                'lease_id' => $lease->lease_id,
                'customer_name' => $lease->customer?->name,
                'customer_phone' => $lease->customer?->phone,
                'space_id' => $lease->space?->space_id,
                'plate_number' => $lease->vehicle?->plate_number,
                'end_date' => $endDate?->format('Y-m-d'),
                'remaining_days' => $remainingDays,
            ];
        });

        return $this->success($data);
    }

    /**
     * 获取各区域巡检热力数据
     */
    public function areaHeatmap(): JsonResponse
    {
        $weekStart = Carbon::now('Asia/Shanghai')->subDays(6)->startOfDay();
        $weekEnd = Carbon::now('Asia/Shanghai')->endOfDay();

        // 按区域统计巡检次数
        $areaStats = Inspection::with('space')
            ->whereBetween('inspect_time', [$weekStart, $weekEnd])
            ->get()
            ->groupBy(function ($item) {
                $area = $item->space?->area;
                if (!$area) {
                    return '未知区域';
                }
                // 如果区域是单字母（如 A, B, C），转换为 A区, B区, C区
                if (preg_match('/^[A-Z]$/i', $area)) {
                    return strtoupper($area) . '区';
                }
                return $area;
            })
            ->map(function ($items, $areaName) {
                return [
                    'area' => $areaName,
                    'count' => $items->count(),
                ];
            })
            ->values()
            ->sortByDesc('count')
            ->take(10);

        return $this->success($areaStats);
    }

    /**
     * 车位使用率统计
     */
    public function spaceUsage(): JsonResponse
    {
        $totalSpaces = ParkingSpace::count();
        // 按车位表统计，与 dashboard 口径一致（租约数口径会漏计 space_ids 附加车位）
        $leasedSpaces = ParkingSpace::where('status', 'leased')->count();
        $availableSpaces = $totalSpaces - $leasedSpaces;

        // 按区域统计
        $areaStats = ParkingSpace::selectRaw('area, count(*) as total')
            ->selectRaw("sum(case when status = 'leased' then 1 else 0 end) as leased")
            ->groupBy('area')
            ->get()
            ->map(function ($item) {
                $leased = (int) $item->leased;

                return [
                    'area' => $item->area,
                    'total' => (int) $item->total,
                    'leased' => $leased,
                    'available' => ((int) $item->total) - $leased,
                    'usage_rate' => $item->total > 0 ? round($leased / $item->total * 100, 2) : 0,
                ];
            });

        return $this->success([
            'total' => [
                'total_spaces' => $totalSpaces,
                'leased_spaces' => $leasedSpaces,
                'available_spaces' => $availableSpaces,
                'usage_rate' => $totalSpaces > 0 ? round($leasedSpaces / $totalSpaces * 100, 2) : 0,
            ],
            'by_area' => $areaStats,
        ]);
    }

    /**
     * 租赁趋势统计
     */
    public function leaseTrend(): JsonResponse
    {
        $endDate = Carbon::now('Asia/Shanghai')->startOfDay();
        $startDate = $endDate->copy()->subDays(29);

        // 预生成 30 天日期桶，无数据的日期补 0，保证前端图表始终有 30 个点
        $newBuckets = [];
        $expiredBuckets = [];
        $labels = [];

        for ($date = $startDate->copy(); $date <= $endDate; $date->addDay()) {
            $key = $date->format('Y-m-d');
            $newBuckets[$key] = 0;
            $expiredBuckets[$key] = 0;
            $labels[] = $date->format('m-d');
        }

        // 按数据库方言取日期部分，语义与 whereDate 一致（均为字段存储值的日期）
        // MySQL 用 DATE()，SQLite 用 strftime()
        $driver = DB::connection()->getDriverName();
        $pattern = $driver === 'sqlite' ? "strftime('%Y-%m-%d', %s)" : 'DATE(%s)';
        $createdExpr = str_replace('%s', 'created_at', $pattern);
        $updatedExpr = str_replace('%s', 'updated_at', $pattern);

        // 查询区间：29 天前 00:00:00 至今天 23:59:59
        $from = $startDate->toDateTimeString();
        $to = $endDate->copy()->endOfDay()->toDateTimeString();

        // 新增租赁：1 次聚合查询替代 30 次 count
        $newRows = SpaceLease::query()
            ->selectRaw($createdExpr . ' as day, COUNT(*) as total')
            ->whereBetween('created_at', [$from, $to])
            ->groupBy(DB::raw($createdExpr))
            ->pluck('total', 'day');

        // 到期租赁：1 次聚合查询替代 30 次 count
        $expiredRows = SpaceLease::query()
            ->selectRaw($updatedExpr . ' as day, COUNT(*) as total')
            ->where('status', 'expired')
            ->whereBetween('updated_at', [$from, $to])
            ->groupBy(DB::raw($updatedExpr))
            ->pluck('total', 'day');

        foreach ($newRows as $day => $total) {
            $day = (string) $day;
            if (isset($newBuckets[$day])) {
                $newBuckets[$day] = (int) $total;
            }
        }

        foreach ($expiredRows as $day => $total) {
            $day = (string) $day;
            if (isset($expiredBuckets[$day])) {
                $expiredBuckets[$day] = (int) $total;
            }
        }

        return $this->success([
            'labels' => $labels,
            'datasets' => [
                [
                    'label' => '新增租赁',
                    'data' => array_values($newBuckets),
                    'borderColor' => '#52c41a',
                    'backgroundColor' => 'rgba(82, 196, 26, 0.1)',
                ],
                [
                    'label' => '到期租赁',
                    'data' => array_values($expiredBuckets),
                    'borderColor' => '#faad14',
                    'backgroundColor' => 'rgba(250, 173, 20, 0.1)',
                ],
            ],
        ]);
    }
}
