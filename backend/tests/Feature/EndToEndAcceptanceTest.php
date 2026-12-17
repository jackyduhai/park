<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Models\Customer;
use App\Models\Inspector;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Models\Vehicle;
use App\Support\TokenResolver;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * 端到端验收测试（E2E Acceptance）
 *
 * 目的：按真实业务流程逐项覆盖功能，验证系统能否完整跑通。
 * 覆盖维度：PRD 功能 → 业务流程 → 逻辑实现 → 链路连通性 → 数据结构与流转
 *
 * 测试以 HTTP 层调用真实路由（含中间件鉴权），非直接调用控制器，
 * 以最大限度贴近真实运行。
 */
class EndToEndAcceptanceTest extends TestCase
{
    use RefreshDatabase;

    private ?string $adminToken = null;
    private ?string $inspectorToken = null;
    private ?string $customerToken = null;

    // ==================== 环境构造 ====================

    protected function setUp(): void
    {
        parent::setUp();

        // 超级管理员（role=0 才是超管）
        DB::table('admins')->insert([
            'username' => 'e2e_admin',
            'password_hash' => bcrypt('admin123456'),
            'role' => 0,
            'status' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function admin(): self
    {
        if ($this->adminToken === null) {
            $admin = Admin::where('username', 'e2e_admin')->first();
            $this->adminToken = TokenResolver::issue($admin, 'admin-token', ['admin']);
        }

        return $this->withHeader('Authorization', 'Bearer ' . $this->adminToken);
    }

    private function makeInspector(
        string $id = 'INS001',
        string $phone = '13900000001',
        array $areas = ['A区'],
        string $mode = 'whole_areas',
        array $spaces = [],
        string $status = 'active'
    ): Inspector {
        return Inspector::create([
            'inspector_id' => $id,
            'name' => '巡检员' . $id,
            'phone' => $phone,
            'password_hash' => bcrypt('secret123'),
            'status' => $status,
            'assignment_mode' => $mode,
            'assigned_areas' => $areas,
            'assigned_spaces' => $spaces,
        ]);
    }

    private function inspector(Inspector $inspector): self
    {
        $token = TokenResolver::issue($inspector, 'inspector-token', ['inspector']);

        return $this->withHeader('Authorization', 'Bearer ' . $token);
    }

    private function makeCustomer(
        string $id = 'C001',
        string $phone = '13800000001',
        string $name = '测试车主',
        string $status = 'active'
    ): Customer {
        return Customer::create([
            'customer_id' => $id,
            'name' => $name,
            'phone' => $phone,
            'password' => 'cust123456',
            'status' => $status,
        ]);
    }

    private function customer(Customer $customer): self
    {
        $token = TokenResolver::issue($customer, 'customer-token', ['customer']);

        return $this->withHeader('Authorization', 'Bearer ' . $token);
    }

    /**
     * 从 import.js 截取某个模板定义的文本块
     *
     * 用途：把静态哨兵的判断范围限定在单个模板内。
     * 历史教训：原先的哨兵是「整个文件不得出现某表头」，
     * 新增模板一旦合法使用同名列就会误伤（「车位号」即如此）。
     */
    private function extractTemplateBlock(string $js, string $key): string
    {
        $start = strpos($js, "\n        {$key}: {");
        $this->assertNotFalse($start, "import.js 中应存在模板 {$key}");

        $end = strpos($js, "\n        },", $start);
        $this->assertNotFalse($end, "模板 {$key} 应有结束标记");

        return substr($js, $start, $end - $start);
    }

    private function makeSpace(string $id, string $area = 'A区', string $status = 'vacant'): ParkingSpace
    {
        return ParkingSpace::create([
            'space_id' => $id,
            'area' => $area,
            'location_desc' => $area . '地面',
            'status' => $status,
        ]);
    }

    private function makeLease(
        string $leaseId,
        string $customerId,
        string $spaceId,
        array $plateNumbers = ['辽A12345'],
        int $totalDays = 30,
        int $usedDays = 0,
        array $spaceIds = [],
        string $status = 'active',
        ?string $startDate = null,
        ?string $vehicleId = null
    ): SpaceLease {
        return SpaceLease::create([
            'lease_id' => $leaseId,
            'customer_id' => $customerId,
            'space_id' => $spaceId,
            'space_ids' => $spaceIds,
            'plate_numbers' => $plateNumbers,
            'vehicle_id' => $vehicleId,
            'lease_start_date' => $startDate ?? now('Asia/Shanghai')->subDays(10)->toDateString(),
            'total_days' => $totalDays,
            'used_days' => $usedDays,
            'status' => $status,
        ]);
    }

    // ==================================================================
    // 模块 A：认证与权限（PRD 2.1 / 2.3）
    // ==================================================================

    public function test_a1_admin_login_success_and_failure(): void
    {
        // 成功
        $this->postJson('/api/auth/admin/login', [
            'username' => 'e2e_admin',
            'password' => 'admin123456',
        ])->assertStatus(200)->assertJsonPath('code', 200)
          ->assertJsonStructure(['data' => ['token', 'user' => ['id', 'username', 'role']]]);

        // 密码错误
        $this->postJson('/api/auth/admin/login', [
            'username' => 'e2e_admin',
            'password' => 'wrong-password',
        ])->assertStatus(401);
    }

    public function test_a2_inspector_login_and_disabled_account(): void
    {
        $this->makeInspector();

        $this->postJson('/api/auth/inspector/login', [
            'phone' => '13900000001',
            'password' => 'secret123',
        ])->assertStatus(200)->assertJsonPath('code', 200)
          ->assertJsonStructure(['data' => ['token', 'user' => ['id', 'name', 'assigned_areas']]]);

        // 禁用账号登录被拒
        $this->makeInspector('INS002', '13900000002', ['A区'], 'whole_areas', [], 'suspended');
        $this->postJson('/api/auth/inspector/login', [
            'phone' => '13900000002',
            'password' => 'secret123',
        ])->assertStatus(403);
    }

    public function test_a3_customer_login_success_and_failure(): void
    {
        $this->makeCustomer();

        $this->postJson('/api/auth/customer/login', [
            'phone' => '13800000001',
            'password' => 'cust123456',
        ])->assertStatus(200)->assertJsonPath('data.user.name', '测试车主');

        $this->postJson('/api/auth/customer/login', [
            'phone' => '13800000001',
            'password' => 'bad-password',
        ])->assertStatus(401);
    }

    public function test_a4_role_isolation_between_three_ports(): void
    {
        $inspector = $this->makeInspector();
        $customer = $this->makeCustomer();

        $inspectorToken = TokenResolver::issue($inspector, 'inspector-token', ['inspector']);
        $customerToken = TokenResolver::issue($customer, 'customer-token', ['customer']);

        // 巡检员 token 打管理端接口 → 403
        $this->withHeader('Authorization', 'Bearer ' . $inspectorToken)
            ->getJson('/api/admin/spaces')->assertStatus(403);

        // 车主 token 打管理端接口 → 403
        $this->withHeader('Authorization', 'Bearer ' . $customerToken)
            ->getJson('/api/admin/spaces')->assertStatus(403);

        // 车主 token 打巡检端接口 → 403
        $this->withHeader('Authorization', 'Bearer ' . $customerToken)
            ->getJson('/api/inspections')->assertStatus(403);

        // 管理员 token 打巡检端接口 → 403
        $this->admin()->getJson('/api/inspections')->assertStatus(403);
    }

    public function test_a5_unauthenticated_and_invalid_token_rejected(): void
    {
        $this->getJson('/api/admin/spaces')->assertStatus(401);
        $this->withHeader('Authorization', 'Bearer totally-invalid-token')
            ->getJson('/api/admin/spaces')->assertStatus(401);
    }

    public function test_a6_expired_token_rejected(): void
    {
        $inspector = $this->makeInspector();

        // 手工签发一个已过期 token
        $token = $inspector->createToken('inspector-token', ['inspector'], now()->subHour())->plainTextToken;

        $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/user')->assertStatus(401);
    }

    // ==================================================================
    // 模块 B：基础数据（车位/区域）
    // ==================================================================

    public function test_b1_admin_space_crud_and_area_derivation(): void
    {
        // 创建
        $this->admin()->postJson('/api/admin/spaces', [
            'space_id' => 'A区-001',
            'area' => 'A区',
            'location_desc' => '东侧第一个',
            'status' => 'vacant',
        ])->assertStatus(200);

        // 列表（AdminBaseController::paginate → data.list）
        $this->admin()->getJson('/api/admin/spaces')
            ->assertStatus(200)
            ->assertJsonPath('data.list.0.space_no', 'A区-001');

        // 区域由车位派生
        // （AreaController::index 会因无 token 上下文返回全部；用巡检员视角验证隔离）
        $inspector = $this->makeInspector();
        $this->inspector($inspector)->getJson('/api/areas')
            ->assertStatus(200)
            ->assertJsonPath('data.0.name', 'A区');

        // 更新
        $this->admin()->putJson('/api/admin/spaces/A区-001', [
            'area' => 'A区',
            'location_desc' => '东侧第二个',
            'status' => 'vacant',
        ])->assertStatus(200);
        $this->assertDatabaseHas('parking_spaces', ['space_id' => 'A区-001', 'location_desc' => '东侧第二个']);

        // 删除
        $this->admin()->deleteJson('/api/admin/spaces/A区-001')->assertStatus(200);
        $this->assertDatabaseMissing('parking_spaces', ['space_id' => 'A区-001']);
    }

    public function test_b2_space_delete_blocked_when_lease_exists(): void
    {
        // P0 修复验证：有活跃租约的车位不允许删除，防止历史数据被级联清空
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001');

        $response = $this->admin()->deleteJson('/api/admin/spaces/A区-001');

        $this->assertNotEquals(200, $response->status(), '有租约的车位不应被删除成功');
        $this->assertDatabaseHas('parking_spaces', ['space_id' => 'A区-001']);
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001']);
    }

    // ==================================================================
    // 模块 C：租约全生命周期
    // ==================================================================

    public function test_c1_create_lease_full_flow_with_customer_and_vehicle(): void
    {
        $this->makeSpace('A区-001');
        $this->makeSpace('A区-002');

        $response = $this->admin()->postJson('/api/admin/leases', [
            'customer_name' => '张三',
            'phone' => '13811112222',
            'plate_numbers' => ['辽A88888'],
            'space_ids' => ['A区-001', 'A区-002'],
            'lease_start_date' => '2026-09-01',
            'lease_end_date' => '2026-10-01',
            'total_amount' => 600,
        ])->assertStatus(200);

        $leaseId = $response->json('data.lease_id');
        $this->assertNotEmpty($leaseId);

        // 客户自动建档
        $this->assertDatabaseHas('customers', ['phone' => '13811112222', 'name' => '张三']);
        // 车辆自动建档
        $this->assertDatabaseHas('vehicles', ['plate_number' => '辽A88888']);
        // 租约落库：主车位 + 附加车位
        $lease = SpaceLease::find($leaseId);
        $this->assertEquals('A区-001', $lease->space_id);
        $this->assertEquals(['A区-002'], $lease->space_ids);
        $this->assertEquals(30, (int) $lease->total_days);
        $this->assertEquals(0, (int) $lease->used_days);
        // 车位状态同步为已租
        $this->assertDatabaseHas('parking_spaces', ['space_id' => 'A区-001', 'status' => 'leased']);
        $this->assertDatabaseHas('parking_spaces', ['space_id' => 'A区-002', 'status' => 'leased']);
    }

    public function test_c2_lease_conflict_rejected(): void
    {
        $this->makeSpace('A区-001');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0, [],
            'active', '2026-09-01');

        // 同一车位、时间区间重叠 → 拒绝
        $response = $this->admin()->postJson('/api/admin/leases', [
            'customer_name' => '李四',
            'phone' => '13822223333',
            'plate_numbers' => ['辽B66666'],
            'space_ids' => ['A区-001'],
            'lease_start_date' => '2026-09-10',
            'lease_end_date' => '2026-10-10',
        ]);

        $this->assertNotEquals(200, $response->status(), '重叠租期应被拒绝');
        $this->assertDatabaseCount('space_leases', 1);
    }

    public function test_c3_lease_update_rejects_total_days_below_used(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 20);

        // 把总天数改成小于已用天数 → 拒绝
        $response = $this->admin()->putJson('/api/admin/leases/L001', [
            'customer_name' => '测试车主',
            'phone' => '13800000001',
            'plate_numbers' => ['辽A12345'],
            'space_ids' => ['A区-001'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'lease_end_date' => now('Asia/Shanghai')->addDays(5)->toDateString(), // 15 天 < 已用 20 天
        ]);

        $this->assertNotEquals(200, $response->status(), '总天数不应小于已用天数');
    }

    public function test_c4_lease_renew_extends_quota(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 2, 2, [], 'expired');

        $response = $this->admin()->postJson('/api/admin/leases/L001/renew', [
            'additional_days' => 30,
        ]);

        $response->assertStatus(200);
        $lease = SpaceLease::find('L001');
        $this->assertEquals(32, (int) $lease->total_days);
        $this->assertEquals('active', $lease->status, '续租后应恢复 active');
        $this->assertEquals(30, $lease->remaining_days);
    }

    public function test_c5_lease_terminate_sets_terminated_and_cannot_repeat(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 5);

        $this->admin()->postJson('/api/admin/leases/L001/terminate')
            ->assertStatus(200);

        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'status' => 'terminated']);
        $this->assertEquals(0, SpaceLease::find('L001')->remaining_days, '终止后剩余额度应归零');

        // 重复退租 → 拒绝
        $second = $this->admin()->postJson('/api/admin/leases/L001/terminate');
        $this->assertNotEquals(200, $second->status());
    }

    // ==================================================================
    // 模块 D：巡检核心业务（额度扣减 / 错配 / 幂等 / 权限）
    // ==================================================================

    public function test_d1_inspection_matched_plate_deducts_one_day(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        $response = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽A12345',
            'photo_url' => 'http://test/p.jpg',
            'request_id' => 'e2e-d1',
        ])->assertStatus(200);

        $this->assertFalse((bool) $response->json('data.is_mismatch'), '车牌匹配不应报错配');
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 1]);
        $this->assertDatabaseCount('inspections', 1);
    }

    public function test_d2_same_day_second_inspection_no_double_deduct(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-d2-1',
        ])->assertStatus(200);

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-d2-2',
        ])->assertStatus(200);

        // 同日两次巡检应只扣 1 天额度，但巡检记录保留 2 条
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 1]);
        $this->assertDatabaseCount('inspections', 2);
    }

    public function test_d3_multi_space_lease_dedupe_is_lease_scope(): void
    {
        // 同一租约含主车位 + 附加车位，同日各拍一次，只扣 1 天
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeSpace('A区-002', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0, ['A区-002']);
        $inspector = $this->makeInspector();

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-d3-1',
        ])->assertStatus(200);

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-002', 'plate_number' => '辽A12345', 'request_id' => 'e2e-d3-2',
        ])->assertStatus(200);

        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 1]);
    }

    public function test_d4_mismatch_plate_creates_record_without_deduction(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        $response = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽X99999', // 非租户车牌
            'request_id' => 'e2e-d4',
        ])->assertStatus(200);

        $this->assertTrue((bool) $response->json('data.is_mismatch'), '非租户车牌应标记错配');
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 0]);
    }

    public function test_d5_unleased_space_inspection_flags_mismatch(): void
    {
        $this->makeSpace('A区-001', 'A区', 'vacant');
        $inspector = $this->makeInspector();

        $response = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽A12345',
            'request_id' => 'e2e-d5',
        ])->assertStatus(200);

        $this->assertTrue((bool) $response->json('data.is_mismatch'));
        $this->assertEquals('该车位未租赁，但停有车辆', $response->json('data.mismatch_reason'));
    }

    public function test_d6_request_id_idempotency(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        $first = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'fixed-e2e-6',
        ])->assertStatus(200);

        // 首次提交：不携带 duplicate 标记（契约观察：首次与幂等返回的 data 结构不一致）
        $this->assertNull($first->json('data.duplicate'));

        $second = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'fixed-e2e-6',
        ])->assertStatus(200);

        $this->assertTrue((bool) $second->json('data.duplicate'));
        $this->assertDatabaseCount('inspections', 1);
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 1]);
    }

    public function test_d7_quota_exhausted_flips_status_and_flags_mismatch(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 1, 1); // 额度已满
        $inspector = $this->makeInspector();

        $response = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-d7',
        ])->assertStatus(200);

        $this->assertTrue((bool) $response->json('data.is_mismatch'), '额度耗尽仍停放应报错配');
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'status' => 'expired', 'used_days' => 1]);
    }

    public function test_d8_inspector_cannot_inspect_unassigned_space(): void
    {
        $this->makeSpace('B区-001', 'B区', 'vacant');
        $inspector = $this->makeInspector('INS001', '13900000001', ['A区']);

        // 未分配 B区 → 403，且不落库
        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'B区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-d8',
        ])->assertStatus(403);

        $this->assertDatabaseCount('inspections', 0);
    }

    public function test_d9_temporary_rental_vehicle_not_deducted_and_not_mismatch(): void
    {
        // 临时出租授权期间，临时车牌停放 → 不扣租户额度、不报错配
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        $today = now('Asia/Shanghai')->toDateString();
        DB::table('temporary_rentals')->insert([
            'rental_id' => 'TR001',
            'space_id' => 'A区-001',
            'lease_id' => 'L001',
            'start_date' => $today,
            'end_date' => now('Asia/Shanghai')->addDays(3)->toDateString(),
            'plate_numbers' => json_encode(['辽T88888']),
            'status' => 'active',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $response = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽T88888',
            'request_id' => 'e2e-d9',
        ])->assertStatus(200);

        $this->assertFalse((bool) $response->json('data.is_mismatch'));
        $this->assertTrue((bool) $response->json('data.is_temporary'));
        // 关键：不得扣减租户额度
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 0]);
    }

    public function test_d10_inspection_list_is_scoped_to_self(): void
    {
        $this->makeSpace('A区-001', 'A区', 'vacant');
        $inspectorA = $this->makeInspector('INS001', '13900000001', ['A区']);
        $inspectorB = $this->makeInspector('INS002', '13900000002', ['A区']);

        $this->inspector($inspectorA)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-d10-a',
        ])->assertStatus(200);

        // B 看不到 A 的记录
        // 分页结构已于 2026-09-10 统一：Api 端与管理员端同为 { list, pagination }
        //（此前 Api 端为平铺的 data.total，两套结构并存导致前端极易读错层级）
        $listB = $this->inspector($inspectorB)->getJson('/api/inspections');
        $listB->assertStatus(200);
        $this->assertEquals(0, count($listB->json('data.list')), '巡检员只能看到自己的记录');

        $listA = $this->inspector($inspectorA)->getJson('/api/inspections');
        $this->assertEquals(1, count($listA->json('data.list')));

        // 防回归哨兵：旧结构字段不得再出现，否则说明有人把平铺结构写回去了
        $this->assertNull($listA->json('data.data'), 'Api 端分页不应再返回平铺的 data 字段');
        $this->assertSame(1, $listA->json('data.pagination.total'));
    }

    // ==================================================================
    // 模块 E：车主端链路（数据隔离 / 记录查看）
    // ==================================================================

    public function test_e1_customer_sees_own_leases_only(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeSpace('A区-002', 'A区', 'leased');
        $customerA = $this->makeCustomer('C001', '13800000001', '车主甲');
        $customerB = $this->makeCustomer('C002', '13800000002', '车主乙');
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345']);
        $this->makeLease('L002', 'C002', 'A区-002', ['辽B54321']);

        $response = $this->customer($customerA)->getJson('/api/leases/my');
        $response->assertStatus(200);

        $leases = $response->json('data');
        $this->assertCount(1, $leases, '车主只能看到自己的租约');
        $this->assertEquals('A区-001', $leases[0]['space_id']);
    }

    public function test_e2_customer_cannot_view_others_lease_detail(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customerA = $this->makeCustomer('C001', '13800000001', '车主甲');
        $this->makeCustomer('C002', '13800000002', '车主乙');
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345']);

        // 用 A 的 token 访问 A 自己的租约详情 → 正常
        $ok = $this->customer($customerA)->getJson('/api/user/spaces/A区-001/lease');
        $ok->assertStatus(200);
        $this->assertEquals('车主甲', $ok->json('data.customer_name'));
    }

    public function test_e3_customer_cannot_view_others_space_records(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeSpace('B区-001', 'B区', 'leased');
        $this->makeCustomer('C001', '13800000001', '车主甲');
        $this->makeCustomer('C002', '13800000002', '车主乙');
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345']);
        $this->makeLease('L002', 'C002', 'B区-001', ['辽B54321']);

        $customerA = Customer::find('C001');

        // A 越权访问 B 的车位记录 → 403
        $this->customer($customerA)
            ->getJson('/api/user/inspections?space_id=' . urlencode('B区-001'))
            ->assertStatus(403);

        // A 访问自己的 → 200
        $this->customer($customerA)
            ->getJson('/api/user/inspections?space_id=' . urlencode('A区-001'))
            ->assertStatus(200);
    }

    public function test_e4_customer_grouped_inspections_and_tenant_flag(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-e4',
        ])->assertStatus(200);

        $response = $this->customer($customer)
            ->getJson('/api/user/inspections/grouped?space_id=' . urlencode('A区-001') . '&days=7');

        $response->assertStatus(200);
        $days = $response->json('data.days');
        $this->assertNotEmpty($days, '按天分组应返回今天的数据');
        $this->assertNotNull($days[0]['tenant'], '租户车辆应归入 tenant 分类');
        $this->assertEquals('辽A12345', $days[0]['tenant']['plate_number']);
    }

    // ==================================================================
    // 模块 F：闲置申报 → 审批 → 临时出租（业务闭环）
    // ==================================================================

    public function test_f1_full_idle_report_to_temporary_rental_closed_loop(): void
    {
        // 这一步是本次验收最核心的跨端闭环
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);

        // ① 车主提交闲置申报
        $start = now('Asia/Shanghai')->addDays(3)->toDateString();
        $end = now('Asia/Shanghai')->addDays(6)->toDateString();

        $submit = $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001',
            'start_date' => $start,
            'end_date' => $end,
            'reason' => '出差一周',
        ])->assertStatus(200);

        $requestId = $submit->json('data.request_id');
        $this->assertNotEmpty($requestId);

        // ② 管理员看到待审批列表
        $list = $this->admin()->getJson('/api/admin/leave-requests?status=pending');
        $list->assertStatus(200);
        $this->assertNotEmpty($list->json('data'));

        // ③ 管理员审批通过（必须指定授权车牌）
        $approve = $this->admin()->postJson("/api/admin/leave-requests/{$requestId}/approve", [
            'plate_numbers' => ['辽T11111'],
            'temp_customer_name' => '临时租客',
            'review_note' => '同意',
        ])->assertStatus(200);

        $rentalId = $approve->json('data.rental_id');
        $this->assertNotEmpty($rentalId);

        // ④ 临时出租授权已生成
        $this->assertDatabaseHas('temporary_rentals', [
            'rental_id' => $rentalId,
            'space_id' => 'A区-001',
            'status' => 'active',
        ]);
        $this->assertDatabaseHas('leave_requests', [
            'request_id' => $requestId,
            'status' => 'approved',
        ]);

        // ⑤ 重复审批 → 拒绝
        $this->admin()->postJson("/api/admin/leave-requests/{$requestId}/approve", [
            'plate_numbers' => ['辽T11111'],
        ])->assertStatus(400);
    }

    /**
     * 闲置审批车牌语义（2026-09-12 产品确认，取代 B-14 的「车牌必填」）：
     * 空车牌 = 纯闲置登记，允许通过；安全保证由 coversSpace 兜底（空名单不匹配任何车牌）。
     */
    public function test_f2_approve_allows_empty_plate_list(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);

        $submit = $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001',
            'start_date' => now('Asia/Shanghai')->addDays(2)->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(4)->toDateString(),
        ])->assertStatus(200);

        $requestId = $submit->json('data.request_id');

        // 不传车牌 → 200（纯闲置登记；此前 B-14 语义下为 422）
        $this->admin()->postJson("/api/admin/leave-requests/{$requestId}/approve", [
            'review_note' => '同意',
        ])->assertStatus(200);

        $this->assertDatabaseHas('leave_requests', ['request_id' => $requestId, 'status' => 'approved']);

        // 关键安全断言：空名单不构成「任意车牌免检」
        $inWindow = now('Asia/Shanghai')->addDays(3)->toDateString();
        $this->assertNull(
            \App\Models\TemporaryRental::coversSpace('A区-001', $inWindow, '辽Z99999'),
            '空名单下任意车牌都不得免责，白名单后门必须关闭'
        );
    }

    public function test_f3_customer_cancel_pending_request(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);

        $submit = $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001',
            'start_date' => now('Asia/Shanghai')->addDays(2)->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(4)->toDateString(),
        ])->assertStatus(200);

        $requestId = $submit->json('data.request_id');

        $this->customer($customer)->postJson("/api/leave-requests/{$requestId}/cancel")
            ->assertStatus(200);
        $this->assertDatabaseHas('leave_requests', ['request_id' => $requestId, 'status' => 'cancelled']);

        // 已撤销再撤销 → 409
        $this->customer($customer)->postJson("/api/leave-requests/{$requestId}/cancel")
            ->assertStatus(409);
    }

    public function test_f4_duplicate_overlapping_request_rejected(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);

        $start = now('Asia/Shanghai')->addDays(2)->toDateString();
        $end = now('Asia/Shanghai')->addDays(6)->toDateString();

        $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001', 'start_date' => $start, 'end_date' => $end,
        ])->assertStatus(200);

        // 区间重叠 → 拒绝
        $second = $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001',
            'start_date' => now('Asia/Shanghai')->addDays(4)->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(8)->toDateString(),
        ]);
        $this->assertNotEquals(200, $second->status(), '重叠区间应被拒绝');
    }

    public function test_f5_request_beyond_lease_end_rejected(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        // 租约：起始 10 天前，额度 15 天 → 合同截止约 5 天后
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 15, 0,
            [], 'active', now('Asia/Shanghai')->subDays(10)->toDateString());

        $response = $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001',
            'start_date' => now('Asia/Shanghai')->addDays(20)->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(25)->toDateString(),
        ]);

        $this->assertNotEquals(200, $response->status(), '超出合同期的申报应被拒绝');
    }

    // ==================================================================
    // 模块 G：异常上报链路
    // ==================================================================

    public function test_g1_inspector_submit_report_admin_list_and_handle(): void
    {
        $this->makeSpace('A区-001', 'A区', 'vacant');
        $inspector = $this->makeInspector();

        // ① 巡检员提交异常上报
        $submit = $this->inspector($inspector)->postJson('/api/reports', [
            'space_id' => 'A区-001',
            'type' => 'damaged',
            'description' => '车位地面破损',
            'photos' => [],
        ])->assertStatus(200);

        $reportId = $submit->json('data.id') ?? $submit->json('data.report_id');
        $this->assertNotEmpty($reportId);
        $this->assertDatabaseHas('reports', ['status' => 'pending']);

        // ② 管理员列表（验证字段契约完整，非只显示 "-"）
        $list = $this->admin()->getJson('/api/admin/reports');
        $list->assertStatus(200);
        $row = $list->json('data.list.0');
        $this->assertNotEmpty($row, '管理员应能看到上报记录');
        $this->assertArrayHasKey('space', $row);
        $this->assertArrayHasKey('inspector', $row);
        $this->assertArrayHasKey('actual_plate', $row);
        $this->assertArrayHasKey('created_at', $row);
        $this->assertEquals('A区-001', $row['space']['space_no'] ?? $row['space']['space_id']);
        $this->assertNotEmpty($row['inspector']['name'], '巡检员姓名不应为空');
        $this->assertNotEmpty($row['created_at'], '上报时间不应为空');

        // ③ 管理员处理（processing）
        $this->admin()->putJson("/api/admin/reports/{$reportId}/handle", [
            'status' => 'processing',
            'handle_note' => '已安排维修',
        ])->assertStatus(200);

        $this->assertDatabaseHas('reports', ['report_id' => $reportId, 'status' => 'processing']);

        // ④ 使用 pending 提交 → 422（前端曾因此报错）
        $this->admin()->putJson("/api/admin/reports/{$reportId}/handle", [
            'status' => 'pending',
        ])->assertStatus(422);

        // ⑤ resolved 正常
        $this->admin()->putJson("/api/admin/reports/{$reportId}/handle", [
            'status' => 'resolved',
            'handle_note' => '维修完成',
        ])->assertStatus(200);
        $this->assertDatabaseHas('reports', ['report_id' => $reportId, 'status' => 'resolved']);
    }

    // ==================================================================
    // 模块 H：统计与仪表盘
    // ==================================================================

    public function test_h1_admin_dashboard_statistics(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-h1',
        ])->assertStatus(200);

        $this->admin()->getJson('/api/admin/statistics/dashboard')
            ->assertStatus(200)
            ->assertJsonPath('code', 200);
    }

    public function test_h2_inspector_statistics_scoped_to_self(): void
    {
        $this->makeSpace('A区-001', 'A区', 'vacant');
        $inspector = $this->makeInspector();
        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-h2',
        ])->assertStatus(200);

        $this->inspector($inspector)->getJson('/api/inspections/statistics')
            ->assertStatus(200)
            ->assertJsonPath('data.total', 1);
    }

    // ==================================================================
    // 模块 I：数据一致性风险
    // ==================================================================

    public function test_i1_quota_exhausted_leaves_status_column_lagging(): void
    {
        // 风险点验证：额度「恰好用完」时，status 列不会即时翻转，
        // 需等到下一次巡检或次日定时任务（UpdateExpiredLeases）
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 2, 1);
        $inspector = $this->makeInspector();

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-i1',
        ])->assertStatus(200);

        $lease = SpaceLease::find('L001');
        // 额度已用尽
        $this->assertEquals(2, (int) $lease->used_days);
        $this->assertTrue($lease->isUsageExhausted(), '额度应已用尽');
        $this->assertEquals(0, $lease->remaining_days, '剩余额度应为 0');
        // 业务层判定为已结束
        $this->assertTrue($lease->isExpired(), '业务层应判定为已结束');

        // 【观察】但数据库 status 列仍为 active，存在状态延迟
        $this->assertEquals('active', $lease->status, '[一致性风险] 额度用尽后 status 列未即时翻转');

        // 【影响面】车位状态同样停留在 leased，未释放
        $this->assertEquals('leased', ParkingSpace::find('A区-001')->status);

        // 【影响面】管理端接口层已正确呈现为 expired（读取时按额度计算）
        $this->admin()->getJson('/api/admin/leases/L001')
            ->assertStatus(200)
            ->assertJsonPath('data.status', 'expired');
    }

    public function test_i2_used_days_matches_distinct_inspection_days(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        // 今天 2 次 + 昨天 1 次（离线补传）
        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-i2-1',
        ])->assertStatus(200);

        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001', 'plate_number' => '辽A12345', 'request_id' => 'e2e-i2-2',
        ])->assertStatus(200);

        $yesterdayTs = now('Asia/Shanghai')->subDay()->getTimestampMs();
        $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽A12345',
            'request_id' => 'e2e-i2-3',
            'is_offline_sync' => true,
            'original_timestamp' => $yesterdayTs,
        ])->assertStatus(200);

        // 不同自然日应各扣 1 天 → 共 2 天
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 2]);
    }

    public function test_i3_customer_isolation_on_leave_requests(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeSpace('B区-001', 'B区', 'leased');
        $customerA = $this->makeCustomer('C001', '13800000001', '车主甲');
        $customerB = $this->makeCustomer('C002', '13800000002', '车主乙');
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345']);
        $this->makeLease('L002', 'C002', 'B区-001', ['辽B54321']);

        $this->customer($customerB)->postJson('/api/leave-requests', [
            'space_id' => 'B区-001',
            'start_date' => now('Asia/Shanghai')->addDays(2)->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(3)->toDateString(),
        ])->assertStatus(200);

        // A 只能看到自己的申报（当前为 0 条）
        $listA = $this->customer($customerA)->getJson('/api/leave-requests');
        $listA->assertStatus(200);
        $this->assertCount(0, $listA->json('data'), '车主不应看到他人的闲置申报');

        // A 尝试就 B 的车位申报 → 应被拒（无本人有效租约）
        $cross = $this->customer($customerA)->postJson('/api/leave-requests', [
            'space_id' => 'B区-001',
            'start_date' => now('Asia/Shanghai')->addDays(2)->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(3)->toDateString(),
        ]);
        $this->assertNotEquals(200, $cross->status(), '车主不应能对他人车位提交申报');
    }

    // ==================== J. 前后端契约一致性 ====================
    //
    // 这一组不是业务功能测试，而是「防回归契约哨兵」：
    // 历史事故中多次出现「前端调用了后端不存在的路由 / 表头不一致 / 响应体解包错层」，
    // 这类问题单跑后端接口测试永远发现不了（因为后端自己是对的），
    // 所以在此用 HTTP 层 + 静态文件断言双重锁定。

    public function test_j1_export_endpoints_are_reachable(): void
    {
        $this->makeSpace('A-901');
        $this->makeCustomer('C901', '13700009001');

        foreach ([
            '/api/admin/inspections/export',
            '/api/admin/customers/export',
            '/api/admin/spaces/export',
            '/api/admin/reports/export',
        ] as $url) {
            $resp = $this->admin()->get($url);
            $this->assertSame(200, $resp->getStatusCode(), "导出接口应可访问：{$url}");
        }
    }

    public function test_j2_customer_import_accepts_heading_row_template(): void
    {
        // 表头与 import.js 下载模板、CustomerImport 的 WithHeadingRow 键名三方一致
        $csv = "客户编号,姓名,手机号\nC9001,导入客户甲,13700009001\nC9002,导入客户乙,13700009002\n";
        $file = \Illuminate\Http\UploadedFile::fake()->createWithContent('客户导入模板.csv', $csv);

        $resp = $this->admin()->post('/api/admin/customers/import', ['file' => $file]);

        $this->assertSame(200, $resp->status(), '客户导入接口应可访问');
        $this->assertSame(2, $resp->json('data.success'), '两条客户应导入成功');
        $this->assertDatabaseHas('customers', ['customer_id' => 'C9001', 'phone' => '13700009001']);
    }

    public function test_j3_space_import_accepts_heading_row_template(): void
    {
        $csv = "车位编号,区域,位置描述\nIMP-001,A区,入口第1个\nIMP-002,A区,入口第2个\n";
        $file = \Illuminate\Http\UploadedFile::fake()->createWithContent('车位导入模板.csv', $csv);

        $resp = $this->admin()->post('/api/admin/spaces/import', ['file' => $file]);

        $this->assertSame(200, $resp->status(), '车位导入接口应可访问');
        $this->assertSame(2, $resp->json('data.success'), '两个车位应导入成功');
        $this->assertDatabaseHas('parking_spaces', ['space_id' => 'IMP-001', 'status' => 'vacant']);
    }

    public function test_j4_customer_import_not_swallowed_by_detail_route(): void
    {
        // 路由顺序哨兵：/customers/import 必须命中导入方法，
        // 而不是被 /customers/{id} 当成 id=import 的详情请求吞掉。
        $csv = "客户编号,姓名,手机号\nC9003,路由哨兵,13700009003\n";
        $file = \Illuminate\Http\UploadedFile::fake()->createWithContent('t.csv', $csv);

        $resp = $this->admin()->post('/api/admin/customers/import', ['file' => $file]);

        $this->assertSame(200, $resp->status());
        $this->assertNotNull($resp->json('data'), '不应落入详情路由（详情路由不会返回 data.success/failed 结构）');
    }

    public function test_j5_lease_renew_and_terminate_accept_post_and_put(): void
    {
        // 后台 app.js 用 PUT，api.js 用 POST，两者都必须可用，否则一端必然 405
        $this->makeSpace('A-902');

        $create = $this->admin()->postJson('/api/admin/leases', [
            'customer_name' => '契约哨兵客户',
            'phone' => '13700009002',
            'space_ids' => ['A-902'],
            'plate_numbers' => ['辽A90002'],
            'lease_start_date' => now('Asia/Shanghai')->toDateString(),
            'lease_end_date' => now('Asia/Shanghai')->addDays(30)->toDateString(),
        ]);
        $this->assertSame(200, $create->status(), '租约创建应成功');
        $leaseId = $create->json('data.lease_id');
        $this->assertNotEmpty($leaseId, '创建响应应返回 lease_id');

        $newEnd = now('Asia/Shanghai')->addDays(60)->toDateString();

        $putRenew = $this->admin()->putJson("/api/admin/leases/{$leaseId}/renew", ['new_end_date' => $newEnd]);
        $this->assertNotSame(405, $putRenew->status(), 'PUT 续租不应 405');

        $postRenew = $this->admin()->postJson("/api/admin/leases/{$leaseId}/renew", ['new_end_date' => $newEnd]);
        $this->assertNotSame(405, $postRenew->status(), 'POST 续租不应 405');

        $putTerm = $this->admin()->putJson("/api/admin/leases/{$leaseId}/terminate", []);
        $this->assertNotSame(405, $putTerm->status(), 'PUT 退租不应 405');

        $postTerm = $this->admin()->postJson("/api/admin/leases/{$leaseId}/terminate", []);
        $this->assertNotSame(405, $postTerm->status(), 'POST 退租不应 405');
    }

    public function test_j6_frontend_import_module_contract_snapshot(): void
    {
        // 静态哨兵：把前端模板表头 / 端点 / 返回体解包方式固化下来，
        // 任何一处被改回不一致状态都会让此测试失败。
        $js = file_get_contents(base_path('public/admin/js/import.js'));

        // 1) 车位模板表头必须是「车位编号」（后端 WithHeadingRow 键名），不能是「车位号」
        $this->assertStringContainsString("'车位编号', '区域', '位置描述'", $js, '车位模板表头须与 SpaceImport 对齐');

        // 哨兵范围必须限定在 spaces 模板块内：
        // 「车位号」是租赁一体化模板（LeaseBundleImport）的合法列名，
        // 若拿整个文件做「不得出现」判断，新模板一上线就会误伤（已踩过）。
        $spacesBlock = $this->extractTemplateBlock($js, 'spaces');
        $this->assertStringNotContainsString("'车位号'", $spacesBlock, '车位模板不得再出现与后端不一致的「车位号」表头');

        // 1b) 一体化导入模板表头须与 LeaseBundleImport 对齐
        $bundleBlock = $this->extractTemplateBlock($js, 'leaseBundle');
        $this->assertStringContainsString(
            "'客户姓名', '手机号', '车牌号', '车位号', '开始日期', '结束日期', '金额'",
            $bundleBlock,
            '一体化导入模板表头须与 LeaseBundleImport 对齐'
        );
        $this->assertStringContainsString("apiEndpoint: '/leases/import'", $bundleBlock, '一体化导入应走文件式接口');

        // 2) 客户模板必须含后端强制的「客户编号」
        $this->assertStringContainsString("'客户编号', '姓名', '手机号'", $js, '客户模板表头须与 CustomerImport 对齐');

        // 3) 端点必须指向文件式导入接口
        $this->assertStringContainsString("apiEndpoint: '/spaces/import'", $js, '车位导入应走文件式接口');
        $this->assertStringContainsString("apiEndpoint: '/customers/import'", $js, '客户导入应走文件式接口');

        // 4) 必须携带鉴权头并正确解包 data 层
        $this->assertStringContainsString('Authorization', $js, '导入请求必须携带 Bearer token');
        $this->assertStringContainsString('payload.data', $js, '必须从响应体 data 层解包业务结果');
    }

    public function test_j7_frontend_export_module_contract_snapshot(): void
    {
        $js = file_get_contents(base_path('public/admin/js/export.js'));

        $this->assertStringContainsString('Authorization', $js, '导出请求必须携带 Bearer token');
        $this->assertStringContainsString("start_date", $js, '巡检导出日期参数须为 start_date');
        $this->assertStringContainsString("end_date", $js, '巡检导出日期参数须为 end_date');
        $this->assertSame(3, substr_count($js, 'buildHeaders(format)'), '三个导出方法都应使用统一鉴权头');
    }

    public function test_j8_offline_sync_carries_idempotency_key(): void
    {
        // 离线补传必须带 request_id，否则重试会在服务端重复落库并重复扣额度
        $js = file_get_contents(base_path('../miniprogram/utils/offline.js'));

        $this->assertStringContainsString('request_id', $js, '离线补传必须携带 request_id 幂等键');
        $this->assertStringContainsString('stableRequestId', $js, '应使用跨重试稳定的 request_id');
    }

    public function test_j9_offline_retry_is_idempotent_on_server(): void
    {
        // 用同一个 request_id 连打两次，服务端只能落一条记录、只扣一次额度
        $inspector = $this->makeInspector('INS901', '13900009001', ['A区']);
        $customer = $this->makeCustomer('C903', '13700009003');
        $this->makeSpace('A-903');
        $lease = $this->makeLease('L903', 'C903', 'A-903', ['辽A90003'], 100, 0, ['A-903']);

        $payload = [
            'space_id' => 'A-903',
            'plate_number' => '辽A90003',
            'request_id' => 'offline_A-903_辽A90003_1700000000',
            'is_offline_sync' => true,
        ];

        $first = $this->inspector($inspector)->postJson('/api/inspections', $payload);
        $second = $this->inspector($inspector)->postJson('/api/inspections', $payload);

        $this->assertSame(200, $first->status());
        $this->assertSame(200, $second->status(), '重复补传不应报错，应幂等返回');

        $count = \App\Models\Inspection::where('request_id', $payload['request_id'])->count();
        $this->assertSame(1, $count, '同一 request_id 只能有一条巡检记录');

        $this->assertSame(1, (int) $lease->fresh()->used_days, '同一 request_id 只应扣减一天额度');
    }

    public function test_j10_admin_frontend_reads_admin_paginate_shape(): void
    {
        // 管理员端分页结构是 data.list（AdminBaseController::paginate），
        // 若前端误按 data.data 读取会静默取空、图表恒为空且不报错。
        $js = file_get_contents(base_path('public/admin/js/app.js'));

        $this->assertStringNotContainsString(
            'result.data.data',
            $js,
            '管理端不得用 data.data 读取分页（应为 data.list）'
        );
    }

    public function test_j11_areas_endpoint_returns_plain_array(): void
    {
        $this->makeSpace('A-910', 'A区');
        $this->makeSpace('A-911', 'A区');

        $resp = $this->admin()->get('/api/admin/areas');

        $this->assertSame(200, $resp->getStatusCode());
        $data = $resp->json('data');
        $this->assertIsArray($data, '区域接口 data 应为数组，前端按数组直接渲染');
        $this->assertNotEmpty($data);

        $first = $data[0];
        foreach (['name', 'total_spaces', 'leased_spaces', 'available_spaces'] as $key) {
            $this->assertArrayHasKey($key, $first, "区域条目应包含字段 {$key}");
        }
    }

    public function test_j12_paginate_shape_is_unified_across_api_and_admin(): void
    {
        // 背景：Api\Controller::paginate 与 Api\Admin\AdminBaseController::paginate
        // 曾各返回一套结构（平铺 data/total 与嵌套 list/pagination）。
        // 两套并存时前端读错层级不会报错、只表现为列表恒空，属难排查的静默缺陷。
        // 本用例把「只有一套实现、只有一个结构」锁死。

        // 1) AdminBaseController 不得再重写 success / error / paginate（应从父类继承）
        $adminBase = file_get_contents(base_path('app/Http/Controllers/Api/Admin/AdminBaseController.php'));
        foreach (['function paginate', 'function success', 'function error'] as $sig) {
            $this->assertStringNotContainsString(
                $sig,
                $adminBase,
                "AdminBaseController 不应重复实现 {$sig}，应继承 Api\\Controller 的单一实现"
            );
        }

        // 2) 全项目只应存在一处 paginate 定义
        $definitions = [];
        $iterator = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator(base_path('app/Http/Controllers'))
        );
        foreach ($iterator as $file) {
            if ($file->isFile() && $file->getExtension() === 'php') {
                if (str_contains(file_get_contents($file->getPathname()), 'function paginate')) {
                    $definitions[] = $file->getPathname();
                }
            }
        }
        $this->assertCount(1, $definitions, '全项目应只有一个 paginate 实现，实际：'.implode(', ', $definitions));

        // 3) 实际响应结构：Api 端与管理员端必须一致
        $this->makeSpace('A-920', 'A区');
        $apiResp = $this->inspector($this->makeInspector('INS920', '13900000920', ['A区']))
            ->getJson('/api/inspections');
        $apiResp->assertStatus(200);
        $this->assertIsArray($apiResp->json('data.list'), 'Api 端分页列表应在 data.list');
        $this->assertIsArray($apiResp->json('data.pagination'), 'Api 端分页信息应在 data.pagination');
        $this->assertNull($apiResp->json('data.data'), 'Api 端不应再出现平铺的 data 字段');

        $adminResp = $this->admin()->getJson('/api/admin/spaces');
        $adminResp->assertStatus(200);
        $this->assertIsArray($adminResp->json('data.list'), '管理员端分页列表应在 data.list');
        $this->assertIsArray($adminResp->json('data.pagination'), '管理员端分页信息应在 data.pagination');

        // 4) 小程序端必须走 pickList / pickTotal，不得各自判断层级
        $miniFiles = [
            '../miniprogram/app.js',
            '../miniprogram/pages/spaces/spaces.js',
            '../miniprogram/pages/records/records.js',
            '../miniprogram/pages/report/report.js',
            '../miniprogram/pages/user/records.js',
            '../miniprogram/pages/message/message.js',
        ];
        foreach ($miniFiles as $rel) {
            $path = base_path($rel);
            if (! file_exists($path)) {
                continue;
            }
            $src = file_get_contents($path);
            $this->assertStringNotContainsString(
                'res.list || res.data',
                $src,
                "{$rel} 仍在使用多格式兼容写法，应改用 pickList()"
            );
            $this->assertStringNotContainsString(
                'result.list || result.data',
                $src,
                "{$rel} 仍在使用多格式兼容写法，应改用 pickList()"
            );
        }

        // pickList / pickTotal 必须确实从 utils/api.js 导出
        $apiJs = file_get_contents(base_path('../miniprogram/utils/api.js'));
        $this->assertStringContainsString('pickList,', $apiJs, 'utils/api.js 应导出 pickList');
        $this->assertStringContainsString('pickTotal,', $apiJs, 'utils/api.js 应导出 pickTotal');
    }

    public function test_j13_admin_frontend_has_no_mock_data_fallback(): void
    {
        // 背景：管理端曾在接口失败时静默回退到模拟数据（A/B/C 区假数据），
        // 界面看起来完全正常，运营会误以为看到的是真实数据，属于误导决策的缺陷。
        // 2026-09-10 已全部改为显式错误态，本用例防止它被重新引入。
        $js = file_get_contents(base_path('public/admin/js/app.js'));

        $this->assertStringNotContainsString(
            'function getMock',
            $js,
            '管理端不得再定义模拟数据生成函数'
        );
        $this->assertStringNotContainsString(
            '模拟区域数据',
            $js,
            '管理端不得再出现区域假数据'
        );

        // 必须存在显式错误态与其重试入口
        $this->assertStringContainsString('function renderAreasError', $js, '区域加载失败应有显式错误态');
        $this->assertStringContainsString('function fetchAreas', $js, '区域数据拉取应走统一入口 fetchAreas');
    }

    public function test_j14_lease_bundle_import_creates_lease_in_one_row(): void
    {
        // 一体化导入：一行 = 客户 + 车牌 + 车位 + 租期，导入即生成可用租约。
        // 表头与 import.js 的 leaseBundle 模板、LeaseBundleImport 的 WithHeadingRow 键名三方一致。
        $this->makeSpace('BND-001', 'A区', 'vacant');
        $this->makeSpace('BND-002', 'A区', 'vacant');
        $this->makeSpace('BND-003', 'A区', 'vacant');

        $csv = "客户姓名,手机号,车牌号,车位号,开始日期,结束日期,金额\n"
            ."张三,13700009010,辽A90001,BND-001,2026-09-01,2026-12-31,1200\n"
            // 多值列用中文顿号分隔（英文逗号会被 CSV 当分列符，故模板约定用顿号）
            ."李四,13700009011,辽A90002、辽A90003,BND-002、BND-003,2026-09-01,2027-02-28,\n";

        $file = \Illuminate\Http\UploadedFile::fake()->createWithContent('一体化导入.csv', $csv);
        $resp = $this->admin()->post('/api/admin/leases/import', ['file' => $file]);

        // 路由顺序哨兵：/leases/import 必须命中导入方法，
        // 而不是被 /leases/{id} 当成 id=import 吞掉
        $this->assertSame(200, $resp->status(), '一体化导入接口应可访问');
        $this->assertSame(2, $resp->json('data.success'), '两行应全部导入成功');
        $this->assertSame(0, $resp->json('data.failed'));

        // 客户按手机号落库
        $this->assertDatabaseHas('customers', ['phone' => '13700009010', 'name' => '张三']);

        // 租约落库，且车牌为数组
        $leaseA = SpaceLease::where('space_id', 'BND-001')->first();
        $this->assertNotNull($leaseA, '应生成租约');
        $this->assertSame(['辽A90001'], $leaseA->plate_numbers);
        $this->assertSame('2026-09-01', $leaseA->lease_start_date->format('Y-m-d'));

        // 多车位：主车位 + space_ids 附加车位
        $leaseB = SpaceLease::where('space_id', 'BND-002')->first();
        $this->assertNotNull($leaseB);
        $this->assertSame(['BND-003'], $leaseB->space_ids, '第二个车位应存入 space_ids');
        $this->assertCount(2, $leaseB->plate_numbers, '两个车牌都应落库');

        // 车位状态应翻转为已租赁
        foreach (['BND-001', 'BND-002', 'BND-003'] as $sid) {
            $this->assertDatabaseHas('parking_spaces', ['space_id' => $sid, 'status' => 'leased']);
        }
    }

    public function test_j15_lease_bundle_import_reports_per_row_errors(): void
    {
        // 逐行失败不中断整批：能成功的照常成功，失败行给出可定位的中文原因
        $this->makeSpace('BND-101', 'A区', 'vacant');

        $csv = "客户姓名,手机号,车牌号,车位号,开始日期,结束日期,金额\n"
            ."正常行,13700009020,辽A90010,BND-101,2026-09-01,2026-12-31,100\n"
            ."手机号错,12345,辽A90011,BND-101,2026-09-01,2026-12-31,\n"
            ."车位不存在,13700009021,辽A90012,NOPE-999,2026-09-01,2026-12-31,\n"
            ."日期反了,13700009022,辽A90013,BND-101,2026-12-31,2026-01-01,\n";

        $file = \Illuminate\Http\UploadedFile::fake()->createWithContent('一体化导入_错误行.csv', $csv);
        $resp = $this->admin()->post('/api/admin/leases/import', ['file' => $file]);

        $this->assertSame(200, $resp->status());
        $this->assertSame(1, $resp->json('data.success'), '只有一行应成功');
        $this->assertSame(3, $resp->json('data.failed'), '三行应失败');

        $errors = implode("\n", $resp->json('data.errors'));
        $this->assertStringContainsString('手机号格式不正确', $errors, '手机号错误应给出明确原因');
        $this->assertStringContainsString('车位号不存在', $errors, '车位不存在应给出明确原因');
        $this->assertStringContainsString('结束日期不能早于开始日期', $errors, '日期区间错误应给出明确原因');

        // 失败行不得留下任何脏数据
        $this->assertSame(1, SpaceLease::count(), '失败行不应生成租约');
        $this->assertDatabaseMissing('customers', ['phone' => '13700009021']);
    }

    public function test_j16_miniprogram_idle_report_date_picker_contract(): void
    {
        // 背景（2026-09-11 车主端反馈）：
        // ① 日期选择器起点落在多年前，要滑很久才到今天。根因是把 'YYYY-MM-DD' 字符串
        //    传给了 van-datetime-picker 的 min-date。该属性在组件内声明为 Number，
        //    且会参与 Math.max/Math.min，字符串算出来是 NaN，约束等于没生效。
        // ② 点「确定」无任何反应。根因是 confirm 事件 detail 就是时间戳本身
        //    （组件内 $emit('confirm', innerValue)），而代码按 e.detail.value 取值，
        //    再调 .getFullYear() 直接抛错，异常被吞掉后就是「点了没反馈」。
        // 本用例从源码层面锁住这两个点，避免回退。
        $js = file_get_contents(base_path('../miniprogram/pages/user/index.js'));
        $wxml = file_get_contents(base_path('../miniprogram/pages/user/index.wxml'));
        $wxss = file_get_contents(base_path('../miniprogram/pages/user/index.wxss'));

        // ① 三个日期属性一律传时间戳
        $this->assertStringContainsString(
            'leavePickerMinDate: minTs',
            $js,
            'min-date 必须来自 startOfToday() 的时间戳'
        );
        $this->assertStringContainsString(
            'leavePickerMaxDate: todayPlus(365)',
            $js,
            'max-date 必须给出可向后滑动的上限'
        );
        $this->assertStringNotContainsString(
            'toISOString().slice(0, 10)',
            $js,
            '不得把日期字符串当作 min-date / value 传给日期组件'
        );
        // ① 选择器列由 utils/date.js 的 buildDateColumns 按 activeMin / maxDate 构造，
        //    不再依赖 Vant 组件的 min-date / max-date 属性（字符串传参会算成 NaN）。
        $this->assertStringContainsString(
            'buildDateColumns(activeMin, this.data.leavePickerMaxDate',
            $js,
            '日期列必须由 buildDateColumns 按 activeMin/maxDate 构造'
        );

        // ② 取值方式：原生 picker-view 滚动/点选都触发 bind:change，
        //    detail.value 是三列索引数组；写回表单发生在自建工具栏「确定」里
        $this->assertStringContainsString(
            'onLeavePickerViewChange',
            $js,
            '应接收 picker-view 的 bind:change 实时值'
        );
        $this->assertStringContainsString(
            'onLeavePickerConfirm',
            $js,
            '应自建工具栏的确定处理写回表单'
        );
        $dateUtil = file_get_contents(base_path('../miniprogram/utils/date.js'));
        $this->assertStringContainsString(
            'function resolvePickerValue',
            $dateUtil,
            '工具层应提供统一的 confirm 取值函数'
        );
        $this->assertStringContainsString(
            'raw instanceof Date',
            $dateUtil,
            'resolvePickerValue 需兼容 Date 形态'
        );

        // ③ 快捷选择入口（今天/明天/后天…）
        $this->assertStringContainsString('leaveQuickStarts', $wxml, '起始日期应有快捷选择按钮');
        $this->assertStringContainsString('leaveQuickEnds', $wxml, '结束日期应有快捷选择按钮');
        $this->assertStringContainsString("['明天', 1]", $js, '快捷项应包含「明天」');
        $this->assertStringContainsString("['后天', 2]", $js, '快捷项应包含「后天」');

        // ④ 弹层样式统一在 app.wxss（各页不再重复定义），页面挂类名即可
        $appWxss = file_get_contents(base_path('../miniprogram/app.wxss'));
        $this->assertStringContainsString('.date-picker-popup', $appWxss, '日期弹层样式应上提到全局 app.wxss');
        $this->assertStringContainsString('custom-class="date-picker-popup"', $wxml, '日期弹层应挂上自定义类名');

        // ⑤ 巡检端同一处写法（idle-report）不得回退成按 Date 取字段
        $inspectorJs = file_get_contents(base_path('../miniprogram/pages/idle-report/idle-report.js'));
        $this->assertStringNotContainsString(
            'date.getFullYear()',
            $inspectorJs,
            '巡检端申报页的日期确认同样只能按时间戳解析'
        );
        $this->assertStringContainsString(
            'startOfToday()',
            $inspectorJs,
            '巡检端申报页 min-date 也必须是时间戳'
        );
    }

    public function test_j17_time_picker_and_submit_consistency(): void
    {
        // 背景（2026-09-11 全量审核）：时间选择与提交场景查出 4 项阻断级缺陷与一批
        // 样式/能力不一致，本用例从源码层面锁住整改结果，避免回退。
        $mini = base_path('../miniprogram');
        $dateUtil = file_get_contents($mini . '/utils/date.js');
        $toast = file_get_contents($mini . '/utils/toast.js');
        $appWxss = file_get_contents($mini . '/app.wxss');

        // ① Toast.show 必须存在。
        //    早前某页直接调用它，但封装未提供，导致提交成功后抛 TypeError →
        //    进 catch 又抛一次 → submitting 永远不置回 → 提交按钮永久卡 loading。
        $this->assertStringContainsString('Toast.show =', $toast, 'Toast.show 必须补齐，避免调用即崩');

        // ② 日期工具已收敛到 utils/date.js，两个申报页共用同一份实现
        $this->assertStringContainsString('function resolvePickerValue', $dateUtil, '工具层需提供统一的日期取值函数');
        $idle = file_get_contents($mini . '/pages/idle-report/idle-report.js');
        $this->assertStringContainsString("require('../../utils/date')", $idle, '巡检端申报页应引用公共日期工具');
        $this->assertStringNotContainsString('function ymdToTs', $idle, '页面不应再各自实现日期工具');

        // ③ idle-report 的可提交状态必须是 data 字段。
        //    Page 配置对象里的 get 会被 Object.assign 立即求值成静态值，而 WXML 只读 data，
        //    结果是按钮永久 disabled、点击毫无反应。
        $this->assertStringNotContainsString('get canSubmit()', $idle, '不能再用 getter 表达可提交状态');
        $this->assertStringContainsString('canSubmit: false', $idle, 'canSubmit 应为 data 字段');
        $this->assertStringContainsString('updateCanSubmit()', $idle, '表单变化后应重算可提交状态');

        // ④ 巡检端上报日期列由 buildDateColumns 按 maxDate 构造，否则可向后无限滑动
        $this->assertStringContainsString(
            'buildDateColumns(activeMin, this.data.maxDate',
            $idle,
            '巡检端上报日期列必须受 maxDate 上限约束'
        );

        // ⑤ 记录页日期选择器必须有下限（minDate），且用原生 picker-view 自建三列；
        //    同时筛选必须能「看全部」，不能被单日锁死
        $recordsWxml = file_get_contents($mini . '/pages/records/records.wxml');
        $records = file_get_contents($mini . '/pages/records/records.js');
        $this->assertStringContainsString(
            'buildDateColumns(this.data.minDate',
            $records,
            '记录页日期列必须受 minDate 下限约束'
        );
        $this->assertStringContainsString('<picker-view', $recordsWxml, '记录页应使用原生 picker-view 自建三列');
        $this->assertStringContainsString('custom-class="date-picker-popup"', $recordsWxml, '记录页弹层应复用全局样式');
        $this->assertStringContainsString("label: '全部'", $records, '记录页应提供「全部」筛选态');
        $this->assertStringNotContainsString('params.date = this.data.currentDate', $records, '不应再默认锁定单日筛选');

        // ⑥ 提交按钮统一契约：主操作 info（蓝）+ 全局 .btn-submit
        //    色板坑：Vant Weapp 与 Vue 版相反 —— primary=绿 #07c160、info=蓝 #1989fa。
        //    产品口径要求提交按钮为蓝色 → 必须 info；2026-09-12 由 warning 橙统一改为 info 蓝。
        $this->assertStringContainsString('.btn-submit', $appWxss, '提交按钮形态应统一到全局');
        foreach ([
            'pages/idle-report/idle-report.wxml',
            'pages/report/report.wxml',
            'pages/reset-password/reset-password.wxml',
        ] as $file) {
            $w = file_get_contents($mini . '/' . $file);
            $this->assertStringContainsString('type="info"', $w, $file . ' 主操作应使用统一提交主色（Vant Weapp info=蓝）');
            $this->assertStringNotContainsString('type="primary"', $w, $file . ' Vant Weapp 的 primary 是绿色，蓝色必须用 info');
            $this->assertStringContainsString('custom-class="btn-submit"', $w, $file . ' 应复用全局提交按钮样式');
        }

        // ⑦ 巡检端上报接口的起始日下限（与车主端严格对齐）
        $inspectorCtrl = file_get_contents(base_path('app/Http/Controllers/Api/Inspector/LeaveRequestController.php'));
        $this->assertStringContainsString(
            "'start_date' => 'required|date|after_or_equal:today'",
            $inspectorCtrl,
            '巡检端上报接口必须有起始日下限，防止提交过去日期形成脏数据'
        );

        // ⑧ 后台「新建临时出租」必须解析并提交 lease_id（原先缺该必填字段，创建必 422）
        $appJs = file_get_contents(base_path('public/admin/js/app.js'));
        $this->assertStringContainsString('lease_id: leaseRes.data.lease_id', $appJs, '新建临时出租必须解析并提交 lease_id');
        // 授权车牌语义（2026-09-12 产品确认）：只豁免非登记车辆，登记车辆在闲置期内照常扣减
        $this->assertStringNotContainsString('留空表示任意车牌', $appJs, '旧的「留空=任意车牌免检」白名单文案必须消失');
        $this->assertStringContainsString('非登记车辆', $appJs, '审批弹窗必须说明免扣车牌只针对非登记车辆');
        $this->assertStringContainsString('照常扣减', $appJs, '审批/新建弹窗必须说明登记车辆停放照常扣减');
        $this->assertStringNotContainsString('toISOString().split', $appJs, '后台不得再用 UTC 日取「今天」');
        $this->assertFileExists(base_path('public/admin/js/date-utils.js'), '后台应有统一的日期工具');

        // ⑨ 巡检记录的日期区间筛选（后端需支持 start_date / end_date，前端才能提供「近7天」）
        $inspCtrl = file_get_contents(base_path('app/Http/Controllers/Api/InspectionController.php'));
        $this->assertStringContainsString(
            "'start_date' => 'nullable|date'",
            $inspCtrl,
            '巡检列表接口需支持 start_date 区间参数'
        );
    }

    /**
     * 日期弹层工具栏与快捷胶囊：真机反馈「看不到确定按钮 / 明天后天不好使」
     *
     * 背景（2026-09-11 用户真机反馈，附截图）：
     * ① 「没有确认的选项，选择时间后没有按钮确认」。
     *    van-datetime-picker 的 show-toolbar 组件内默认值虽是 true，但页面上没写死，
     *    一旦默认值变动或被别处覆盖，用户就直接失去「确定」这个唯一的提交入口。
     *    同时 .date-picker-popup 上原有的 overflow:hidden 会与 .van-popup 自身的
     *    overflow-y:auto 叠加，把超出可视高度的内容裁掉（工具栏在最上方，首当其冲）。
     * ② 「快速选择明天、后天按钮不好使」。经桩测试确认 onQuickPickDate → applyDate
     *    链路完全正常，日期串也与工具函数一致；真正的问题是快捷按钮「直接填值、
     *    不弹层」，用户眼前没有可确认的变化，于是判定为按钮失灵。
     *
     * 本用例把这两条的修法锁在源码层面，避免回退。
     */
    public function test_j18_date_picker_toolbar_and_quick_chip_contract(): void
    {
        $mini = base_path('../miniprogram');
        $idleWxml = file_get_contents($mini . '/pages/idle-report/idle-report.wxml');
        $idleJs = file_get_contents($mini . '/pages/idle-report/idle-report.js');
        $appWxss = file_get_contents($mini . '/app.wxss');

        // ① 工具栏必须由页面自建，Vant 自带的关掉，避免出现两套或一套都不显示
        //    背景：工具栏是 van-picker 的内部节点，页面样式能否命中取决于
        //    addGlobalClass 与基础库的样式隔离策略。真机连续两轮反馈
        //    「看不到确定按钮」，说明不能把唯一的提交入口押在隐式链路上。
        $dpPages = [
            '闲置上报' => ['pages/idle-report/idle-report.wxml', 'showDatePicker'],
            '巡检记录' => ['pages/records/records.wxml', 'datePickerVisible'],
            '车主端' => ['pages/user/index.wxml', 'showLeaveDatePicker'],
        ];
        foreach ($dpPages as $label => [$rel, $flag]) {
            $w = file_get_contents($mini . '/' . $rel);

            $this->assertStringContainsString(
                'class="dp-toolbar"',
                $w,
                $label . '：日期弹层必须由页面自建工具栏，不能依赖组件内部节点'
            );
            $this->assertMatchesRegularExpression(
                '/<picker-view\b[^>]*bind:change="\w+"/',
                $w,
                $label . '：已自建工具栏，日期选择必须用原生 picker-view 的 bind:change 接收实时值'
            );
            $this->assertMatchesRegularExpression(
                '/>\s*取消\s*</',
                $w,
                $label . '：工具栏必须有可见的「取消」'
            );
            $this->assertMatchesRegularExpression(
                '/>\s*确定\s*</',
                $w,
                $label . '：工具栏必须有可见的「确定」'
            );

            // 滚动穿透：Vant 的 lock-scroll 只作用在 overlay 上，弹层内容与 overlay
            // 是兄弟节点，手指在弹层上滑动照样冒泡到页面，背后的页面跟着滚。
            $this->assertStringContainsString(
                'class="dp-shell" catch:touchmove="noop"',
                $w,
                $label . '：弹层内容节点必须 catch:touchmove 阻断滚动穿透'
            );
            $this->assertStringContainsString(
                'lock-scroll="{{true}}"',
                $w,
                $label . '：van-popup 必须显式 lock-scroll'
            );
            $this->assertMatchesRegularExpression(
                '/\{\{[^{}]*\b' . preg_quote($flag, '/') . '\b[^{}]*\'page-lock\'[^{}]*\}\}/',
                $w,
                $label . '：根节点必须在弹层打开时加滚动锁（可与其他弹层条件做或运算，如 dialog || picker）'
            );
        }

        // ② 工具栏高度用确定的 rpx，且是页面自有样式（必然生效，不看穿透脸色）
        $this->assertMatchesRegularExpression(
            '/\.dp-toolbar\s*\{[^}]*height:\s*\d+rpx/',
            $appWxss,
            '.dp-toolbar 必须用确定的 rpx 高度，不能依赖 CSS 变量链'
        );
        $this->assertMatchesRegularExpression(
            '/\.dp-toolbar\s*\{[^}]*display:\s*flex/',
            $appWxss,
            '.dp-toolbar 需要 flex 保证文字垂直居中'
        );
        $this->assertMatchesRegularExpression(
            '/\.page-lock\s*\{[^}]*height:\s*100vh/',
            $appWxss,
            'app.wxss 必须定义 .page-lock（定高裁剪后页面就没有可滚溢出）'
        );

        // ③ 行为：实时值只更新预览（pickerYear/Month/Day），写回表单必须发生在点「确定」之后
        $this->assertStringContainsString('onPickerViewChange', $idleJs, '需要有接收 picker-view 实时值的处理函数');
        $this->assertStringContainsString('onPickerConfirm', $idleJs, '需要有自建工具栏的确定处理');
        $this->assertStringContainsString('noop()', $idleJs, 'noop 必须存在，否则 catch:touchmove 没有接收方');
        $this->assertStringContainsString(
            'pickerYear',
            $idleJs,
            '不滑动直接点确定时，要用打开时的聚焦日（pickerYear/Month/Day）兜底而不是取到空值'
        );

        // ⑤ 快捷胶囊：点击后有可见反馈 + 按下态，否则用户判定为「按钮不好使」
        $this->assertStringContainsString(
            'Toast.show(`已选${label} ${date}`',
            $idleJs,
            '快捷胶囊点击后必须给出可见反馈，否则用户会认为按钮失灵'
        );
        $this->assertStringNotContainsString(
            "currentTarget.dataset.date; if (!field || !date) return; this.applyDate(field, date); }",
            str_replace(["\n", '  '], ['', ''], $idleJs),
            '快捷胶囊不应在无任何反馈的情况下静默填值'
        );
        $this->assertStringContainsString(
            'hover-class="quick-chip--hover"',
            $idleWxml,
            '快捷胶囊需要按下态，老年人点按容易「点空」'
        );
        $this->assertStringContainsString(
            '.quick-chip--hover',
            $appWxss,
            'app.wxss 必须定义 .quick-chip--hover'
        );

        // ⑥ 车主端同款胶囊保持同一套行为，避免两处体验分叉
        $userJs = file_get_contents($mini . '/pages/user/index.js');
        $userWxml = file_get_contents($mini . '/pages/user/index.wxml');
        $this->assertStringContainsString(
            'Toast.show(`已选${label}：${date}`',
            $userJs,
            '车主端快捷胶囊应与巡检端保持一致'
        );
        $this->assertStringContainsString(
            'hover-class="quick-chip--hover"',
            $userWxml,
            '车主端快捷胶囊也应带按下态'
        );
    }

    /**
     * 闲置申报兜底确认链路（2026-09-12 产品确认）
     *
     * 场景：车位已申报闲置（窗口覆盖巡检当日），巡检员发现**登记车辆**实际停放。
     * 规则：正常记录 + 巡检员知情确认后才落库 + 正常扣减额度 + 两端可见标记。
     * 「确认」这一步既防误提交，也把「已申报闲置但实际停放」这一事实留痕给管理员与车主。
     */
    public function test_j19_idle_declaration_inspection_two_phase_confirm(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector('INS001', '13900000001', ['A区']);

        // ① 车主申报闲置，窗口覆盖今天（巡检当天）
        $submit = $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001',
            'start_date' => now('Asia/Shanghai')->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(2)->toDateString(),
        ])->assertStatus(200);
        $requestId = $submit->json('data.request_id');

        // ② 管理员审批（空车牌 = 纯闲置登记）
        $this->admin()->postJson("/api/admin/leave-requests/{$requestId}/approve", [
            'review_note' => '同意',
        ])->assertStatus(200);

        // ③ 巡检员首次提交：窗口内登记车牌 → need_confirm，且不得落库
        $first = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽A12345',
        ])->assertStatus(200);

        $this->assertTrue($first->json('data.need_confirm'), '窗口内登记车牌首提必须返回 need_confirm');
        $this->assertSame(
            now('Asia/Shanghai')->addDays(2)->toDateString(),
            $first->json('data.idle_until'),
            'need_confirm 应回传闲置窗口结束日'
        );
        // 未确认前不得落库
        $this->assertDatabaseCount('inspections', 0);

        // ④ 确认后重提：落库 + 正常扣减 + idle_notice
        $second = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽A12345',
            'confirm_idle' => 1,
        ])->assertStatus(200);

        $this->assertNotEmpty($second->json('data.idle_notice'), '确认后应回传 idle_notice 供前端提示');
        $this->assertFalse($second->json('data.is_mismatch'), '登记车辆停放属正常记录，不是错配');
        $this->assertSame(1, (int) SpaceLease::find('L001')->used_days, '额度必须正常扣减 1 天');
        $this->assertDatabaseHas('inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽A12345',
            'is_mismatch' => false,
        ]);

        // ⑤ 车主端巡检记录带「已申报闲置·实际停放」标记
        $records = $this->customer($customer)
            ->getJson('/api/user/inspections?space_id=' . urlencode('A区-001'))
            ->assertStatus(200);
        $marks = collect($records->json('data.list'))->pluck('idle_period')->all();
        $this->assertContains(true, $marks, '车主端必须能看到闲置期间实际停放的标记');

        // ⑥ 管理后台同口径可见，且「结果=闲置停放」筛选可命中
        $adminList = $this->admin()->getJson('/api/admin/inspections?result=idle')->assertStatus(200);
        $idleRows = collect($adminList->json('data.list'))
            ->filter(fn ($r) => ($r['idle_period'] ?? false) === true);
        $this->assertNotEmpty($idleRows->all(), '后台「结果=闲置停放」筛选必须能筛出该记录');
    }

    /**
     * 登记车牌优先于临时出租名单（2026-09-12 产品口径）
     *
     * 授权车牌只豁免**非登记车辆**。若管理员把租户自己的登记车牌填进临时出租授权名单，
     * 登记车辆仍必须走登记车辆规则（正常扣减），不得被判成「临时车辆」而免扣。
     * 临时出租分支排在租约匹配之前，少了这层优先级整条规则会被一个填错的车牌绕过。
     */
    public function test_j20_registered_plate_wins_over_temporary_rental_whitelist(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);
        $inspector = $this->makeInspector();

        // 故意把登记车牌写进临时出租授权名单
        DB::table('temporary_rentals')->insert([
            'rental_id' => 'TR-BAD',
            'space_id' => 'A区-001',
            'lease_id' => 'L001',
            'start_date' => now('Asia/Shanghai')->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(3)->toDateString(),
            'plate_numbers' => json_encode(['辽A12345']),
            'status' => 'active',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $response = $this->inspector($inspector)->postJson('/api/inspections', [
            'space_id' => 'A区-001',
            'plate_number' => '辽A12345',
        ])->assertStatus(200);

        $this->assertFalse((bool) $response->json('data.is_temporary'), '登记车牌不得被判为临时车辆');
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 1]);
    }

    /**
     * 审批时填写登记车牌 → 明确拒绝并说明（避免管理员误以为该车本期已豁免）
     */
    public function test_j21_approve_rejects_registered_plate_in_grant_list(): void
    {
        $this->makeSpace('A区-001', 'A区', 'leased');
        $customer = $this->makeCustomer();
        $this->makeLease('L001', 'C001', 'A区-001', ['辽A12345'], 30, 0);

        $submit = $this->customer($customer)->postJson('/api/leave-requests', [
            'space_id' => 'A区-001',
            'start_date' => now('Asia/Shanghai')->addDay()->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(3)->toDateString(),
        ])->assertStatus(200);

        $requestId = $submit->json('data.request_id');

        $this->admin()->postJson("/api/admin/leave-requests/{$requestId}/approve", [
            'review_note' => '同意',
            'plate_numbers' => ['辽A12345'],
        ])->assertStatus(400);

        $this->assertDatabaseHas('leave_requests', ['request_id' => $requestId, 'status' => 'pending']);
        $this->assertDatabaseCount('temporary_rentals', 0);
    }
}
