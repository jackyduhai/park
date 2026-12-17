<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Inspection;
use App\Models\Inspector;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Services\LeaseService;
use App\Support\TokenResolver;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * 性能基线测量（2026-09-14，小程序性能专项）
 *
 * 目的：为「小程序性能专项」提供**可复现的量化基线**，优化前后各跑一次做同一把尺子的对比。
 *
 * 测量项：
 *  - 每个端点：SQL 查询次数、响应体字节数、墙钟耗时
 *  - /api/areas 随区域数增长的查询数曲线（用于证明 N+1）
 *  - LeaseService::getExpiredLeases() 的查询数与返回条数（全表加载证据）
 *
 * 注意：
 *  - 本机跑 SQLite :memory:，**耗时仅供横向参考，不代表生产 MySQL**；
 *    查询次数（queries）与响应体积（bytes）是与数据库无关的硬指标。
 *  - 本测试**不因性能数值失败**，只产出数据文件；数值断言留给「优化后不得劣化」的对比轮。
 *
 * 产出：QA/perf_baseline.json、QA/perf_baseline.md
 */
class PerfBaselineTest extends TestCase
{
    use RefreshDatabase;

    private const AREAS = ['A区', 'B区', 'C区', 'D区', 'E区', 'F区'];

    private const SPACES_PER_AREA = 20;

    private Inspector $inspector;

    private string $inspectorToken;

    private string $customerToken;

    /** @var array<int, array<string, mixed>> */
    private array $rows = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->inspector = Inspector::create([
            'inspector_id' => 'INS001',
            'name' => '基线巡检员',
            'phone' => '13900000001',
            'password_hash' => bcrypt('secret123'),
            'status' => 'active',
            'assignment_mode' => 'whole_areas',
            'assigned_areas' => self::AREAS,
            'assigned_spaces' => [],
        ]);
        $this->inspectorToken = TokenResolver::issue($this->inspector, 'inspector-token', ['inspector']);

        $customer = Customer::create([
            'customer_id' => 'C001',
            'name' => '基线车主',
            'phone' => '13800000001',
            'password' => 'cust123456',
            'status' => 'active',
        ]);
        $this->customerToken = TokenResolver::issue($customer, 'customer-token', ['customer']);
    }

    // ==================== 数据构造 ====================

    private function seedAreas(array $areas): void
    {
        foreach ($areas as $area) {
            for ($s = 1; $s <= self::SPACES_PER_AREA; $s++) {
                ParkingSpace::create([
                    'space_id' => sprintf('%s-%03d', $area, $s),
                    'area' => $area,
                    'status' => 'leased',
                ]);
            }

            // 每区一条多车位租约（主车位 + 1 个附加车位），车主导为 C001
            SpaceLease::create([
                'lease_id' => 'L-' . $area,
                'space_id' => sprintf('%s-001', $area),
                'space_ids' => [sprintf('%s-001', $area), sprintf('%s-002', $area)],
                'customer_id' => 'C001',
                'plate_numbers' => ['辽A' . (10000 + count($this->rows))],
                'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
                'total_days' => 365,
                'used_days' => 0,
                'status' => 'active',
            ]);
        }
    }

    private function seedTodayInspections(int $count): void
    {
        for ($i = 1; $i <= $count; $i++) {
            $spaceId = sprintf('A区-%03d', (($i - 1) % self::SPACES_PER_AREA) + 1);

            Inspection::create([
                'inspection_id' => 'I' . str_pad((string) $i, 6, '0', STR_PAD_LEFT),
                'space_id' => $spaceId,
                'plate_number' => '辽A' . (20000 + $i),
                'customer_id' => 'C001',
                'inspector_id' => 'INS001',
                'inspector_name' => '基线巡检员',
                'inspect_time' => now('Asia/Shanghai')->format('Y-m-d H:i:s'),
                'is_mismatch' => false,
                'is_temporary' => false,
            ]);
        }
    }

    // ==================== 测量工具 ====================

    private function measure(string $label, string $url, ?string $token): void
    {
        DB::flushQueryLog();
        DB::enableQueryLog();

        $t0 = microtime(true);
        $request = $token
            ? $this->withHeader('Authorization', 'Bearer ' . $token)
            : $this;
        $res = $request->json('GET', $url);
        $ms = (microtime(true) - $t0) * 1000;

        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $this->rows[] = [
            'label' => $label,
            'status' => $res->getStatusCode(),
            'queries' => count($queries),
            'bytes' => strlen($res->getContent()),
            'ms' => round($ms, 1),
        ];
    }

    /**
     * 组合测量：把多次请求（模拟前端串行调用）合并统计查询总数与总耗时。
     * bytes 记为 0（组合口径无意义），只看 queries / ms。
     */
    private function measureComposite(string $label, callable $fn): void
    {
        DB::flushQueryLog();
        DB::enableQueryLog();

        $t0 = microtime(true);
        $fn();
        $ms = (microtime(true) - $t0) * 1000;

        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $this->rows[] = [
            'label' => $label,
            'status' => 200,
            'queries' => count($queries),
            'bytes' => 0,
            'ms' => round($ms, 1),
        ];
    }

    // ==================== 用例 ====================

    public function test_perf_baseline(): void
    {
        // 区域数与查询数的增长曲线（N+1 证据）
        $this->seedAreas(['A区', 'B区', 'C区']);
        $this->measure('GET /api/areas（3 区）', '/api/areas', $this->inspectorToken);

        $this->seedAreas(['D区', 'E区', 'F区']);
        $this->measure('GET /api/areas（6 区）', '/api/areas', $this->inspectorToken);

        $this->seedTodayInspections(60);

        // 巡检员端
        $this->measure('GET /api/areas/A区/spaces', '/api/areas/' . rawurlencode('A区') . '/spaces', $this->inspectorToken);
        $this->measure('GET /api/spaces/search?keyword=基线', '/api/spaces/search?keyword=' . rawurlencode('基线'), $this->inspectorToken);
        $this->measure('GET /api/inspections', '/api/inspections', $this->inspectorToken);
        $this->measure('GET /api/inspections/statistics', '/api/inspections/statistics', $this->inspectorToken);

        // 车主端
        $this->measure('GET /api/leases/my', '/api/leases/my', $this->customerToken);
        $this->measure(
            'GET /api/user/inspections?space_id=A区-001',
            '/api/user/inspections?space_id=' . rawurlencode('A区-001'),
            $this->customerToken
        );
        $this->measure(
            'GET /api/user/inspections/grouped?space_id=A区-001',
            '/api/user/inspections/grouped?space_id=' . rawurlencode('A区-001') . '&days=30',
            $this->customerToken
        );
        $this->measure('GET /api/messages', '/api/messages', $this->customerToken);
        $this->measure('GET /api/messages/unread-count', '/api/messages/unread-count', $this->customerToken);

        // 无分页接口的体积实测（用于判断是否真的需要分页改造）
        $this->measure('GET /api/user/leases（无分页）', '/api/user/leases', $this->customerToken);
        $this->measure('GET /api/inspector/leave-requests/spaces（无分页，limit 300）', '/api/inspector/leave-requests/spaces', $this->inspectorToken);

        // 车主首页旧模式：对每个租约车位各调一次 grouped（前端原本不 await，属并发 N 次请求）
        $this->measureComposite('车主首页旧模式：6 次单车位 grouped 请求', function () {
            foreach (['A区-001', 'B区-001', 'C区-001', 'D区-001', 'E区-001', 'F区-001'] as $sid) {
                $this->withHeader('Authorization', 'Bearer ' . $this->customerToken)
                    ->json('GET', '/api/user/inspections/grouped?space_id=' . rawurlencode($sid) . '&days=30');
            }
        });

        // 车主首页新模式：一次批量 grouped（space_ids 逗号分隔）
        $this->measure(
            '车主首页新模式：1 次批量 grouped（6 车位）',
            '/api/user/inspections/grouped?space_ids=' . rawurlencode(implode(',', ['A区-001', 'B区-001', 'C区-001', 'D区-001', 'E区-001', 'F区-001'])) . '&days=30',
            $this->customerToken
        );

        // service 级：getExpiredLeases 是否仍全表加载
        DB::flushQueryLog();
        DB::enableQueryLog();
        $t0 = microtime(true);
        $expired = app(LeaseService::class)->getExpiredLeases();
        $ms = (microtime(true) - $t0) * 1000;
        $q = count(DB::getQueryLog());
        DB::disableQueryLog();

        $totalLeases = SpaceLease::count();

        $this->writeReport($q, count($expired), $totalLeases, round($ms, 1));

        $this->assertNotEmpty($this->rows, '基线必须采集到数据');
    }

    private function writeReport(int $expiredQueries, int $expiredReturned, int $totalLeases, float $expiredMs): void
    {
        $dir = dirname(base_path()) . '/QA';
        if (! is_dir($dir)) {
            @mkdir($dir, 0777, true);
        }

        $payload = [
            'generated_at' => now()->toDateTimeString(),
            'note' => 'SQLite :memory: 基线。queries/bytes 为与库无关的硬指标；ms 仅供横向参考。',
            'dataset' => [
                'areas' => count(self::AREAS),
                'spaces_per_area' => self::SPACES_PER_AREA,
                'today_inspections' => 60,
            ],
            'endpoints' => $this->rows,
            'service_get_expired_leases' => [
                'queries' => $expiredQueries,
                'returned' => $expiredReturned,
                'total_leases_in_db' => $totalLeases,
                'ms' => $expiredMs,
                'diagnosis' => sprintf(
                    '查询 %d 条、命中 %d 条（库内租约总量 %d 条）。优化后为 SQL 层条件过滤，命中为 0 时不再把全表读进内存。',
                    $expiredQueries,
                    $expiredReturned,
                    $totalLeases
                ),
            ],
        ];

        file_put_contents(
            $dir . '/perf_baseline.json',
            json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT)
        );

        $md = "# 性能基线（自动生成，请勿手改）\n\n";
        $md .= '生成时间：' . $payload['generated_at'] . "\n\n";
        $md .= '数据集：' . count(self::AREAS) . ' 个区域 × ' . self::SPACES_PER_AREA . ' 车位，60 条今日巡检。';
        $md .= "SQLite :memory: 下 ms 仅作横向参考。\n\n";
        $md .= "| 端点 | HTTP | SQL 条数 | 响应字节 | 耗时(ms) |\n|---|---:|---:|---:|---:|\n";
        foreach ($this->rows as $r) {
            $md .= sprintf(
                "| %s | %d | %d | %d | %s |\n",
                $r['label'],
                $r['status'],
                $r['queries'],
                $r['bytes'],
                $r['ms']
            );
        }
        $md .= "\n## getExpiredLeases（全表加载证据）\n\n";
        $md .= sprintf(
            "- SQL 条数：%d；返回租约：%d 条；库内租约总量：%d 条；耗时：%sms\n",
            $expiredQueries,
            $expiredReturned,
            $totalLeases,
            $expiredMs
        );
        $md .= "- 判读：" . $payload['service_get_expired_leases']['diagnosis'] . "\n";

        file_put_contents($dir . '/perf_baseline.md', $md);
    }
}
