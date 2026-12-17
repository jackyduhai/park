<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * P2-4: 巡检员使用随机初始密码后，强制首次登录必须修改密码
     */
    public function up(): void
    {
        if (! Schema::hasColumn('inspectors', 'must_change_password')) {
            Schema::table('inspectors', function (Blueprint $table) {
                $table->boolean('must_change_password')->default(false)->after('password_hash')->comment('是否必须修改密码');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('inspectors', 'must_change_password')) {
            Schema::table('inspectors', function (Blueprint $table) {
                $table->dropColumn('must_change_password');
            });
        }
    }
};