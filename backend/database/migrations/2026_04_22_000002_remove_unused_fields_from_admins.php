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
        Schema::table('admins', function (Blueprint $table) {
            $table->dropColumn(['nickname', 'avatar_url', 'phone', 'email']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('admins', function (Blueprint $table) {
            $table->string('nickname')->nullable()->comment('昵称')->after('password_hash');
            $table->string('avatar_url')->nullable()->comment('头像URL')->after('nickname');
            $table->string('phone')->nullable()->comment('手机号')->after('avatar_url');
            $table->string('email')->nullable()->comment('邮箱')->after('phone');
        });
    }
};
