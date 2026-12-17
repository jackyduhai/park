<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 数据库缓存与原子锁表。
 *
 * 背景：项目原先使用 file 缓存驱动，Cache::lock 依赖本地文件，
 * 在并发下不保证原子性，且多 PHP-FPM worker 之间存在竞态。
 * 切换为 database 驱动后，原子锁通过 cache_locks 表的
 * 主键冲突实现（原子 INSERT），单机/多 worker 场景下可靠，
 * 且无需引入 Redis 新依赖。
 *
 * 部署要求：.env 中 CACHE_DRIVER=database
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cache', function (Blueprint $table) {
            $table->string('key')->primary();
            $table->mediumText('value');
            $table->integer('expiration');
        });

        Schema::create('cache_locks', function (Blueprint $table) {
            $table->string('key')->primary();
            $table->string('owner');
            $table->integer('expiration');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cache_locks');
        Schema::dropIfExists('cache');
    }
};
