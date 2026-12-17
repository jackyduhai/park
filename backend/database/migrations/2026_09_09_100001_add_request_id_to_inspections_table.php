<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * B-03 修复：巡检表增加客户端幂等键 request_id
 *
 * 小程序端提交巡检时已携带 request_id（车位_车牌_秒级时间戳），
 * 服务端此前完全忽略该字段。本迁移为其建立唯一索引作为幂等兜底：
 * MySQL / SQLite 的唯一索引均允许多个 NULL，因此历史数据不受影响。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->string('request_id', 64)->nullable()->after('is_temporary');
            $table->unique('request_id', 'inspections_request_id_unique');
        });
    }

    public function down(): void
    {
        Schema::table('inspections', function (Blueprint $table) {
            $table->dropUnique('inspections_request_id_unique');
            $table->dropColumn('request_id');
        });
    }
};
