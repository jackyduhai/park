<?php
/** QA 辅助：创建 must_change_password=true 的客户，用于强制改密流测试 */
require __DIR__ . '/../../backend/vendor/autoload.php';
$app = require __DIR__ . '/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$c = App\Models\Customer::firstOrNew(['customer_id' => 'C-MP-001']);
$c->phone = '13900139004'; $c->name = '强改密客户'; $c->status = 'active';
$c->password = 'Cust@123456'; $c->must_change_password = true;
$c->save();
echo 'C-MP-001 ready', PHP_EOL;
