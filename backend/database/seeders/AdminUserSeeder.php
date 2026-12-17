<?php

namespace Database\Seeders;

use App\Models\Admin;
use App\Models\Customer;
use App\Models\Inspector;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AdminUserSeeder extends Seeder
{
    /**
     * 创建测试账号（管理员 / 巡检员 / 客户）。
     *
     * 注意：开发 seeder 使用随机初始密码，仅用于本地/测试环境。
     * 生产环境请通过管理后台"创建管理员"功能，并使用强密码策略。
     *
     * 历史 bug：旧实现写入遗留的 users 表（username/role/must_change_password），
     * 而系统实际认证走 admins / inspectors / customers 表，种出的账号无法登录。
     */
    public function run(): void
    {
        // ---- 管理员（admins 表，username 登录）----
        if (! Admin::where('username', 'admin')->exists()) {
            $adminPassword = $this->generateStrongPassword();
            Admin::create([
                'username' => 'admin',
                'password_hash' => Hash::make($adminPassword),
                'role' => 0, // 0-超级管理员
                'status' => 1,
            ]);
            $this->command->info("默认管理员已创建（表 admins），账号 admin，初始密码：{$adminPassword}（请尽快修改）");
        } else {
            $this->command->info('管理员 admin 已存在，跳过');
        }

        // ---- 巡检员（inspectors 表，手机号登录）----
        if (! Inspector::find('INS001')) {
            $inspector1Password = $this->generateStrongPassword();
            Inspector::create([
                'inspector_id' => 'INS001',
                'name' => '王巡检',
                'phone' => '13800138001',
                'password_hash' => Hash::make($inspector1Password),
                'status' => 'active',
                'assignment_mode' => 'whole_areas',
                'assigned_areas' => ['A区', 'B区'],
                'must_change_password' => true,
            ]);
            $this->command->info("测试巡检员 1 已创建，手机号 13800138001，初始密码：{$inspector1Password}");
        }

        if (! Inspector::find('INS002')) {
            $inspector2Password = $this->generateStrongPassword();
            Inspector::create([
                'inspector_id' => 'INS002',
                'name' => '李巡检',
                'phone' => '13800138002',
                'password_hash' => Hash::make($inspector2Password),
                'status' => 'active',
                'assignment_mode' => 'whole_areas',
                'assigned_areas' => ['A区', 'B区'],
                'must_change_password' => true,
            ]);
            $this->command->info("测试巡检员 2 已创建，手机号 13800138002，初始密码：{$inspector2Password}");
        }

        // ---- 客户（customers 表，手机号+密码登录）----
        if (! Customer::find('C-TEST-001')) {
            // B-20：不再硬编码固定口令 test123456，随机生成并在控制台输出一次
            $customerPassword = $this->generateStrongPassword();
            Customer::create([
                'customer_id' => 'C-TEST-001',
                'name' => '测试车主',
                'phone' => '13900139001',
                'password' => $customerPassword,
                'status' => 'active',
                'openid' => null,
                'must_change_password' => true,
            ]);
            $this->command->info("测试客户已创建，手机号 13900139001，初始密码：{$customerPassword}（仅本次输出）");
        }
    }

    private function generateStrongPassword(int $length = 12): string
    {
        return Str::random($length) . random_int(10, 99) . '!';
    }
}
