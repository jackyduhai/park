<?php
require __DIR__ . '/../../backend/vendor/autoload.php';
$app = require __DIR__ . '/../../backend/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
echo json_encode([
    'spaces' => App\Models\ParkingSpace::count(),
    'customers' => App\Models\Customer::count(),
    'inspections' => App\Models\Inspection::whereDate('inspect_time', now()->toDateString())->count(),
]);
