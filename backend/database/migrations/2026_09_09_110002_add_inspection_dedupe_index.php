<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 热路径性能索引。
 *
 * 巡检提交时的「当日去重判定」查询条件为：
 *   space_id IN (租约全部车位) + plate_number IN (租约全部车牌)
 *   + is_temporary = 0 + inspect_time 当日范围
 *
 * 原有 (space_id, inspect_time) / (plate_number, inspect_time)
 * 只能命中前缀，数据量增长后（10 倍/100 倍）每次打卡的去重
 * 判定都会退化为较大范围扫描。本索引完整覆盖该查询的等值列，
 * inspect_time 范围作为第三列范围内扫描，代价极低。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->index(['space_id', 'plate_number', 'inspect_time'], 'idx_inspection_dedupe');
        });
    }

    public function down(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->dropIndex('idx_inspection_dedupe');
        });
    }
};
