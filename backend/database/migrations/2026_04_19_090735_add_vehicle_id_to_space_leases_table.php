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
        Schema::table('space_leases', function (Blueprint $table) {
            if (!Schema::hasColumn('space_leases', 'vehicle_id')) {
                $table->string('vehicle_id', 32)->nullable()->after('plate_numbers')->comment('主车辆ID');
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('space_leases', function (Blueprint $table) {
            if (Schema::hasColumn('space_leases', 'vehicle_id')) {
                $table->dropColumn('vehicle_id');
            }
        });
    }
};
