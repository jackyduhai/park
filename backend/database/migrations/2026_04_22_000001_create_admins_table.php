<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('admins', function (Blueprint $table) {
            $table->id();
            $table->string('username')->unique()->comment('登录用户名');
            $table->string('password_hash')->comment('密码');
            $table->string('nickname')->nullable()->comment('昵称');
            $table->string('avatar_url')->nullable()->comment('头像URL');
            $table->string('phone')->nullable()->comment('手机号');
            $table->string('email')->nullable()->comment('邮箱');
            $table->tinyInteger('role')->default(0)->comment('角色：0-超级管理员，1-普通管理员');
            $table->tinyInteger('status')->default(1)->comment('状态：0-禁用，1-启用');
            $table->timestamp('last_login_at')->nullable()->comment('最后登录时间');
            $table->string('last_login_ip')->nullable()->comment('最后登录IP');
            $table->rememberToken();
            $table->timestamps();
        });

        // 创建默认超级管理员账号
        // B-20 修复：不再硬编码弱口令 123456，改为每次迁移随机生成初始密码并只在控制台输出一次
        $initialPassword = \Illuminate\Support\Str::random(16);

        DB::table('admins')->insert([
            'username' => 'admin',
            'password_hash' => bcrypt($initialPassword),
            'nickname' => '系统管理员',
            'role' => 0,
            'status' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        if (isset($this->command) && $this->command) {
            $this->command->warn('======================================================');
            $this->command->warn('默认管理员账号 admin 的初始密码（仅显示这一次，请立即');
            $this->command->warn('修改并记录到密码管理工具）: ' . $initialPassword);
            $this->command->warn('======================================================');
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('admins');
    }
};
