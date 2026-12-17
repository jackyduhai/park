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
        Schema::create('reports', function (Blueprint $table) {
            $table->string('report_id', 32)->primary();
            $table->string('inspector_id', 32)->comment('巡检员ID');
            $table->string('space_id', 20)->comment('车位号');
            $table->enum('type', ['occupied', 'damaged', 'other'])
                  ->comment('类型：被占用/设施损坏/其他');
            $table->json('photos')->nullable()->comment('照片数组');
            $table->text('description')->nullable()->comment('文字描述');
            $table->enum('status', ['pending', 'processing', 'resolved'])
                  ->default('pending')
                  ->comment('处理状态：待处理/处理中/已解决');
            $table->string('handled_by', 32)->nullable()->comment('处理人ID');
            $table->text('handle_note')->nullable()->comment('处理备注');
            $table->timestamp('handled_at')->nullable()->comment('处理时间');
            $table->timestamps();
            
            // 外键
            $table->foreign('inspector_id')->references('inspector_id')->on('inspectors')->onDelete('cascade');
            $table->foreign('space_id')->references('space_id')->on('parking_spaces')->onDelete('cascade');
            
            // 索引
            $table->index('inspector_id');
            $table->index('space_id');
            $table->index('status');
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('reports');
    }
};
