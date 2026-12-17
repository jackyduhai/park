<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 临时出租授权表：
 * 租户请假/闲置期间，管理员将车位在指定日期范围对外临时出租。
 * 命中本表的（车位+日期+车牌）在错配检测中视为正常通行，不消耗租户使用天数。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('temporary_rentals', function (Blueprint $table) {
            $table->string('rental_id', 40)->primary()->comment('临时出租ID');
            $table->string('space_id', 20)->comment('车位ID');
            $table->string('lease_id', 40)->nullable()->comment('关联租约（租户车位的临时出租）');
            $table->date('start_date')->comment('开始日期');
            $table->date('end_date')->comment('结束日期');
            $table->json('plate_numbers')->nullable()->comment('授权车牌（可后补）');
            $table->string('temp_customer_name', 50)->nullable()->comment('临时租用人');
            $table->string('temp_customer_phone', 20)->nullable()->comment('临时租用人电话');
            $table->string('status', 20)->default('active')->comment('状态：active/cancelled');
            $table->string('created_by', 32)->nullable()->comment('创建管理员');
            $table->text('remark')->nullable()->comment('备注');
            $table->timestamps();

            $table->index(['space_id', 'start_date', 'end_date']);
            $table->index('status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('temporary_rentals');
    }
};
