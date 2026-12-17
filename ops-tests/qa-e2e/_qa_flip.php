<?php
/** QA 辅助：把 L-EXPIRING 置为额度刚好用完（used=total=10），用于测试巡检触发的 expired 翻转 */
require __DIR__ . '/../../backend/vendor/autoload.php';
$app = require __DIR__ . '/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
App\Models\SpaceLease::where('lease_id', 'L-EXPIRING')->update(['used_days' => 10]);
echo 'L-EXPIRING used=10/10', PHP_EOL;
