<?php
/** 数据一致性审计：used_days vs distinct巡检天数 / 孤儿记录 / 重复request_id / remaining口径 */
require __DIR__ . '/../../backend/vendor/autoload.php';
$app = require __DIR__ . '/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\SpaceLease;
use App\Models\Inspection;
use App\Models\ParkingSpace;

$out = [];
foreach (SpaceLease::all() as $l) {
    $plates = $l->plate_numbers ?? [];
    $ids = $l->allSpaceIds();
    $q = Inspection::whereIn('space_id', $ids)->whereIn('plate_number', $plates)->where('is_temporary', false);
    if ($l->lease_start_date) {
        $q->whereDate('inspect_time', '>=', $l->lease_start_date);
    }
    $distinct = (clone $q)->selectRaw('DATE(inspect_time) d')->distinct()->pluck('d')->count();
    $out[] = [
        'lease' => $l->lease_id,
        'used' => (int) ($l->used_days ?? 0),
        'distinct' => $distinct,
        'total' => $l->total_days,
        'status' => $l->status,
    ];
}
$out[] = ['orphans' => Inspection::whereNotIn('space_id', ParkingSpace::select('space_id'))->count()];
$out[] = ['dup_rid' => Inspection::selectRaw('request_id, COUNT(*) c')->whereNotNull('request_id')->groupBy('request_id')->havingRaw('c > 1')->get()->count()];
$out[] = ['leases_without_space' => SpaceLease::whereNotIn('space_id', ParkingSpace::select('space_id'))->count()];
echo json_encode($out, JSON_UNESCAPED_UNICODE);
