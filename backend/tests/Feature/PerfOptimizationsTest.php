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
use Tests\TestCase;

/**
 * 性能专项（2026-09-14）优化后的行为锁定测试。
 *
 * 目的：性能重构必须「行为等价」。本用例锁定：
 *  - grouped 批量模式（space_ids）返回全部归属车位，且不泄露非本人车位；
 *  - grouped 单车位模式（space_id）向后兼容；
 *  - LeaseController::myLeases 批量化后仍为每个覆盖车位输出一条记录，车牌分配口径不变；
 *  - LeaseService::getExpiredLeases 改 SQL 过滤后与 isExpired() 逐条语义等价。
 */
class PerfOptimizationsTest extends TestCase
{
    use RefreshDatabase;

    private string $customerToken;

    private string $inspectorToken;

    protected function setUp(): void
    {
        parent::setUp();

        $inspector = Inspector::create([
            'inspector_id' => 'INS001',
            'name' => '性能测试巡检员',
            'phone' => '13900000001',
            'password_hash' => bcrypt('secret123'),
            'status' => 'active',
            'assignment_mode' => 'whole_areas',
            'assigned_areas' => ['A区'],
            'assigned_spaces' => [],
        ]);
        $this->inspectorToken = TokenResolver::issue($inspector, 'inspector-token', ['inspector']);

        $customer = Customer::create([
            'customer_id' => 'C001',
            'name' => '性能测试车主',
            'phone' => '13800000001',
            'password' => 'cust123456',
            'status' => 'active',
        ]);
        $this->customerToken = TokenResolver::issue($customer, 'customer-token', ['customer']);
    }

    private function space(string $id, string $area = 'A区'): ParkingSpace
    {
        return ParkingSpace::create([
            'space_id' => $id,
            'area' => $area,
            'status' => 'leased',
        ]);
    }

    private function lease(string $leaseId, string $mainSpace, array $spaceIds = [], array $overrides = []): SpaceLease
    {
        return SpaceLease::create(array_merge([
            'lease_id' => $leaseId,
            'space_id' => $mainSpace,
            'space_ids' => $spaceIds ?: [$mainSpace],
            'customer_id' => 'C001',
            'plate_numbers' => ['辽A11111'],
            'lease_start_date' => now('Asia/Shanghai')->subDays(10)->toDateString(),
            'total_days' => 365,
            'used_days' => 0,
            'status' => 'active',
        ], $overrides));
    }

    private function todayInspection(string $id, string $spaceId, string $plate): void
    {
        Inspection::create([
            'inspection_id' => $id,
            'space_id' => $spaceId,
            'plate_number' => $plate,
            'inspector_id' => 'INS001',
            'inspector_name' => '性能测试巡检员',
            'inspect_time' => now('Asia/Shanghai')->format('Y-m-d H:i:s'),
            'is_mismatch' => false,
            'is_temporary' => false,
        ]);
    }

    private function customerGet(string $uri)
    {
        return $this->withHeader('Authorization', 'Bearer ' . $this->customerToken)->getJson($uri);
    }

    // ==================== grouped 批量模式 ====================

    public function test_grouped_batch_returns_all_owned_spaces(): void
    {
        $this->space('S-001');
        $this->space('S-002');
        $this->lease('L001', 'S-001', ['S-001', 'S-002']);

        $this->todayInspection('I000001', 'S-001', '辽A11111');
        $this->todayInspection('I000002', 'S-002', '辽B22222');

        $res = $this->customerGet('/api/user/inspections/grouped?space_ids=S-001,S-002&days=7');
        $res->assertStatus(200);

        $groups = $res->json('data.groups');
        $this->assertIsArray($groups);
        $this->assertArrayHasKey('S-001', $groups, '批量模式必须返回主车位分组');
        $this->assertArrayHasKey('S-002', $groups, '批量模式必须返回附加车位分组（covering 口径）');
        $this->assertCount(1, $groups['S-001']);
        $this->assertSame('辽A11111', $groups['S-001'][0]['tenant']['plate_number']);
        $this->assertSame('辽B22222', $groups['S-002'][0]['tenant']['plate_number']);
    }

    public function test_grouped_batch_excludes_unowned_space(): void
    {
        $this->space('S-001');
        $this->space('S-003');
        $this->lease('L001', 'S-001', ['S-001']);

        $res = $this->customerGet('/api/user/inspections/grouped?space_ids=S-001,S-003&days=7');
        $res->assertStatus(200);

        $groups = $res->json('data.groups');
        $this->assertArrayHasKey('S-001', $groups);
        $this->assertArrayNotHasKey('S-003', $groups, '非本人车位不得出现在批量结果中');
    }

    public function test_grouped_single_mode_still_works(): void
    {
        $this->space('S-001');
        $this->lease('L001', 'S-001', ['S-001']);
        $this->todayInspection('I000001', 'S-001', '辽A11111');

        $res = $this->customerGet('/api/user/inspections/grouped?space_id=' . rawurlencode('S-001') . '&days=7');
        $res->assertStatus(200);
        $this->assertSame('S-001', $res->json('data.space_id'), '单车位模式响应结构必须保持向后兼容');
        $this->assertCount(1, $res->json('data.days'));
    }

    // ==================== myLeases 批量化 ====================

    public function test_my_leases_returns_row_per_covered_space(): void
    {
        $this->space('S-001');
        $this->space('S-002');
        $this->lease('L001', 'S-001', ['S-001', 'S-002'], [
            'plate_numbers' => ['辽A11111', '辽B22222'],
        ]);

        $res = $this->customerGet('/api/leases/my');
        $res->assertStatus(200);

        $rows = collect($res->json('data'))->keyBy('id');
        $this->assertCount(2, $rows, '一条租约覆盖两个车位应产出两条记录');
        $this->assertSame('S-001', $rows['L001_S-001']['space_id']);
        $this->assertSame('S-002', $rows['L001_S-002']['space_id']);
        // 车牌按 index 轮转分配（与原实现口径一致）
        $this->assertSame('辽A11111', $rows['L001_S-001']['plate_number']);
        $this->assertSame('辽B22222', $rows['L001_S-002']['plate_number']);
        // 车位号/区域取自 parking_spaces
        $this->assertSame('A区', $rows['L001_S-002']['area']);
    }

    // ==================== getExpiredLeases SQL 过滤等价性 ====================

    public function test_get_expired_leases_sql_matches_is_expired_semantics(): void
    {
        $this->space('S-001');
        $this->space('S-002');
        $this->space('S-003');
        $this->space('S-004');

        // L1：active 且额度用尽 → 应命中（isUsageExhausted）
        $this->lease('L1', 'S-001', ['S-001'], ['total_days' => 5, 'used_days' => 5]);
        // L2：人工退租 terminated → 应命中
        $this->lease('L2', 'S-002', ['S-002'], ['status' => 'terminated']);
        // L3：active、total_days=0 → 不应命中（额度口径下不算耗尽）
        $this->lease('L3', 'S-003', ['S-003'], ['total_days' => 0, 'used_days' => 0]);
        // L4：status=expired → 应命中
        $this->lease('L4', 'S-004', ['S-004'], ['status' => 'expired']);

        $expired = app(LeaseService::class)->getExpiredLeases();
        $ids = collect($expired)->pluck('lease_id')->sort()->values()->all();

        $this->assertSame(['L1', 'L2', 'L4'], $ids, 'SQL 过滤结果必须与 isExpired() 逐条语义一致');
    }
}
