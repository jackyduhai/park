<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * 添加 end_date 生成列以支持 MySQL 原生 SQL 查询
     * 修复 P1-2: 之前用 SQLite 的 date(..., '+' || ... || ' days') 在 MySQL 必然报错
     */
    public function up(): void
    {
        // MySQL 支持生成列（GENERATED ... STORED），索引可建在生成列上
        // SQLite 暂未生成列支持，作为兼容性占位
        $driver = DB::connection()->getDriverName();

        if ($driver === 'mysql') {
            // STORED 生成列支持索引，MySQL 端写入时由 DB 自动计算（应用层不显式 INSERT end_date）
            DB::statement('ALTER TABLE space_leases ADD COLUMN end_date DATE GENERATED ALWAYS AS (DATE_ADD(lease_start_date, INTERVAL total_days DAY)) STORED');
            DB::statement('CREATE INDEX idx_space_leases_end_date ON space_leases (end_date)');
            DB::statement('CREATE INDEX idx_space_leases_status_end ON space_leases (status, end_date)');
        } elseif ($driver === 'sqlite') {
            // SQLite 不支持 STORED GENERATED COLUMN 在 3.x 之前的版本，
            // 使用 nullable 普通列，由应用层在写入时填充
            if (! Schema::hasColumn('space_leases', 'end_date')) {
                Schema::table('space_leases', function ($table) {
                    $table->date('end_date')->nullable()->after('lease_start_date');
                });
            }
        } else {
            // 其他数据库降级为普通列
            if (! Schema::hasColumn('space_leases', 'end_date')) {
                Schema::table('space_leases', function ($table) {
                    $table->date('end_date')->nullable()->after('lease_start_date');
                });
            }
        }
    }

    public function down(): void
    {
        $driver = DB::connection()->getDriverName();

        if (in_array($driver, ['mysql'], true)) {
            // 先 DROP INDEX（MySQL 8 支持 IF EXISTS），再 DROP COLUMN
            try {
                DB::statement('DROP INDEX idx_space_leases_status_end ON space_leases');
            } catch (\Throwable $e) { /* 可能已不存在 */ }
            try {
                DB::statement('DROP INDEX idx_space_leases_end_date ON space_leases');
            } catch (\Throwable $e) { /* 可能已不存在 */ }
            DB::statement('ALTER TABLE space_leases DROP COLUMN end_date');
        } else {
            if (Schema::hasColumn('space_leases', 'end_date')) {
                Schema::table('space_leases', function ($table) {
                    $table->dropColumn('end_date');
                });
            }
        }
    }
};