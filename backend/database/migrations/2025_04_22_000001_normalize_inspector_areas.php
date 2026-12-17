<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Run the migrations.
     * 统一巡检员的assigned_areas格式，添加"区"后缀
     */
    public function up(): void
    {
        $inspectors = DB::table('inspectors')->get();
        
        foreach ($inspectors as $inspector) {
            $assignedAreas = json_decode($inspector->assigned_areas, true) ?? [];
            
            if (!is_array($assignedAreas)) {
                $assignedAreas = [];
            }
            
            // 将每个区域名称添加"区"后缀
            $normalizedAreas = [];
            foreach ($assignedAreas as $area) {
                // 如果区域名称不以"区"结尾，添加"区"
                if (!str_ends_with($area, '区')) {
                    $normalizedAreas[] = $area . '区';
                    echo "Inspector {$inspector->inspector_id}: '$area' -> '{$area}区'\n";
                } else {
                    $normalizedAreas[] = $area;
                }
            }
            
            // 更新数据库
            DB::table('inspectors')
                ->where('inspector_id', $inspector->inspector_id)
                ->update(['assigned_areas' => json_encode($normalizedAreas)]);
        }
        
        echo "Inspector areas normalization completed.\n";
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        $inspectors = DB::table('inspectors')->get();
        
        foreach ($inspectors as $inspector) {
            $assignedAreas = json_decode($inspector->assigned_areas, true) ?? [];
            
            if (!is_array($assignedAreas)) {
                $assignedAreas = [];
            }
            
            // 移除"区"后缀
            $originalAreas = [];
            foreach ($assignedAreas as $area) {
                if (str_ends_with($area, '区')) {
                    $originalAreas[] = substr($area, 0, -1);
                } else {
                    $originalAreas[] = $area;
                }
            }
            
            DB::table('inspectors')
                ->where('inspector_id', $inspector->inspector_id)
                ->update(['assigned_areas' => json_encode($originalAreas)]);
        }
    }
};
