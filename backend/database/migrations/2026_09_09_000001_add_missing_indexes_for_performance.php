<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('space_leases', function (Blueprint $table) {
            // 多车位 JSON 列索引：用于 whereJsonContains('space_ids', ...) 高频查询
            if (!Schema::hasColumn('space_leases', 'space_ids')) {
                // 列不存在时无法建索引，跳过
            } else {
                try {
                    $table->index('space_ids');
                } catch (\Throwable $e) {
                    // SQLite 测试环境可能不支持 JSON 索引，忽略
                }
            }
        });

        Schema::table('parking_spaces', function (Blueprint $table) {
            // 区域+状态联合索引：管理端按区域+状态筛选车位的常用条件
            if (!Schema::hasColumn('parking_spaces', 'area') || !Schema::hasColumn('parking_spaces', 'status')) {
                return;
            }
            try {
                $table->index(['area', 'status']);
            } catch (\Throwable $e) {
                // SQLite 测试环境兼容
            }
        });
    }

    public function down(): void
    {
        Schema::table('space_leases', function (Blueprint $table) {
            try {
                $table->dropIndex(['space_ids']);
            } catch (\Throwable $e) {
                // ignore
            }
        });

        Schema::table('parking_spaces', function (Blueprint $table) {
            try {
                $table->dropIndex(['area', 'status']);
            } catch (\Throwable $e) {
                // ignore
            }
        });
    }
};
