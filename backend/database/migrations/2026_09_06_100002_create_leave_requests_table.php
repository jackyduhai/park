<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 租户闲置申报表：
 * 租户在小程序申报某日期范围不使用车位，管理员审批通过后
 * 生成临时出租窗口（temporary_rentals），保障租户权益并提高车位利用率。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('leave_requests', function (Blueprint $table) {
            $table->string('request_id', 40)->primary()->comment('申报ID');
            $table->string('customer_id', 40)->comment('申报租户');
            $table->string('space_id', 20)->comment('车位ID');
            $table->string('lease_id', 40)->nullable()->comment('关联租约');
            $table->date('start_date')->comment('闲置开始日期');
            $table->date('end_date')->comment('闲置结束日期');
            $table->string('reason', 200)->nullable()->comment('原因');
            $table->string('status', 20)->default('pending')->comment('状态：pending/approved/rejected/cancelled');
            $table->string('reviewed_by', 32)->nullable()->comment('审批管理员');
            $table->timestamp('reviewed_at')->nullable()->comment('审批时间');
            $table->string('review_note', 200)->nullable()->comment('审批备注');
            $table->string('rental_id', 40)->nullable()->comment('审批通过后生成的临时出租ID');
            $table->timestamps();

            $table->index(['customer_id', 'status']);
            $table->index(['space_id', 'start_date', 'end_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('leave_requests');
    }
};
