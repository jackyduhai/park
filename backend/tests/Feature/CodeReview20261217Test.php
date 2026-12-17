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
 * 2026-12-17 代码梳理轮回归测试
 *
 * 覆盖本轮修复的后端缺陷：
 *  - Bug 2：SpaceController::activeLease 返回恒为 null 的 start_date
 *    （模型字段是 lease_start_date，无 start_date 访问器）
 *  - Bug 3：LeaseController::update 成功响应里 $lease->end_date->format() 空指针
 *    （end_date 生成列可为 null，须空保护）
 *  - Bug 6：Admin 巡检/异常记录输出幽灵字段 space_no
 *    （parking_spaces 表无 space_no 列，原实现恒为 null 靠 ?? 兜底）
 */
class CodeReview20261217Test extends TestCase
{
    use RefreshDatabase;

    private ?string $adminToken = null;

    protected function setUp(): void
    {
        parent::setUp();

        DB::table('admins')->insert([
            'username' => 'cr_admin',
            'password_hash' => bcrypt('secret123'),
            'role' => 0,
            'status' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function adminToken(): string
    {
        if ($this->adminToken === null) {
            $admin = Admin::where('username', 'cr_admin')->first();
            $this->adminToken = TokenResolver::issue($admin, 'admin-token', ['admin']);
        }

        return $this->adminToken;
    }

    private function adminGet(string $uri)
    {
        return $this->withHeader('Authorization', 'Bearer ' . $this->adminToken())->getJson($uri);
    }

    private function adminPut(string $uri, array $data)
    {
        return $this->withHeader('Authorization', 'Bearer ' . $this->adminToken())->putJson($uri, $data);
    }

    private function createSpace(string $id, string $area = 'A区', string $status = 'leased'): ParkingSpace
    {
        return ParkingSpace::create([
            'space_id' => $id,
            'area' => $area,
            'status' => $status,
        ]);
    }

    private function createCustomer(): void
    {
        DB::table('customers')->insertOrIgnore([
            'customer_id' => 'C001',
            'name' => '回归客户',
            'phone' => '13800000009',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * Bug 2：active-lease 接口必须返回真实的 start_date / end_date
     * 修复前：$lease->start_date 恒为 null（模型无该属性），前端拿到假契约。
     */
    public function test_active_lease_returns_real_start_and_end_date(): void
    {
        $this->createSpace('S-100');
        $this->createCustomer();

        $start = now('Asia/Shanghai')->subDays(5)->toDateString();
        SpaceLease::create([
            'lease_id' => 'L100',
            'space_id' => 'S-100',
            'space_ids' => [],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A55555'],
            'lease_start_date' => $start,
            'total_days' => 30,
            'used_days' => 0,
            'status' => 'active',
        ]);

        $res = $this->adminGet('/api/admin/spaces/S-100/active-lease');

        $res->assertOk();
        $res->assertJsonPath('data.lease_id', 'L100');
        $this->assertSame(
            $start,
            $res->json('data.start_date'),
            'start_date 必须来自 lease_start_date，不得为 null'
        );
        $this->assertNotNull(
            $res->json('data.end_date'),
            'end_date 不得为 null（有合同参考截止日兜底）'
        );
    }

    /**
     * Bug 2 边界：lease_start_date 不为空时 end_date 生成列为空，
     * 也要经 contract_end_date 兜底返回非空。
     */
    public function test_active_lease_end_date_fallback_when_column_null(): void
    {
        $this->createSpace('S-101');
        $this->createCustomer();

        $lease = SpaceLease::create([
            'lease_id' => 'L101',
            'space_id' => 'S-101',
            'space_ids' => [],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A66666'],
            'lease_start_date' => now('Asia/Shanghai')->toDateString(),
            'total_days' => 15,
            'used_days' => 0,
            'status' => 'active',
        ]);
        // 人为抹掉生成列，模拟历史/异常数据
        $lease->forceFill(['end_date' => null])->saveQuietly();

        $res = $this->adminGet('/api/admin/spaces/S-101/active-lease');

        $res->assertOk();
        $this->assertNotNull(
            $res->json('data.end_date'),
            'end_date 生成列为 null 时必须经 contract_end_date 兜底，不得返回 null'
        );
    }

    /**
     * Bug 3：租约更新成功响应里 end_date 为空时不得 500。
     * 修复前 $lease->end_date->format() 直接抛 Error，前端收到 500
     * 但租约实际已更新——管理员重试造成重复提交。
     */
    public function test_lease_update_does_not_500_when_end_date_null(): void
    {
        $this->createSpace('S-200');
        $this->createCustomer();

        $lease = SpaceLease::create([
            'lease_id' => 'L200',
            'space_id' => 'S-200',
            'space_ids' => [],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A77777'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(3)->toDateString(),
            'total_days' => 30,
            'used_days' => 0,
            'status' => 'active',
        ]);
        // 人为抹掉生成列，复现空 end_date 场景
        $lease->forceFill(['end_date' => null])->saveQuietly();

        $res = $this->adminPut("/api/admin/leases/{$lease->lease_id}", [
            'plate_numbers' => ['辽A88888'],
        ]);

        $res->assertOk();
        $res->assertJsonPath('data.lease_id', 'L200');
        $this->assertSame(['辽A88888'], $res->json('data.plate_numbers'));
    }

    /**
     * Bug 6：管理端巡检记录输出的 space_no 必须是车位号本身
     * 修复前读不存在的 space_no 列，恒为 null 靠 ?? 兜底。
     */
    public function test_admin_inspection_list_space_no_is_space_id(): void
    {
        $this->createSpace('S-300', 'A区', 'vacant');

        Inspector::create([
            'inspector_id' => 'INS300',
            'name' => '巡检甲',
            'phone' => '13900000300',
            'password_hash' => bcrypt('secret123'),
            'status' => 'active',
            'assignment_mode' => 'whole_areas',
            'assigned_areas' => ['A区'],
            'assigned_spaces' => [],
        ]);

        DB::table('inspections')->insert([
            'inspection_id' => 'I300',
            'space_id' => 'S-300',
            'plate_number' => '辽A99999',
            'inspector_id' => 'INS300',
            'inspector_name' => '巡检甲',
            'inspect_time' => now('Asia/Shanghai'),
            'is_mismatch' => false,
            'is_temporary' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $res = $this->adminGet('/api/admin/inspections?space_id=S-300');

        $res->assertOk();
        $list = $res->json('data.list');
        $this->assertNotEmpty($list, '应能查到巡检记录');
        $this->assertSame('S-300', $list[0]['space_no']);
    }
}
