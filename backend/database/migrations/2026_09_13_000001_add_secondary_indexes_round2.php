<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 第九轮治理（2026-09-13）索引补全：补齐高频筛选列的次级索引。
 *
 * 已存在的索引见 2024_01_01 创建迁移与 2026_09_09 / 2026_09_10 索引迁移。
 * 本轮补齐此前遗漏的次级索引：
 *  - inspections.is_temporary：已用天数重算（RemainingDaysCalculator）高频按该列过滤；
 *  - inspections.customer_id：车主端 / 报表按客户统计巡检；
 *  - space_leases.vehicle_id：租约列表 / 导出加载车辆关系。
 *
 * 外键缺口（inspections.vehicle_id、inspections.customer_id、space_leases.vehicle_id
 * 缺少外键）因涉及存量数据一致性，作为建议登记在 QA 文档，不在本迁移自动补齐。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->index('is_temporary');
            $table->index('customer_id');
        });

        Schema::table('space_leases', function (Blueprint $table) {
            $table->index('vehicle_id');
        });
    }

    public function down(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->dropIndex(['is_temporary']);
            $table->dropIndex(['customer_id']);
        });

        Schema::table('space_leases', function (Blueprint $table) {
            $table->dropIndex(['vehicle_id']);
        });
    }
};
