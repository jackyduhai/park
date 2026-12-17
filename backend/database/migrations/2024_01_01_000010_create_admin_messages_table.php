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
        Schema::create('admin_messages', function (Blueprint $table) {
            $table->string('message_id', 32)->primary();
            $table->string('admin_id', 32)->nullable()->comment('管理员ID，null表示所有管理员');
            $table->enum('type', ['system', 'notification', 'alert'])
                  ->default('notification')
                  ->comment('类型：系统消息/通知/告警');
            $table->string('title', 100)->comment('标题');
            $table->text('content')->comment('内容');
            $table->string('related_object', 50)->nullable()->comment('关联对象类型');
            $table->string('related_object_id', 32)->nullable()->comment('关联对象ID');
            $table->boolean('is_read')->default(false)->comment('是否已读');
            $table->timestamp('read_at')->nullable()->comment('阅读时间');
            $table->timestamps();

            // 索引
            $table->index('admin_id');
            $table->index('type');
            $table->index('is_read');
            $table->index(['admin_id', 'is_read']);
            $table->index('created_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('admin_messages');
    }
};
