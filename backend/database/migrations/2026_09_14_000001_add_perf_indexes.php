<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 性能专项（2026-09-14）索引补全。
 *
 * 背景：实测发现三类高频查询无法命中已有索引：
 *  1. 区域/统计按「车位 + 是否临时 + 时间」过滤（已用天数重算、当日巡检去重），
 *     已有 (space_id, inspect_time) 缺少中间的 is_temporary；
 *  2. 租约列表/到期统计按 status 过滤再按 lease_start_date 排序，
 *     已有 (space_id, status) 与单独的 status 都无法覆盖「status + 排序」组合；
 *  3. 管理端闲置申报按 status 单独筛选，已有 (customer_id, status) 前导列不匹配。
 *
 * 说明：whereDate()/whereMonth() 包裹列导致的索引失效属**代码写法**问题，
 * 已在对应 Controller 改为范围比较（User\InspectionController::grouped、LeaseController::myLeases），
 * 本迁移只补索引，不改查询写法。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->index(['space_id', 'is_temporary', 'inspect_time'], 'idx_inspections_space_temporary_time');
        });

        Schema::table('space_leases', function (Blueprint $table) {
            $table->index(['status', 'lease_start_date'], 'idx_space_leases_status_start');
        });

        Schema::table('leave_requests', function (Blueprint $table) {
            $table->index('status', 'idx_leave_requests_status');
        });
    }

    public function down(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->dropIndex('idx_inspections_space_temporary_time');
        });

        Schema::table('space_leases', function (Blueprint $table) {
            $table->dropIndex('idx_space_leases_status_start');
        });

        Schema::table('leave_requests', function (Blueprint $table) {
            $table->dropIndex('idx_leave_requests_status');
        });
    }
};
