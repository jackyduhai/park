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
        Schema::create('operation_logs', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('user_id')->comment('操作用户ID');
            $table->string('user_type', 20)->comment('用户类型：admin/inspector');
            $table->string('operation_type', 20)->comment('操作类型：create/update/delete/login/logout/export/import');
            $table->string('operation_object', 50)->comment('操作对象：customer/space/lease/inspector等');
            $table->string('object_id', 32)->nullable()->comment('对象ID');
            $table->json('old_values')->nullable()->comment('变更前的值');
            $table->json('new_values')->nullable()->comment('变更后的值');
            $table->string('ip_address', 45)->nullable()->comment('IP地址');
            $table->text('user_agent')->nullable()->comment('用户代理');
            $table->timestamps();

            // 索引
            $table->index('user_id');
            $table->index('user_type');
            $table->index('operation_type');
            $table->index('operation_object');
            $table->index('object_id');
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('operation_logs');
    }
};
