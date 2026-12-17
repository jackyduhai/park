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
        Schema::table('space_leases', function (Blueprint $table) {
            // 添加多车位关联字段（JSON数组存储多个车位ID）
            if (!Schema::hasColumn('space_leases', 'space_ids')) {
                $table->json('space_ids')->nullable()->after('space_id')->comment('关联的多个车位ID');
            }
            
            // 添加多车牌关联字段（JSON数组存储多个车牌号）
            if (!Schema::hasColumn('space_leases', 'plate_numbers')) {
                $table->json('plate_numbers')->nullable()->after('customer_id')->comment('关联的多个车牌号');
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('space_leases', function (Blueprint $table) {
            if (Schema::hasColumn('space_leases', 'space_ids')) {
                $table->dropColumn('space_ids');
            }
            if (Schema::hasColumn('space_leases', 'plate_numbers')) {
                $table->dropColumn('plate_numbers');
            }
        });
    }
};
