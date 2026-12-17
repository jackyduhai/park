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
            if (!Schema::hasColumn('inspectors', 'assigned_spaces')) {
                $table->json('assigned_spaces')->nullable()->after('assigned_areas')->comment('分配的具体车位ID列表');
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('inspectors', function (Blueprint $table) {
            if (Schema::hasColumn('inspectors', 'assigned_spaces')) {
                $table->dropColumn('assigned_spaces');
            }
        });
    }
};
