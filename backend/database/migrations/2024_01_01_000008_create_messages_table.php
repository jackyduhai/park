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
        Schema::create('messages', function (Blueprint $table) {
            $table->string('message_id', 32)->primary();
            $table->string('customer_id', 32)->comment('客户ID');
            $table->enum('type', ['expiry_reminder', 'expiry_today', 'mismatch', 'inspection', 'renewal'])
                  ->comment('类型：到期提醒/到期当天/错配/巡检/续费');
            $table->string('title', 100)->comment('标题');
            $table->text('content')->comment('内容');
            $table->boolean('is_read')->default(false)->comment('是否已读');
            $table->timestamp('read_at')->nullable()->comment('阅读时间');
            $table->timestamps();
            
            // 外键
            $table->foreign('customer_id')->references('customer_id')->on('customers')->onDelete('cascade');
            
            // 索引
            $table->index('customer_id');
            $table->index('type');
            $table->index('is_read');
            $table->index(['customer_id', 'is_read']);
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('messages');
    }
};
