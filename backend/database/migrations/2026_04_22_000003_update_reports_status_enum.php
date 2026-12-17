<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * P2-10: 原实现 Schema::table()->enum()->change() 需要 doctrine/dbal 且对 enum 支持有限。
 * 这里改用原始 SQL 直接 ALTER TABLE，兼容 MySQL 5.7/8.0 / SQLite（SQLite 下 enum 实际是 TEXT + CHECK）。
 */
return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::connection()->getDriverName();

        if ($driver === 'mysql') {
            DB::statement("ALTER TABLE reports MODIFY COLUMN status ENUM('pending','processing','resolved','rejected') NOT NULL DEFAULT 'pending' COMMENT '处理状态：待处理/处理中/已解决/已驳回'");
        } elseif ($driver === 'sqlite') {
            // SQLite 没有原生 ENUM，status 是 TEXT + CHECK。原建表 CHECK 只含
            // pending/processing/resolved，不含 rejected —— 会导致管理端「驳回上报」
            // 在 SQLite 下永远触发 CHECK 约束 500。SQLite 不支持直接改 CHECK，
            // 取原建表语句替换 CHECK 值列表后重建（保留全部原始列/约束/索引）。
            $rows = DB::select("SELECT sql FROM sqlite_master WHERE type='table' AND name='reports'");
            $createSql = $rows[0]->sql ?? '';
            $oldList = "('pending', 'processing', 'resolved')";
            if ($createSql !== '' && ! str_contains($createSql, 'rejected') && str_contains($createSql, $oldList)) {
                $newSql = str_replace(
                    ['"reports"', $oldList],
                    ['"reports_new_enum"', "('pending', 'processing', 'resolved', 'rejected')"],
                    $createSql
                );
                DB::statement($newSql);
                DB::statement('INSERT INTO reports_new_enum SELECT * FROM reports');
                DB::statement('DROP TABLE reports');
                DB::statement('ALTER TABLE reports_new_enum RENAME TO reports');
            }
        } else {
            if (Schema::hasColumn('reports', 'status')) {
                DB::statement("ALTER TABLE reports ALTER COLUMN status TYPE VARCHAR(20) DEFAULT 'pending'");
            }
        }
    }

    public function down(): void
    {
        $driver = DB::connection()->getDriverName();

        if ($driver === 'mysql') {
            DB::statement("UPDATE reports SET status='processing' WHERE status='rejected'");
            DB::statement("ALTER TABLE reports MODIFY COLUMN status ENUM('pending','processing','resolved') NOT NULL DEFAULT 'pending' COMMENT '处理状态：待处理/处理中/已解决'");
        }
    }
};