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
        Schema::table('inspectors', function (Blueprint $table) {
            $table->string('assignment_mode')->default('whole_areas')->after('status')
                ->comment('负责模式: whole_areas-整个区域, area_spaces-区域内指定车位, cross_spaces-跨区域指定车位');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('inspectors', function (Blueprint $table) {
            $table->dropColumn('assignment_mode');
        });
    }
};
