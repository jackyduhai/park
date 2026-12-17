<?php

namespace Database\Seeders;

use App\Models\Customer;
use App\Models\Inspector;
use App\Models\ParkingSpace;
use App\Models\SpaceLease;
use App\Models\Vehicle;
use App\Models\Inspection;
use App\Models\Report;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DemoDataSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        // 创建客户
        $customers = [
            ['customer_id' => 'C001', 'name' => '张三', 'phone' => '13800138001'],
            ['customer_id' => 'C002', 'name' => '李四', 'phone' => '13800138002'],
            ['customer_id' => 'C003', 'name' => '王五', 'phone' => '13800138003'],
            ['customer_id' => 'C004', 'name' => '赵六', 'phone' => '13800138004'],
            ['customer_id' => 'C005', 'name' => '孙七', 'phone' => '13800138005'],
        ];

        foreach ($customers as $customer) {
            Customer::create($customer);
        }

        // 创建车辆
        $vehicles = [
            ['vehicle_id' => 'V001', 'customer_id' => 'C001', 'plate_number' => '辽A12345', 'color' => '黑色', 'vehicle_type' => '轿车'],
            ['vehicle_id' => 'V002', 'customer_id' => 'C002', 'plate_number' => '辽A67890', 'color' => '白色', 'vehicle_type' => 'SUV'],
            ['vehicle_id' => 'V003', 'customer_id' => 'C003', 'plate_number' => '辽B11111', 'color' => '银色', 'vehicle_type' => '轿车'],
            ['vehicle_id' => 'V004', 'customer_id' => 'C004', 'plate_number' => '辽B22222', 'color' => '红色', 'vehicle_type' => '轿车'],
            ['vehicle_id' => 'V005', 'customer_id' => 'C005', 'plate_number' => '辽C33333', 'color' => '蓝色', 'vehicle_type' => 'SUV'],
        ];

        foreach ($vehicles as $vehicle) {
            Vehicle::create($vehicle);
        }

        // 创建车位
        $areas = ['A区', 'B区', 'C区'];
        $spaces = [];
        foreach ($areas as $area) {
            for ($i = 1; $i <= 20; $i++) {
                $spaceId = $area . '-' . str_pad($i, 3, '0', STR_PAD_LEFT);
                $spaces[] = [
                    'space_id' => $spaceId,
                    'area' => $area,
                    'location_desc' => $area . '第' . $i . '号车位',
                    'status' => $i <= 15 ? 'leased' : 'vacant',
                ];
            }
        }

        foreach ($spaces as $space) {
            ParkingSpace::create($space);
        }

        // 创建租赁记录 - 使用当前年份确保未过期
        $leases = [
            ['lease_id' => 'L001', 'space_id' => 'A区-001', 'customer_id' => 'C001', 'total_days' => 365, 'lease_start_date' => '2026-01-01', 'status' => 'active'],
            ['lease_id' => 'L002', 'space_id' => 'A区-002', 'customer_id' => 'C002', 'total_days' => 365, 'lease_start_date' => '2026-02-01', 'status' => 'active'],
            ['lease_id' => 'L003', 'space_id' => 'A区-003', 'customer_id' => 'C003', 'total_days' => 180, 'lease_start_date' => '2026-03-01', 'status' => 'active'],
            ['lease_id' => 'L004', 'space_id' => 'B区-001', 'customer_id' => 'C004', 'total_days' => 365, 'lease_start_date' => '2026-01-15', 'status' => 'active'],
            ['lease_id' => 'L005', 'space_id' => 'B区-002', 'customer_id' => 'C005', 'total_days' => 365, 'lease_start_date' => '2026-04-01', 'status' => 'active'],
        ];

        foreach ($leases as $lease) {
            SpaceLease::create($lease);
        }

        // 创建巡检员
        // B-20：不再硬编码弱口令 123456，随机生成并在控制台输出一次
        $inspectorPassword = 'Insp@' . bin2hex(random_bytes(5));
        $inspectors = [
            [
                'inspector_id' => 'I001',
                'name' => '王巡检',
                'phone' => '13900139001',
                'password_hash' => Hash::make($inspectorPassword),
                'assigned_areas' => json_encode(['A区', 'B区']),
                'status' => 'active',
            ],
            [
                'inspector_id' => 'I002',
                'name' => '李巡检',
                'phone' => '13900139002',
                'password_hash' => Hash::make($inspectorPassword),
                'assigned_areas' => json_encode(['B区', 'C区']),
                'status' => 'active',
            ],
            [
                'inspector_id' => 'I003',
                'name' => '张巡检',
                'phone' => '13900139003',
                'password_hash' => Hash::make($inspectorPassword),
                'assigned_areas' => json_encode(['A区', 'C区']),
                'status' => 'active',
            ],
        ];

        foreach ($inspectors as $inspector) {
            Inspector::create($inspector);
        }

        if ($this->command) {
            $this->command->warn("演示巡检员（I001/I002/I003，手机号 1390013900X）初始密码：{$inspectorPassword}（仅本次输出，请立即记录并修改）");
        }

        // 创建巡检记录
        $inspections = [
            [
                'inspection_id' => 'IN001',
                'inspector_id' => 'I001',
                'space_id' => 'A区-001',
                'plate_number' => '辽A12345',
                'is_mismatch' => false,
                'inspect_time' => now()->subDays(1),
            ],
            [
                'inspection_id' => 'IN002',
                'inspector_id' => 'I001',
                'space_id' => 'A区-002',
                'plate_number' => '辽A67890',
                'is_mismatch' => true,
                'inspect_time' => now()->subDays(2),
            ],
            [
                'inspection_id' => 'IN003',
                'inspector_id' => 'I002',
                'space_id' => 'B区-001',
                'plate_number' => '辽B11111',
                'is_mismatch' => false,
                'inspect_time' => now()->subDays(3),
            ],
            [
                'inspection_id' => 'IN004',
                'inspector_id' => 'I003',
                'space_id' => 'C区-001',
                'plate_number' => null,
                'is_mismatch' => false,
                'inspect_time' => now()->subDays(4),
            ],
            [
                'inspection_id' => 'IN005',
                'inspector_id' => 'I001',
                'space_id' => 'A区-003',
                'plate_number' => '辽B22222',
                'is_mismatch' => false,
                'inspect_time' => now()->subDays(5),
            ],
        ];

        foreach ($inspections as $inspection) {
            Inspection::create($inspection);
        }

        // 创建异常上报
        $reports = [
            [
                'report_id' => 'R001',
                'inspector_id' => 'I001',
                'space_id' => 'A区-002',
                'type' => 'damaged',
                'description' => '车位地面有裂缝',
                'status' => 'pending',
            ],
            [
                'report_id' => 'R002',
                'inspector_id' => 'I001',
                'space_id' => 'A区-001',
                'type' => 'occupied',
                'description' => '未授权车辆占用',
                'status' => 'processing',
            ],
            [
                'report_id' => 'R003',
                'inspector_id' => 'I002',
                'space_id' => 'B区-005',
                'type' => 'other',
                'description' => '其他异常',
                'status' => 'resolved',
            ],
        ];

        foreach ($reports as $report) {
            Report::create($report);
        }

        $this->command->info('Demo data seeded successfully!');
    }
}
