<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * 闲置申报：支持多来源上报。
 *
 * 业务背景：租户实际不会主动申报闲置，真实发现场景是巡检员在现场发现车位长期空置。
 * 因此在 customer 自助申报之外，增加 inspector 人工上报与 system 自动识别两个来源，
 * 三者的单据统一落在 leave_requests，共用同一套管理员审批链路。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            // 上报来源类型：customer=租户自助 / inspector=巡检员上报 / system=系统自动识别
            $table->string('reporter_type', 16)->nullable()->comment('上报来源类型：customer/inspector/system')
                ->after('customer_id');
            // inspector 来源记录 inspector_id；system 来源固定为 'system'
            $table->string('reporter_id', 40)->nullable()->comment('上报人ID（巡检员ID或system）')
                ->after('reporter_type');
            $table->string('reporter_name', 50)->nullable()->comment('上报人姓名（冗余，便于列表直接展示）')
                ->after('reporter_id');
            // 自动识别依据：如「连续5天未检出租户车辆停放」
            $table->string('evidence', 200)->nullable()->comment('上报依据说明')
                ->after('reporter_name');

            $table->index(['reporter_type', 'status']);
            $table->index('reporter_id');
        });

        // 历史数据回填：既有多条记录均由租户端产生
        \DB::table('leave_requests')
            ->whereNull('reporter_type')
            ->update(['reporter_type' => 'customer']);
    }

    public function down(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->dropIndex(['reporter_type', 'status']);
            $table->dropIndex(['reporter_id']);
            $table->dropColumn(['reporter_type', 'reporter_id', 'reporter_name', 'evidence']);
        });
    }
};
