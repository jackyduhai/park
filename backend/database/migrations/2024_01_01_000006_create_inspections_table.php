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
        Schema::create('inspections', function (Blueprint $table) {
            $table->string('inspection_id', 32)->primary();
            $table->string('space_id', 20)->comment('巡检车位');
            $table->string('plate_number', 20)->nullable()->comment('车牌号');
            $table->string('vehicle_id', 32)->nullable()->comment('关联车辆ID');
            $table->string('customer_id', 32)->nullable()->comment('关联客户ID');
            $table->string('inspector_id', 32)->comment('巡检员ID');
            $table->string('inspector_name', 50)->nullable()->comment('巡检员姓名（冗余）');
            $table->string('photo_url', 500)->nullable()->comment('照片URL');
            $table->string('photo_key', 200)->nullable()->comment('照片存储Key');
            $table->dateTime('inspect_time')->comment('巡检时间（北京时间）');
            $table->boolean('is_mismatch')->default(false)->comment('是否错配');
            $table->string('mismatch_reason', 200)->nullable()->comment('错配原因');
            $table->boolean('is_temporary')->default(false)->comment('是否临时车辆');
            $table->enum('photo_status', ['active', 'archived'])->default('active')->comment('照片状态');
            $table->date('photo_archive_date')->nullable()->comment('照片归档日期');
            $table->enum('sync_status', ['synced', 'pending'])->default('synced')->comment('同步状态');
            $table->timestamps();
            
            // 外键
            $table->foreign('space_id')->references('space_id')->on('parking_spaces')->onDelete('cascade');
            $table->foreign('inspector_id')->references('inspector_id')->on('inspectors')->onDelete('cascade');
            
            // 索引
            $table->index('space_id');
            $table->index('plate_number');
            $table->index('inspector_id');
            $table->index('inspect_time');
            $table->index('is_mismatch');
            $table->index('photo_status');
            $table->index(['space_id', 'inspect_time']);
            $table->index(['inspector_id', 'inspect_time']);
            $table->index(['plate_number', 'inspect_time']);
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('inspections');
    }
};
