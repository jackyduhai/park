<?php
/** QA 辅助：清除 C/D 区今天（指定租约）的巡检记录，制造并发扣减竞态窗口 */
require __DIR__ . '/../../backend/vendor/autoload.php';
$app = require __DIR__ . '/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use App\Models\Inspection;
$n = 0;
foreach (['C区-001', 'D区-001'] as $sid) {
    $n += Inspection::where('space_id', $sid)->whereDate('inspect_time', today())->delete();
}
echo "cleared {$n}", PHP_EOL;
