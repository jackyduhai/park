<?php
/** QA 辅助：php _qa_expiring.php [lease_id] [used_days] —— 置租约为临期（默认 L-NORM/58 → remaining=5） */
require __DIR__ . '/../../backend/vendor/autoload.php';
$app = require __DIR__ . '/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$leaseId = $argv[1] ?? 'L-NORM';
$used = (int) ($argv[2] ?? 58);
App\Models\SpaceLease::where('lease_id', $leaseId)->update(['used_days' => $used]);
echo "{$leaseId} used={$used}", PHP_EOL;
