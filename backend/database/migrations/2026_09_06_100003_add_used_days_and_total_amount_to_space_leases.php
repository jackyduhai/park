<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Schema;

/**
 * 租赁表新增：
 * - used_days：已使用天数（租户车牌实际停放的天数，按天去重；临时出租的天数不扣减）
 * - total_amount：合同金额（签约 N 天使用额度的总价）
 *
 * 业务口径变更："剩余天数 = total_days - used_days"，签约天数可跨不连续日期使用。
 * 旧的 end_date（start + total_days 生成列）仅作为合同参考截止日保留，
 * 不再用于自动过期判断（避免"不连续使用"的合同被提前判过期）。
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('space_leases', 'used_days')) {
            Schema::table('space_leases', function ($table) {
                $table->unsignedInteger('used_days')->default(0)->after('total_days')->comment('已使用天数（按天去重，租户车牌）');
            });
        }

        if (! Schema::hasColumn('space_leases', 'total_amount')) {
            Schema::table('space_leases', function ($table) {
                $table->decimal('total_amount', 10, 2)->nullable()->after('total_days')->comment('合同金额');
            });
        }

        // 注意：used_days 存量回填不在迁移里做（跨库 SQL 差异大且需按车牌精确匹配），
        // 由 `php artisan leases:recalculate-used-days` 命令统一重算。
    }

    public function down(): void
    {
        if (Schema::hasColumn('space_leases', 'used_days')) {
            Schema::table('space_leases', function ($table) {
                $table->dropColumn('used_days');
            });
        }
        if (Schema::hasColumn('space_leases', 'total_amount')) {
            Schema::table('space_leases', function ($table) {
                $table->dropColumn('total_amount');
            });
        }
    }
};
