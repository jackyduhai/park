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
        Schema::create('space_leases', function (Blueprint $table) {
            $table->string('lease_id', 32)->primary();
            $table->string('space_id', 20)->comment('车位号');
            $table->string('customer_id', 32)->comment('客户ID');
            $table->integer('total_days')->comment('签约总天数');
            $table->date('lease_start_date')->comment('租约开始日期');
            $table->enum('status', ['active', 'expired', 'terminated'])
                  ->default('active')
                  ->comment('状态：生效/过期/终止');
            $table->timestamps();
            
            // 外键
            $table->foreign('space_id')->references('space_id')->on('parking_spaces')->onDelete('cascade');
            $table->foreign('customer_id')->references('customer_id')->on('customers')->onDelete('cascade');
            
            // 索引
            $table->index('space_id');
            $table->index('customer_id');
            $table->index('status');
            $table->index('lease_start_date');
            $table->index(['space_id', 'status']);
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('space_leases');
    }
};
