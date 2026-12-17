<?php
/**
 * 全系统 QA 测试数据（仅本地 sqlite 测试库）
 * 角色矩阵：
 *  - 车主A(新用户) 13900139002：无租约无巡检
 *  - 车主B(活跃) 13900139001：正常租约+临期租约+多车位租约，跨月巡检，临时出租
 *  - 车主C(特殊) 13900139003：额度用完(active但isExpired)、已终止、无金额租约
 *  - 巡检员INS001：whole_areas [A区,B区,C区]；INS002：assigned_spaces 仅 [A区-001]
 */
require __DIR__ . '/../../backend/vendor/autoload.php';
$app = require __DIR__ . '/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Admin;
use App\Models\Customer;
use App\Models\Inspector;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Models\Vehicle;
use App\Models\Inspection;
use App\Models\TemporaryRental;
use App\Models\LeaveRequest;
use Illuminate\Support\Facades\Hash;

Admin::query()->update(['password_hash' => Hash::make('Admin@123456')]);

foreach ([['INS001', '13800138001', '王巡检', 'whole_areas', ['A区', 'B区', 'C区'], null],
          ['INS002', '13800138002', '李巡检', 'area_spaces', [], ['A区-001']]] as [$id, $phone, $name, $mode, $areas, $spaces]) {
    $i = Inspector::firstOrNew(['inspector_id' => $id]);
    $i->phone = $phone; $i->name = $name;
    $i->password_hash = Hash::make('Insp@123456');
    $i->status = 'active'; $i->assignment_mode = $mode;
    $i->assigned_areas = $areas; $i->assigned_spaces = $spaces;
    $i->must_change_password = false;
    $i->save();
}

$mkCustomer = function ($id, $phone, $name) {
    $c = Customer::firstOrNew(['customer_id' => $id]);
    $c->phone = $phone; $c->name = $name; $c->status = 'active';
    $c->password = 'Cust@123456'; $c->must_change_password = false;
    $c->save();
    return $c;
};
$mkCustomer('C-OWNER-A', '13900139002', '新车主');
$mkCustomer('C-TEST-001', '13900139001', '活跃车主');
$mkCustomer('C-EDGE-001', '13900139003', '特殊车主');

// ---- 车位 ----
$spaces = [
    ['A区-001', 'A区', 'leased'], ['A区-002', 'A区', 'vacant'],
    ['B区-001', 'B区', 'leased'], ['C区-001', 'C区', 'leased'], ['D区-001', 'D区', 'leased'],
    ['E区-001', 'E区', 'vacant'], ['F区-001', 'F区', 'disabled'],
];
foreach ($spaces as [$sid, $area, $st]) {
    ParkingSpace::updateOrCreate(['space_id' => $sid], ['area' => $area, 'status' => $st, 'location_desc' => $area . '测试位']);
}

// ---- 车辆 ----
Vehicle::firstOrCreate(['plate_number' => '辽A12345'], ['vehicle_id' => 'V-QA-1', 'customer_id' => 'C-TEST-001', 'color' => '黑', 'vehicle_type' => '轿车']);
Vehicle::firstOrCreate(['plate_number' => '辽B22222'], ['vehicle_id' => 'V-QA-2', 'customer_id' => 'C-EDGE-001', 'color' => '红', 'vehicle_type' => '轿车']);

// ---- 租约 ----
$now = now();
// B1: 正常（63天额度，未用）
SpaceLease::updateOrCreate(['lease_id' => 'L-NORM'], [
    'space_id' => 'A区-001', 'space_ids' => null, 'customer_id' => 'C-TEST-001',
    'plate_numbers' => ['辽A12345'], 'total_days' => 63, 'used_days' => 0,
    'total_amount' => 3600.00, 'lease_start_date' => '2026-09-01', 'end_date' => '2026-11-03', 'status' => 'active',
]);
// B2: 临期（总额10 已用7 剩3 → expiring）
SpaceLease::updateOrCreate(['lease_id' => 'L-EXPIRING'], [
    'space_id' => 'B区-001', 'space_ids' => null, 'customer_id' => 'C-TEST-001',
    'plate_numbers' => ['辽A12345'], 'total_days' => 10, 'used_days' => 7,
    'total_amount' => 500.00, 'lease_start_date' => '2026-08-01', 'end_date' => '2026-08-11', 'status' => 'active',
]);
// B3: 多车位（主C区-001 + 附加D区-001）
SpaceLease::updateOrCreate(['lease_id' => 'L-MULTI'], [
    'space_id' => 'C区-001', 'space_ids' => ['D区-001'], 'customer_id' => 'C-TEST-001',
    'plate_numbers' => ['辽A12345'], 'total_days' => 63, 'used_days' => 3,
    'total_amount' => 7200.00, 'lease_start_date' => '2026-08-01', 'end_date' => '2026-10-03', 'status' => 'active',
]);
// C1: 额度用完（status仍是active但 used>=total → isExpired）
SpaceLease::updateOrCreate(['lease_id' => 'L-USEDUP'], [
    'space_id' => 'E区-001', 'space_ids' => null, 'customer_id' => 'C-EDGE-001',
    'plate_numbers' => ['辽B22222'], 'total_days' => 30, 'used_days' => 30,
    'total_amount' => null, 'lease_start_date' => '2026-07-01', 'end_date' => '2026-07-31', 'status' => 'active',
]);
// C2: 已终止
SpaceLease::updateOrCreate(['lease_id' => 'L-TERM'], [
    'space_id' => 'F区-001', 'space_ids' => null, 'customer_id' => 'C-EDGE-001',
    'plate_numbers' => ['辽B22222'], 'total_days' => 90, 'used_days' => 5,
    'total_amount' => 900.00, 'lease_start_date' => '2026-06-01', 'end_date' => '2026-08-30', 'status' => 'terminated',
]);

// ---- 巡检（与 used_days 一致，供一致性审计）----
// L-NORM(A区-001): 本月已巡1天(昨天) used=0？—— 故意制造不一致：DB used_days=0 但昨天有租户巡检 → 应由审计发现并核对口径
// L-EXPIRING(B区-001): 上月3天+本月4天=7天 distinct ✓ used=7
$insRows = [];
foreach (['2026-08-02', '2026-08-09', '2026-08-20', '2026-09-02', '2026-09-05', '2026-09-08', '2026-09-11'] as $d) {
    $insRows[] = ['B区-001', '辽A12345', $d . ' 09:30', false, false, 'C-TEST-001'];
}
// L-MULTI(C区-001 主): 今天租户车 → used 中计入今天
$insRows[] = ['C区-001', '辽A12345', $now->toDateString() . ' 08:15', false, false, 'C-TEST-001'];
// L-MULTI(D区-001 附加): 昨天
$insRows[] = ['D区-001', '辽A12345', $now->copy()->subDay()->toDateString() . ' 15:00', false, false, 'C-TEST-001'];
// C区-001 昨天+前天 used=2 (8-15?) 用 09-10、09-11
$insRows[] = ['C区-001', '辽A12345', $now->copy()->subDays(2)->toDateString() . ' 10:00', false, false, 'C-TEST-001'];
// 临时车（今天，临时出租窗口内）与错牌（B区-001 今天）
$insRows[] = ['C区-001', '辽C88888', $now->toDateString() . ' 08:20', true, false, null];
$insRows[] = ['B区-001', '辽X99999', $now->toDateString() . ' 08:10', false, true, null];
// E区-001（额度用完租约）：真实 30 个 distinct 巡检日（7/1 起），与 used_days=30 严格一致
for ($i = 0; $i < 30; $i++) {
    $d = '2026-07-01';
    $insRows[] = ['E区-001', '辽B22222', date('Y-m-d', strtotime($d . " +{$i} days")) . ' 11:00', false, false, 'C-EDGE-001'];
}
// F区-001（已终止租约）：5 个巡检日（6 月内），与 used_days=5 一致
for ($i = 0; $i < 5; $i++) {
    $d = '2026-06-01';
    $insRows[] = ['F区-001', '辽B22222', date('Y-m-d', strtotime($d . " +{$i} days")) . ' 10:30', false, false, 'C-EDGE-001'];
}
foreach ($insRows as [$space, $plate, $time, $isTemp, $isMis, $custId]) {
    Inspection::updateOrCreate(
        ['inspection_id' => 'IT-' . md5($space . $plate . $time)],
        [
            'space_id' => $space, 'plate_number' => $plate,
            'customer_id' => $custId, 'inspector_id' => 'INS001', 'inspector_name' => '王巡检',
            'photo_url' => null, 'inspect_time' => $time,
            'is_mismatch' => $isMis,
            'mismatch_reason' => $isMis ? '车牌不匹配' : null,
            'is_temporary' => $isTemp, 'photo_status' => 'active',
        ]
    );
}

// ---- 临时出租：C区-001 今天起3天 ----
TemporaryRental::updateOrCreate(['rental_id' => 'TR-SEED-1'], [
    'space_id' => 'C区-001', 'lease_id' => 'L-MULTI',
    'start_date' => $now->toDateString(), 'end_date' => $now->copy()->addDays(2)->toDateString(),
    'plate_numbers' => ['辽C88888'], 'temp_customer_name' => '临时客户甲', 'status' => 'active',
]);

// ---- 闲置申报：B区-001 pending ----
LeaveRequest::where('space_id', 'B区-001')->delete();
LeaveRequest::create([
    'request_id' => 'LR-SEED-1', 'customer_id' => 'C-TEST-001', 'space_id' => 'B区-001', 'lease_id' => 'L-EXPIRING',
    'start_date' => $now->copy()->addDay()->toDateString(), 'end_date' => $now->copy()->addDays(3)->toDateString(),
    'reason' => 'QA测试待审', 'status' => 'pending',
]);

echo "seeded OK\n";
echo "customers=" . Customer::count() . " leases=" . SpaceLease::count() . " inspections=" . Inspection::count()
    . " rentals=" . TemporaryRental::count() . " leaves=" . LeaveRequest::count() . "\n";
