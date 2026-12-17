<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Models\Inspector;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Services\LeaseAvailabilityService;
use App\Services\LeaseService;
use App\Support\TokenResolver;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * 第九轮治理（2026-09-13）回归测试
 *
 * 覆盖：
 *  - BUG-017：ParkingSpace::activeLease() 关系只能匹配主 space_id，导致多车位租约的附加车位
 *    在「巡检错配通知 / 区域列表 / 搜索 / 区域统计」中漏判租约；统一改用 resolveActiveLease()（mapBySpace）。
 *  - findConflicts 由「逐车位 N+1 查询」改为「单次 coveringAnySpace 批量」。
 *  - getExpiredLeases 由「全表加载 + PHP 过滤」改为「SQL 层 isExpired 等价条件过滤」。
 *  - 全站 space_id OR space_ids 内联子句统一收敛为 SpaceLease::coveringSpace / coveringAnySpace / allSpaceIds。
 */
class GovernanceRound9Test extends TestCase
{
    use RefreshDatabase;

    private Inspector $inspector;

    private string $inspectorToken;

    private ?string $adminToken = null;

    protected function setUp(): void
    {
        parent::setUp();

        $this->inspector = Inspector::create([
            'inspector_id' => 'INS001',
            'name' => '测试巡检员',
            'phone' => '13900000001',
            'password_hash' => bcrypt('secret123'),
            'status' => 'active',
            'assignment_mode' => 'whole_areas',
            'assigned_areas' => ['A区'],
            'assigned_spaces' => [],
        ]);
        $this->inspectorToken = TokenResolver::issue($this->inspector, 'inspector-token', ['inspector']);
    }

    private function createSpace(string $id, string $area = 'A区', string $status = 'leased'): ParkingSpace
    {
        return ParkingSpace::create([
            'space_id' => $id,
            'area' => $area,
            'status' => $status,
        ]);
    }

    private function makeLeaseOver(array $spaceIds, array $overrides = []): SpaceLease
    {
        DB::table('customers')->insertOrIgnore([
            'customer_id' => 'C001',
            'name' => '测试客户',
            'phone' => '13800000001',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return SpaceLease::create(array_merge([
            'lease_id' => 'L001',
            'space_id' => 'S-001',
            'space_ids' => $spaceIds,
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A11111'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'total_days' => 30,
            'used_days' => 0,
            'status' => 'active',
        ], $overrides));
    }

    private function inspectorGet(string $uri)
    {
        return $this->withHeader('Authorization', 'Bearer ' . $this->inspectorToken)->getJson($uri);
    }

    private function adminGet(string $uri)
    {
        if ($this->adminToken === null) {
            DB::table('admins')->insert([
                'username' => 'admin_r9',
                'password_hash' => bcrypt('secret123'),
                'role' => 0,
                'status' => 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $admin = Admin::where('username', 'admin_r9')->first();
            $this->adminToken = TokenResolver::issue($admin, 'admin-token', ['admin']);
        }

        return $this->withHeader('Authorization', 'Bearer ' . $this->adminToken)->getJson($uri);
    }

    // ==================== BUG-017：附加车位能通过 resolveActiveLease 反查到租约 ====================

    public function test_resolve_active_lease_covers_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        // S-002 是租约的附加车位（space_ids），主车位为 S-001
        $this->makeLeaseOver(['S-002']);

        $main = ParkingSpace::find('S-001');
        $secondary = ParkingSpace::find('S-002');

        // 主车位：关系与新方法都应命中
        $this->assertNotNull($main->activeLease);
        $this->assertSame('L001', $main->resolveActiveLease()->lease_id);

        // 附加车位：旧关系（仅匹配主 space_id）必然为空 —— 证明 BUG-017 真实存在
        $this->assertNull($secondary->activeLease, '旧 activeLease 关系对附加车位应为空（缺陷证据）');
        // 新方法必须命中覆盖该附加车位的租约
        $this->assertNotNull($secondary->resolveActiveLease(), 'resolveActiveLease 必须覆盖附加车位');
        $this->assertSame('L001', $secondary->resolveActiveLease()->lease_id);
    }

    // ==================== BUG-017：附加车位错配通知不再被静默跳过 ====================

    public function test_mismatch_notification_sent_for_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        // 在附加车位 S-002 上提交陌生车牌 → 错配
        $response = $this->withHeader('Authorization', 'Bearer ' . $this->inspectorToken)
            ->postJson('/api/inspections', [
                'space_id' => 'S-002',
                'plate_number' => '辽Z99999',
                'photo_url' => 'http://test/inspections/p2.jpg',
                'request_id' => 'mismatch-sec',
            ]);

        $response->assertStatus(200);
        $this->assertTrue((bool) $response->json('data.is_mismatch'));

        // 修复前 activeLease 关系对附加车位为空 → 通知被跳过、messages 计数为 0；
        // 修复后 resolveActiveLease 命中租约 → 站内错配消息落库
        $this->assertDatabaseHas('messages', [
            'customer_id' => 'C001',
            'type' => 'mismatch',
        ]);
        $this->assertDatabaseCount('messages', 1);
    }

    // ==================== findConflicts：N+1 → 单次批量 ====================

    public function test_find_conflicts_batches_without_n_plus_one(): void
    {
        // 一条租约覆盖 3 个车位（主 S-001 + 附加 S-002、S-003）
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->createSpace('S-003');
        $this->makeLeaseOver(['S-002', 'S-003']);

        $start = now('Asia/Shanghai')->subDays(30)->toDateString();
        $end = now('Asia/Shanghai')->addDays(30)->toDateString();

        DB::enableQueryLog();
        $result = app(LeaseAvailabilityService::class)->findConflicts(
            ['S-001', 'S-002', 'S-003'],
            $start,
            $end
        );
        $log = DB::getQueryLog();
        DB::disableQueryLog();

        // 3 个车位都被该租约覆盖 → 3 条冲突
        $this->assertCount(3, $result['conflicts']);

        // 批量实现：无论传入多少车位，leasing 查询数量恒定（此处为 1 条 coveringAnySpace 查询）
        $leaseQueries = array_filter($log, fn ($q) => str_contains($q['query'], 'space_leases'));
        $this->assertLessThanOrEqual(
            2,
            count($leaseQueries),
            'findConflicts 必须为单次批量查询，不得逐车位 N+1'
        );
    }

    // ==================== getExpiredLeases：SQL 层过滤 ====================

    public function test_get_expired_leases_sql_filter(): void
    {
        // L1：active 但额度已耗尽 → 应返回
        // L2：status=expired → 应返回
        // L3：active 且额度未耗尽 → 不应返回
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->createSpace('S-003');

        DB::table('customers')->insertOrIgnore([
            'customer_id' => 'C001',
            'name' => '测试客户',
            'phone' => '13800000001',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        SpaceLease::create([
            'lease_id' => 'L1',
            'space_id' => 'S-001',
            'space_ids' => [],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A11111'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'total_days' => 5,
            'used_days' => 5,
            'status' => 'active',
        ]);
        SpaceLease::create([
            'lease_id' => 'L2',
            'space_id' => 'S-002',
            'space_ids' => [],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A22222'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'total_days' => 10,
            'used_days' => 2,
            'status' => 'expired',
        ]);
        SpaceLease::create([
            'lease_id' => 'L3',
            'space_id' => 'S-003',
            'space_ids' => [],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A33333'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'total_days' => 30,
            'used_days' => 1,
            'status' => 'active',
        ]);

        $expired = app(LeaseService::class)->getExpiredLeases();
        $ids = collect($expired)->pluck('lease_id')->all();

        $this->assertContains('L1', $ids, '额度耗尽的 active 租约应判为过期');
        $this->assertContains('L2', $ids, 'status=expired 的租约应被返回');
        $this->assertNotContains('L3', $ids, '额度未耗尽的 active 租约不应被返回');
    }

    // ==================== BUG-017：区域统计 leased_spaces 覆盖附加车位 ====================

    public function test_area_index_leased_count_covers_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        $res = $this->inspectorGet('/api/areas');
        $res->assertStatus(200);

        $area = collect($res->json('data'))->firstWhere('code', 'A区');
        $this->assertNotNull($area, 'A区 必须出现在区域统计中');

        // 修复前 whereHas('activeLease') 只匹配主 space_id → leased_spaces=1；
        // 修复后 coveringAnySpace 覆盖附加车位 → leased_spaces=2
        $this->assertSame(2, $area['total_spaces']);
        $this->assertSame(2, $area['leased_spaces'], '多车位租约的附加车位必须计入 leased');
    }

    // ==================== BUG-017：区域车位列表覆盖附加车位的租约 ====================

    public function test_area_spaces_covers_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        $res = $this->inspectorGet('/api/areas/' . urlencode('A区') . '/spaces');
        $res->assertStatus(200);

        $rows = collect($res->json('data.list'))->keyBy('id');
        $this->assertNotNull($rows->get('S-002')['lease'] ?? null, '附加车位必须显示当前租约');
        $this->assertSame('测试客户', $rows->get('S-002')['lease']['customer_name'] ?? null);
    }

    // ==================== BUG-017：区域搜索按客户名覆盖附加车位 ====================

    public function test_area_search_covers_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        $res = $this->inspectorGet('/api/spaces/search?keyword=' . urlencode('测试客户'));
        $res->assertStatus(200);

        $ids = collect($res->json('data'))->pluck('id')->all();
        // 修复前 orWhereHas('activeLease.customer') 仅匹配主 space_id → S-002 漏搜；
        // 修复后按覆盖口径匹配 → S-002 必须出现
        $this->assertContains('S-002', $ids, '附加车位必须能被覆盖其租约的客户名搜索到');
    }

    // ==================== BUG-017：后台车位列表 status=leased 覆盖附加车位 ====================

    public function test_admin_spaces_index_status_leased_covers_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        $res = $this->adminGet('/api/admin/spaces?status=leased');
        $res->assertStatus(200);

        $ids = collect($res->json('data.list'))->pluck('id')->all();
        // 修复前 whereHas('lease') 仅匹配主 space_id → S-002 被状态筛选漏掉；
        // 修复后覆盖口径 → S-001（主）+ S-002（附加）都必须出现
        $this->assertContains('S-001', $ids, '主车位必须命中 leased 筛选');
        $this->assertContains('S-002', $ids, '多车位租约的附加车位必须命中 leased 筛选');
    }

    // ==================== BUG-017：后台车位列表 status=available 排除被覆盖车位 ====================

    public function test_admin_spaces_index_status_available_excludes_covered(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        $res = $this->adminGet('/api/admin/spaces?status=available');
        $res->assertStatus(200);

        $ids = collect($res->json('data.list'))->pluck('id')->all();
        // S-001/S-002 均被同一条多车位租约覆盖 → available 筛选必须排除两者
        $this->assertNotContains('S-001', $ids, '被租约覆盖的主车位不得出现在 available');
        $this->assertNotContains('S-002', $ids, '被租约覆盖的附加车位不得出现在 available');
    }

    // ==================== BUG-017：后台车位列表 keyword 客户名覆盖附加车位 ====================

    public function test_admin_spaces_index_keyword_customer_covers_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        $res = $this->adminGet('/api/admin/spaces?keyword=' . urlencode('测试客户'));
        $res->assertStatus(200);

        $ids = collect($res->json('data.list'))->pluck('id')->all();
        // 修复前 orWhereHas('lease.customer') 仅匹配主 space_id → S-002 漏搜；
        // 修复后覆盖口径 → S-002 必须出现
        $this->assertContains('S-002', $ids, '附加车位必须能被覆盖其租约的客户名搜索到');
    }

    // ==================== BUG-017：后台车位详情 leases_history 覆盖附加车位 ====================

    public function test_admin_space_show_covers_secondary_space_history(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->makeLeaseOver(['S-002']);

        $res = $this->adminGet('/api/admin/spaces/S-002');
        $res->assertStatus(200);

        $leaseIds = collect($res->json('data.leases_history') ?? [])->pluck('lease_id')->all();
        // 修复前 leases hasMany 仅匹配主 space_id → S-002 作为附加车位查不到租约历史；
        // 修复后 coveringSpace 覆盖口径 → L001 必须出现
        $this->assertContains('L001', $leaseIds, '附加车位的租约历史必须被 leases_history 收录');
    }
}
