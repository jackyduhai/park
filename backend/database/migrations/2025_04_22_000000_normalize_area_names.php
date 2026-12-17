<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Run the migrations.
     * 统一区域名称格式，全部添加"区"后缀
     */
    public function up(): void
    {
        // 获取所有车位，统一区域名称格式
        $spaces = DB::table('parking_spaces')->get();
        
        foreach ($spaces as $space) {
            $area = $space->area;
            
            // 如果区域名称不以"区"结尾，添加"区"
            if (!str_ends_with($area, '区')) {
                DB::table('parking_spaces')
                    ->where('space_id', $space->space_id)
                    ->update(['area' => $area . '区']);
                
                echo "Updated space {$space->space_id}: area '{$area}' -> '{$area}区'\n";
            }
        }
        
        echo "Area names normalization completed.\n";
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        // 回滚操作：移除"区"后缀
        $spaces = DB::table('parking_spaces')->get();
        
        foreach ($spaces as $space) {
            $area = $space->area;
            
            // 如果区域名称以"区"结尾，移除"区"
            if (str_ends_with($area, '区')) {
                $newArea = substr($area, 0, -1);
                DB::table('parking_spaces')
                    ->where('space_id', $space->space_id)
                    ->update(['area' => $newArea]);
            }
        }
    }
};
