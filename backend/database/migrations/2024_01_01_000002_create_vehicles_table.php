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
        Schema::create('vehicles', function (Blueprint $table) {
            $table->string('vehicle_id', 32)->primary();
            $table->string('customer_id', 32)->comment('客户ID');
            $table->string('plate_number', 20)->unique()->comment('车牌号');
            $table->string('color', 20)->nullable()->comment('车身颜色');
            $table->string('vehicle_type', 20)->nullable()->comment('车辆类型');
            $table->timestamps();
            
            // 外键
            $table->foreign('customer_id')->references('customer_id')->on('customers')->onDelete('cascade');
            
            // 索引
            $table->index('customer_id');
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('vehicles');
    }
};
