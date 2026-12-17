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
        Schema::create('inspectors', function (Blueprint $table) {
            $table->string('inspector_id', 32)->primary()->comment('工号');
            $table->string('name', 50)->comment('姓名');
            $table->string('phone', 20)->unique()->comment('手机号');
            $table->string('password_hash', 128)->comment('bcrypt加密密码');
            $table->enum('status', ['active', 'resigned', 'suspended'])
                  ->default('active')
                  ->comment('状态：在职/离职/停用');
            $table->json('assigned_areas')->nullable()->comment('负责区域数组');
            $table->timestamp('last_login_at')->nullable()->comment('最后登录时间');
            $table->timestamps();
            
            // 索引
            $table->index('status');
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('inspectors');
    }
};
