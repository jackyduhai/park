<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * B-05 修复：业务凭证数据的外键从 CASCADE 改为 RESTRICT
 *
 * 原约束下，删除车位/巡检员/客户会级联静默物理删除：
 * - parking_spaces → space_leases / inspections / reports（删车位 = 删光历史凭证）
 * - inspectors → inspections / reports（删巡检员 = 删光其全部巡检记录）
 * - customers → space_leases（删客户 = 删光其租约）
 *
 * 凭证类数据（租约、巡检、异常上报）必须 RESTRICT：存在引用时禁止删除主记录。
 * messages → customers 的 CASCADE 保留（通知消息属可丢弃数据）。
 * vehicles → customers 的 CASCADE 保留（车辆是客户的从属数据）。
 *
 * 注意：SQLite 无法在线修改外键，本迁移仅对 MySQL（生产）执行；
 * SQLite 测试环境默认关闭外键，行为不受影响。
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            return;
        }

        Schema::table('space_leases', function (Blueprint $table) {
            $table->dropForeign(['space_id']);
            $table->foreign('space_id')
                ->references('space_id')->on('parking_spaces')
                ->onDelete('restrict');
            $table->dropForeign(['customer_id']);
            $table->foreign('customer_id')
                ->references('customer_id')->on('customers')
                ->onDelete('restrict');
        });

        Schema::table('inspections', function (Blueprint $table) {
            $table->dropForeign(['space_id']);
            $table->foreign('space_id')
                ->references('space_id')->on('parking_spaces')
                ->onDelete('restrict');
            $table->dropForeign(['inspector_id']);
            $table->foreign('inspector_id')
                ->references('inspector_id')->on('inspectors')
                ->onDelete('restrict');
        });

        Schema::table('reports', function (Blueprint $table) {
            $table->dropForeign(['space_id']);
            $table->foreign('space_id')
                ->references('space_id')->on('parking_spaces')
                ->onDelete('restrict');
            $table->dropForeign(['inspector_id']);
            $table->foreign('inspector_id')
                ->references('inspector_id')->on('inspectors')
                ->onDelete('restrict');
        });
    }

    public function down(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            return;
        }

        Schema::table('space_leases', function (Blueprint $table) {
            $table->dropForeign(['space_id']);
            $table->foreign('space_id')
                ->references('space_id')->on('parking_spaces')
                ->onDelete('cascade');
            $table->dropForeign(['customer_id']);
            $table->foreign('customer_id')
                ->references('customer_id')->on('customers')
                ->onDelete('cascade');
        });

        Schema::table('inspections', function (Blueprint $table) {
            $table->dropForeign(['space_id']);
            $table->foreign('space_id')
                ->references('space_id')->on('parking_spaces')
                ->onDelete('cascade');
            $table->dropForeign(['inspector_id']);
            $table->foreign('inspector_id')
                ->references('inspector_id')->on('inspectors')
                ->onDelete('cascade');
        });

        Schema::table('reports', function (Blueprint $table) {
            $table->dropForeign(['space_id']);
            $table->foreign('space_id')
                ->references('space_id')->on('parking_spaces')
                ->onDelete('cascade');
            $table->dropForeign(['inspector_id']);
            $table->foreign('inspector_id')
                ->references('inspector_id')->on('inspectors')
                ->onDelete('cascade');
        });
    }
};
