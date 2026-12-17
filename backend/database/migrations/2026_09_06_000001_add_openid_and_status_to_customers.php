<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * 补齐 customers 表缺失的列：
 * - openid：微信登录（wechatPhoneLogin / customerWechatLogin）会写入，模型 fillable 已包含但建表迁移遗漏
 * - status：管理后台创建/更新客户时写入 'active'，缺失会导致 SQL 报错
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('customers', 'openid')) {
            Schema::table('customers', function ($table) {
                $table->string('openid', 64)->nullable()->after('phone')->index();
            });
        }

        if (! Schema::hasColumn('customers', 'status')) {
            Schema::table('customers', function ($table) {
                $table->string('status', 20)->default('active')->after('openid');
            });
        }
    }

    public function down(): void
    {
        // 不回滚（补列操作，删除会丢数据）
    }
};
