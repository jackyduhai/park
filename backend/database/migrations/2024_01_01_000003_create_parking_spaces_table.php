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
        Schema::create('parking_spaces', function (Blueprint $table) {
            $table->string('space_id', 20)->primary()->comment('车位编号');
            $table->string('area', 50)->comment('所属区域');
            $table->string('location_desc', 200)->nullable()->comment('位置描述');
            $table->enum('status', ['vacant', 'leased', 'maintenance', 'disabled'])
                  ->default('vacant')
                  ->comment('状态：空闲/已租/维修中/停用');
            $table->timestamps();
            
            // 索引
            $table->index('area');
            $table->index('status');
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('parking_spaces');
    }
};
