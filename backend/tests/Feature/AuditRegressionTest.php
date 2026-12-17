<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Models\Inspector;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Support\TokenResolver;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * 第一轮系统审计修复回归测试
 *
 * 覆盖：B-01/02/03（巡检原子化+幂等）、B-04（租约全域去重口径）、
 * B-07（分配范围校验）、B-09（update 防判死）、B-11（terminate 状态语义）、
 * B-13（审批 CAS）＋ 闲置审批车牌语义（2026-09-12 起：空名单=纯闲置登记，
 * 安全保证下沉到 TemporaryRental::coversSpace）、B-06（token 过期）
 */
class AuditRegressionTest extends TestCase
{
    use RefreshDatabase;

    private Inspector $inspector;

    private string $inspectorToken;

    protected function setUp(): void
    {
        parent::setUp();

        // 默认已分配「A区」的巡检员（未分配场景在具体用例中显式覆盖）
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

    // ==================== 工具方法 ====================

    private function createSpace(string $id, string $area = 'A区', string $status = 'leased'): ParkingSpace
    {
        return ParkingSpace::create([
            'space_id' => $id,
            'area' => $area,
            'status' => $status,
        ]);
    }

    private function createLease(array $overrides = []): SpaceLease
    {
        DB::table('customers')->insert([
            'customer_id' => 'C001',
            'name' => '测试客户',
            'phone' => '13800000001',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return SpaceLease::create(array_merge([
            'lease_id' => 'L001',
            'space_id' => 'S-001',
            'space_ids' => [],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A11111'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'total_days' => 5,
            'used_days' => 0,
            'status' => 'active',
        ], $overrides));
    }

    private function postInspection(string $spaceId, array $extra = [])
    {
        return $this->withHeader('Authorization', 'Bearer ' . $this->inspectorToken)
            ->postJson('/api/inspections', array_merge([
                'space_id' => $spaceId,
                'plate_number' => '辽A11111',
                'photo_url' => 'http://test/inspections/p1.jpg',
                'request_id' => 'req-' . uniqid(),
            ], $extra));
    }

    private ?string $adminToken = null;

    private function adminAuth()
    {
        if ($this->adminToken === null) {
            DB::table('admins')->insert([
                'username' => 'admin_test',
                'password_hash' => bcrypt('secret123'),
                'role' => 0,
                'status' => 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $admin = Admin::where('username', 'admin_test')->first();
            $this->adminToken = TokenResolver::issue($admin, 'admin-token', ['admin']);
        }

        return $this->withHeader('Authorization', 'Bearer ' . $this->adminToken);
    }

    // ==================== B-01/02/03: 巡检提交原子化 + 幂等 ====================

    public function test_same_request_id_is_idempotent_and_deducts_once(): void
    {
        $this->createSpace('S-001');
        $this->createLease();

        $response1 = $this->postInspection('S-001', ['request_id' => 'fixed-req-1']);
        $response1->assertStatus(200);
        $this->assertFalse((bool) $response1->json('data.duplicate'));

        // 同一 request_id 重复提交（模拟网络重试）：幂等返回，不再落库、不再扣减
        $response2 = $this->postInspection('S-001', ['request_id' => 'fixed-req-1']);
        $response2->assertStatus(200);
        $this->assertTrue((bool) $response2->json('data.duplicate'));

        $this->assertDatabaseCount('inspections', 1);
        $this->assertDatabaseHas('space_leases', [
            'lease_id' => 'L001',
            'used_days' => 1,
        ]);
    }

    public function test_dedupe_is_lease_scope_not_space_scope(): void
    {
        // B-04 口径回归：同一租约含 2 个车位，同日两个车位各拍一次，只扣 1 天
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        $this->createLease(['space_ids' => ['S-002']]);

        $this->postInspection('S-001', ['request_id' => 'req-a']);
        $this->postInspection('S-002', ['request_id' => 'req-b']);

        $this->assertDatabaseCount('inspections', 2);
        $this->assertDatabaseHas('space_leases', [
            'lease_id' => 'L001',
            'used_days' => 1, // 而非 2
        ]);
    }

    public function test_quota_exhaustion_flips_status_and_flags_mismatch(): void
    {
        // B-15 回归：额度已耗尽的租约，巡检应即时翻 expired 并标记错配
        $this->createSpace('S-001');
        $this->createLease(['total_days' => 1, 'used_days' => 1]);

        $response = $this->postInspection('S-001', ['request_id' => 'req-x']);

        $response->assertStatus(200);
        $this->assertTrue((bool) $response->json('data.is_mismatch'));
        $this->assertDatabaseHas('space_leases', [
            'lease_id' => 'L001',
            'status' => 'expired',
            'used_days' => 1, // 不再继续扣减
        ]);
    }

    public function test_second_inspection_same_day_does_not_double_deduct(): void
    {
        $this->createSpace('S-001');
        $this->createLease();

        $this->postInspection('S-001', ['request_id' => 'req-1']);
        $this->postInspection('S-001', ['request_id' => 'req-2']);

        $this->assertDatabaseHas('space_leases', [
            'lease_id' => 'L001',
            'used_days' => 1,
        ]);
        $this->assertDatabaseCount('inspections', 2);
    }

    public function test_unknown_plate_creates_mismatch_without_deduction(): void
    {
        // 错配分支回归：陌生车牌 → 标记错配、不扣额度、不报 500
        $this->createSpace('S-001');
        $this->createLease();

        $response = $this->withHeader('Authorization', 'Bearer ' . $this->inspectorToken)
            ->postJson('/api/inspections', [
                'space_id' => 'S-001',
                'plate_number' => '辽Z99999',
                'photo_url' => 'http://test/inspections/p2.jpg',
                'request_id' => 'req-mismatch',
            ]);

        $response->assertStatus(200);
        $this->assertTrue((bool) $response->json('data.is_mismatch'));
        $this->assertDatabaseHas('space_leases', [
            'lease_id' => 'L001',
            'used_days' => 0,
        ]);
        $this->assertDatabaseCount('inspections', 1);
    }

    // ==================== B-07: 分配范围校验 ====================

    public function test_inspector_cannot_inspect_unassigned_space(): void
    {
        $this->createSpace('S-001');
        $this->createLease();

        // 显式清空分配范围
        $this->inspector->update(['assigned_areas' => [], 'assigned_spaces' => []]);

        // 巡检员没有任何分配范围，未分配车位禁止打卡
        $response = $this->postInspection('S-001');
        $response->assertStatus(403);
        $this->assertDatabaseCount('inspections', 0);
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 0]);
    }

    public function test_inspector_can_inspect_assigned_space(): void
    {
        $this->createSpace('S-001');
        $this->createLease();

        // setUp 已分配 A区，直接打卡应成功
        $response = $this->postInspection('S-001');
        $response->assertStatus(200);
        $this->assertDatabaseHas('space_leases', ['lease_id' => 'L001', 'used_days' => 1]);
    }

    // ==================== B-09: update 防判死 ====================

    public function test_lease_update_rejects_total_days_below_used(): void
    {
        $this->createSpace('S-001');
        $lease = $this->createLease(['used_days' => 5, 'total_days' => 30]);

        $response = $this->adminAuth()->putJson("/api/admin/leases/{$lease->lease_id}", [
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'lease_end_date' => now('Asia/Shanghai')->subDays(9)->toDateString(), // 总 1 天 < 已用 5 天
        ]);

        $response->assertStatus(400);
        $this->assertDatabaseHas('space_leases', [
            'lease_id' => 'L001',
            'total_days' => 30,
            'status' => 'active',
        ]);
    }

    // ==================== B-11: terminate 状态语义 ====================

    public function test_terminate_sets_terminated_and_rejects_repeat(): void
    {
        $this->createSpace('S-001');
        $lease = $this->createLease(['used_days' => 2]);

        $response = $this->adminAuth()->postJson("/api/admin/leases/{$lease->lease_id}/terminate");
        $response->assertStatus(200);
        $this->assertSame('terminated', $response->json('data.status'));
        $this->assertDatabaseHas('space_leases', [
            'lease_id' => 'L001',
            'status' => 'terminated',
            'used_days' => 2, // 额度消耗快照保留
        ]);

        // 车位释放
        $this->assertDatabaseHas('parking_spaces', ['space_id' => 'S-001', 'status' => 'vacant']);

        // 重复退租被拒绝
        $again = $this->adminAuth()->postJson("/api/admin/leases/{$lease->lease_id}/terminate");
        $again->assertStatus(400);
    }

    // ==================== B-13/14: 审批 CAS + 车牌必填 ====================

    private function createLeaveRequest(): void
    {
        DB::table('leave_requests')->insert([
            'request_id' => 'R001',
            'customer_id' => 'C001',
            'space_id' => 'S-001',
            'lease_id' => 'L001',
            'start_date' => now('Asia/Shanghai')->addDay()->toDateString(),
            'end_date' => now('Asia/Shanghai')->addDays(2)->toDateString(),
            'status' => 'pending',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * 闲置审批车牌语义（2026-09-12 产品确认，取代 B-14 的「车牌必填」）
     *
     * 新口径：授权车牌只用于登记**非登记车辆的临时使用人**免扣，允许为空
     * （纯闲置登记）。登记车辆在闲置窗口内停放照常扣减，巡检端提交时会收到
     * 「已申报闲置但实际停放」的两段式确认。
     *
     * 但 B-14 的安全意图必须继续成立：空名单绝不能退化成「任意车牌免检」。
     * 该保证已从「入参必填」下沉到 models\TemporaryRental::coversSpace——
     * 空名单直接返回 null，本用例把这条锁死。
     */
    public function test_leave_approve_allows_empty_plate_list_without_whitelist_bypass(): void
    {
        $this->createSpace('S-001');
        $this->createLease();
        $this->createLeaveRequest();

        // 不传车牌 → 允许（纯闲置登记）
        $response = $this->adminAuth()->postJson('/api/admin/leave-requests/R001/approve', [
            'review_note' => '同意',
        ]);
        $response->assertStatus(200);

        $this->assertDatabaseHas('leave_requests', ['request_id' => 'R001', 'status' => 'approved']);
        $this->assertDatabaseHas('temporary_rentals', ['space_id' => 'S-001', 'status' => 'active']);

        $rental = \App\Models\TemporaryRental::where('space_id', 'S-001')->firstOrFail();
        $this->assertSame([], $rental->plate_numbers, '空车牌应落库为空数组（纯闲置登记）');

        // 关键安全断言：空名单不匹配任何车牌（白名单后门已关闭）
        $inWindow = now('Asia/Shanghai')->addDays(2)->toDateString();
        $this->assertNull(
            \App\Models\TemporaryRental::coversSpace('S-001', $inWindow, '辽Z99999'),
            '空名单下任意车牌都不得免责'
        );
        $this->assertNull(
            \App\Models\TemporaryRental::coversSpace('S-001', $inWindow, null),
            '空名单下空车牌同样不得免责'
        );
    }

    public function test_leave_approve_creates_rental_and_second_approve_rejected(): void
    {
        $this->createSpace('S-001');
        $this->createLease();
        $this->createLeaveRequest();

        $response = $this->adminAuth()->postJson('/api/admin/leave-requests/R001/approve', [
            'review_note' => '同意',
            'plate_numbers' => ['辽B22222'],
        ]);
        $response->assertStatus(200);

        $this->assertDatabaseHas('leave_requests', ['request_id' => 'R001', 'status' => 'approved']);
        $this->assertDatabaseHas('temporary_rentals', [
            'space_id' => 'S-001',
            'status' => 'active',
            'lease_id' => 'L001',
        ]);

        // B-13: 重复审批被拒绝
        $again = $this->adminAuth()->postJson('/api/admin/leave-requests/R001/approve', [
            'review_note' => '再次同意',
            'plate_numbers' => ['辽B22222'],
        ]);
        $again->assertStatus(400);
        $this->assertDatabaseCount('temporary_rentals', 1);
    }

    // ==================== B-06: token 过期校验 ====================

    public function test_expired_token_is_rejected(): void
    {
        $this->createSpace('S-001');

        $expiredToken = $this->inspector
            ->createToken('expired-token', ['inspector'], now()->subDay())
            ->plainTextToken;

        $response = $this->withHeader('Authorization', 'Bearer ' . $expiredToken)
            ->getJson('/api/inspections');

        $response->assertStatus(401);
    }

    public function test_valid_token_passes(): void
    {
        $response = $this->withHeader('Authorization', 'Bearer ' . $this->inspectorToken)
            ->getJson('/api/inspections');
        $response->assertStatus(200);
    }

    // ==================== 巡检员车位分配占用校验 ====================

    private function createSecondInspectorWithSpace(): Inspector
    {
        $this->createSpace('S-100');

        return Inspector::create([
            'inspector_id' => 'INS002',
            'name' => '占位巡检员',
            'phone' => '13900000002',
            'password_hash' => bcrypt('secret123'),
            'status' => 'active',
            'assignment_mode' => 'area_spaces',
            'assigned_areas' => [],
            'assigned_spaces' => [['area' => 'A区', 'space_id' => 'S-100']],
        ]);
    }

    public function test_cannot_assign_space_occupied_by_other_inspector(): void
    {
        $this->createSecondInspectorWithSpace();

        // 编辑 INS001（setUp 已创建，无车位分配），试图分配被 INS002 占用的 S-100 → 409
        $response = $this->adminAuth()->putJson('/api/admin/inspectors/INS001', [
            'name' => '测试巡检员',
            'phone' => '13900000001',
            'status' => 'active',
            'assignment_mode' => 'area_spaces',
            'assigned_spaces' => [['area' => 'A区', 'space_id' => 'S-100']],
        ]);

        $response->assertStatus(409);
        // 原巡检员的分配未被破坏
        $this->assertDatabaseHas('inspectors', ['inspector_id' => 'INS002']);
        $inspector2 = Inspector::find('INS002');
        $this->assertCount(1, $inspector2->assigned_spaces);
    }

    public function test_force_reassign_moves_space_between_inspectors(): void
    {
        $this->createSecondInspectorWithSpace();

        // 带 force_reassign 原子改派：INS002 解绑 + INS001 绑定
        $response = $this->adminAuth()->putJson('/api/admin/inspectors/INS001', [
            'name' => '测试巡检员',
            'phone' => '13900000001',
            'status' => 'active',
            'assignment_mode' => 'area_spaces',
            'assigned_spaces' => [['area' => 'A区', 'space_id' => 'S-100']],
            'force_reassign' => true,
        ]);

        $response->assertStatus(200);
        $inspector2 = Inspector::find('INS002');
        $this->assertCount(0, $inspector2->assigned_spaces);
        $inspector1 = Inspector::find('INS001');
        $this->assertCount(1, $inspector1->assigned_spaces);
        $this->assertEquals('S-100', $inspector1->assigned_spaces[0]['space_id']);
    }

    public function test_assign_nonexistent_space_rejected(): void
    {
        $response = $this->adminAuth()->putJson('/api/admin/inspectors/INS001', [
            'name' => '测试巡检员',
            'phone' => '13900000001',
            'status' => 'active',
            'assignment_mode' => 'area_spaces',
            'assigned_spaces' => [['area' => 'A区', 'space_id' => 'S-NOPE']],
        ]);

        $response->assertStatus(422);
    }

    /**
     * P0 回归：异常上报上传必须校验文件类型。
     *
     * 原实现 photos.* 无 image/mimes/max 校验，可上传 .php 并经 public/storage 软链
     * 被 php-fpm 解析执行（webshell）。此处用 .php 文件试探，必须被 422 拒绝。
     */
    public function test_report_upload_rejects_non_image_file(): void
    {
        ParkingSpace::create([
            'space_id' => 'A-900',
            'area' => 'A区',
            'status' => 'vacant',
        ]);

        $response = $this->withHeaders([
            'Authorization' => 'Bearer ' . $this->inspectorToken,
            'Accept' => 'application/json',
        ])->post('/api/reports', [
            'space_id' => 'A-900',
            'type' => 'damaged',
            'description' => '上传校验测试',
            'photos' => [
                \Illuminate\Http\UploadedFile::fake()->create('shell.php', 10),
            ],
        ]);

        $response->assertStatus(422);
    }

    /**
     * P0 回归配套：正常图片上传应被接受（避免把校验写死成一律拒绝）。
     */
    public function test_report_upload_accepts_image_file(): void
    {
        ParkingSpace::create([
            'space_id' => 'A-901',
            'area' => 'A区',
            'status' => 'vacant',
        ]);

        $response = $this->withHeaders([
            'Authorization' => 'Bearer ' . $this->inspectorToken,
            'Accept' => 'application/json',
        ])->post('/api/reports', [
            'space_id' => 'A-901',
            'type' => 'damaged',
            'description' => '上传校验测试',
            'photos' => [
                \Illuminate\Http\UploadedFile::fake()->image('photo.jpg', 10, 10),
            ],
        ]);

        $response->assertStatus(200);
    }

    // ==================== 公共消息按管理员已读（admin_message_reads） ====================

    private function createAdmin(string $username): Admin
    {
        DB::table('admins')->insert([
            'username' => $username,
            'password_hash' => bcrypt('secret123'),
            'role' => 1,
            'status' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return Admin::where('username', $username)->first();
    }

    private function asAdmin(Admin $admin)
    {
        return $this->withHeader('Authorization', 'Bearer '.TokenResolver::issue($admin, 'admin-token', ['admin']));
    }

    /**
     * 公共消息的一人已读不应影响其他管理员；专属消息仍按行状态位走
     */
    public function test_public_message_read_state_is_per_admin(): void
    {
        $adminA = $this->createAdmin('admin_msg_a');
        $adminB = $this->createAdmin('admin_msg_b');

        $public = \App\Models\AdminMessage::createSystemMessage('公共通知', '全员可见');
        $personalA = \App\Models\AdminMessage::createSystemMessage('专属A', '仅A可见', (string) $adminA->id);

        // 初始：A 有 2 条未读（公共 + 专属），B 有 1 条未读（公共）
        $this->assertSame(2, \App\Models\AdminMessage::getUnreadCount((string) $adminA->id));
        $this->assertSame(1, \App\Models\AdminMessage::getUnreadCount((string) $adminB->id));

        // A 全部标记已读
        $this->asAdmin($adminA)->putJson('/api/admin/messages/read-all')->assertStatus(200);

        // A 归零，B 仍有那条公共消息未读
        $this->assertSame(0, \App\Models\AdminMessage::getUnreadCount((string) $adminA->id));
        $this->assertSame(1, \App\Models\AdminMessage::getUnreadCount((string) $adminB->id));

        // 关键：公共消息行本身的状态位不被写脏，B 看到的仍是未读
        $this->assertFalse((bool) $public->fresh()->is_read);
        // A 的专属消息照常走行状态位
        $this->assertTrue((bool) $personalA->fresh()->is_read);

        // 按人已读记录只落了一条
        $this->assertSame(1, \App\Models\AdminMessageRead::where('admin_id', (string) $adminA->id)->count());

        // B 标记单条已读后，B 也归零
        $this->asAdmin($adminB)->putJson("/api/admin/messages/{$public->message_id}/read")->assertStatus(200);
        $this->assertSame(0, \App\Models\AdminMessage::getUnreadCount((string) $adminB->id));
    }

    /**
     * 消息列表的 is_read 与筛选必须按当前管理员计算
     */
    public function test_message_list_read_flag_is_per_admin(): void
    {
        $adminA = $this->createAdmin('admin_list_a');
        $adminB = $this->createAdmin('admin_list_b');

        $public = \App\Models\AdminMessage::createAlert('公共告警', '全员可见');

        // A 已读，B 未读
        $this->asAdmin($adminA)->putJson('/api/admin/messages/read-all')->assertStatus(200);

        $resA = $this->asAdmin($adminA)->getJson('/api/admin/messages');
        $resA->assertStatus(200);
        $this->assertTrue((bool) $resA->json('data.list.0.is_read'));
        $this->assertSame('公共告警', $resA->json('data.list.0.title'));

        $resB = $this->asAdmin($adminB)->getJson('/api/admin/messages');
        $resB->assertStatus(200);
        $this->assertFalse((bool) $resB->json('data.list.0.is_read'));

        // 按未读筛选：A 查不到，B 能查到
        $this->assertSame(0, $this->asAdmin($adminA)->getJson('/api/admin/messages?is_read=0')->json('data.pagination.total'));
        $this->assertSame(1, $this->asAdmin($adminB)->getJson('/api/admin/messages?is_read=0')->json('data.pagination.total'));
    }

    // ==================== BUG-014: 后台巡检列表「预期车牌号」须覆盖附加车位（space_ids） ====================

    public function test_admin_inspections_expected_plate_covers_secondary_space(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        // S-002 是租约的附加车位（space_ids），主车位为 S-001
        $this->createLease(['space_ids' => ['S-002']]);

        // 附加车位上的匹配巡检（正常扣减）
        $response = $this->postInspection('S-002', ['request_id' => 'req-sec']);
        $response->assertStatus(200);

        // 后台列表按 space_id=S-002 筛选：expected_plate 必须来自该租约
        // （历史实现 whereIn('space_id') 漏查 space_ids → 显示 '-'）
        $res = $this->adminAuth()->getJson('/api/admin/inspections?space_id=S-002');
        $res->assertStatus(200);
        $this->assertSame(
            '辽A11111',
            $res->json('data.list.0.expected_plate'),
            '多车位租约的附加车位巡检，预期车牌必须能反查到租约车牌'
        );
    }

    // ==================== BUG-016: 车位列表「当前租约」须覆盖附加车位 ====================

    public function test_admin_spaces_index_covers_secondary_space_lease(): void
    {
        $this->createSpace('S-001');
        $this->createSpace('S-002');
        // S-002 是租约的附加车位（space_ids），主车位为 S-001
        $this->createLease(['space_ids' => ['S-002']]);

        $res = $this->adminAuth()->getJson('/api/admin/spaces');
        $res->assertStatus(200);

        $rows = collect($res->json('data.list'))->keyBy('id');

        // 历史实现 $space->lease hasOne 只匹配主车位，附加车位被误判为 available
        $this->assertSame(
            'leased',
            $rows->get('S-002')['status'],
            '附加车位被多车位租约覆盖时，后台车位列表必须显示 leased'
        );
        $this->assertSame(
            '测试客户',
            $rows->get('S-002')['current_lease']['customer']['name'] ?? null,
            '附加车位的当前租约必须能展示租约客户'
        );
        // 主车位（同一租约）不受影响
        $this->assertSame('leased', $rows->get('S-001')['status']);
    }
}
