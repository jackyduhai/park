<?php

use App\Http\Controllers\Api\Admin\AdminController;
use App\Http\Controllers\Api\Admin\CustomerController as AdminCustomerController;
use App\Http\Controllers\Api\Admin\InspectionController as AdminInspectionController;
use App\Http\Controllers\Api\Admin\InspectorController as AdminInspectorController;
use App\Http\Controllers\Api\Admin\LeaseController as AdminLeaseController;
use App\Http\Controllers\Api\Admin\MessageController as AdminMessageController;
use App\Http\Controllers\Api\Admin\OperationLogController;
use App\Http\Controllers\Api\Admin\ReportController as AdminReportController;
use App\Http\Controllers\Api\Admin\SpaceController as AdminSpaceController;
use App\Http\Controllers\Api\Admin\StatisticsController as AdminStatisticsController;
use App\Http\Controllers\Api\AreaController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\InspectionController;
use App\Http\Controllers\Api\LeaseController;
use App\Http\Controllers\Api\OcrController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\User\LeaseController as UserLeaseController;
use App\Http\Controllers\Api\User\InspectionController as UserInspectionController;
use App\Http\Controllers\Api\User\MessageController as UserMessageController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Here is where you can register API routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "api" middleware group. Make something great!
|
*/

// 健康检查
Route::get('/health', function () {
    return response()->json(['status' => 'ok', 'message' => 'Service is running']);
});

// 公开接口
Route::prefix('auth')->group(function () {
    // P2-6: 登录接口单独限流，每 IP 每分钟 5 次
    Route::post('/inspector/login', [AuthController::class, 'inspectorLogin'])->middleware('throttle:login');
    Route::post('/customer/login', [AuthController::class, 'customerLogin'])->middleware('throttle:login');
    Route::post('/customer/wechat', [AuthController::class, 'customerWechatLogin'])->middleware('throttle:10,1');
    Route::post('/admin/login', [AuthController::class, 'adminLogin'])->middleware('throttle:login');
});

// 登录采用"手机号+密码"模式；忘记密码由管理员在后台重置，不做短信验证
// （历史方案 send-phone-code / bind-phone 短信接口已按业务决策移除）

// 车主微信手机号授权登录（无需认证），独立限流避免与账号密码登录共享桶
Route::post('/customer/wechat-login', [AuthController::class, 'wechatPhoneLogin'])->middleware('throttle:10,1');

// 公开设置接口 - 关于我们（无需认证，供小程序使用）
Route::get('/settings/about', [\App\Http\Controllers\Api\Admin\SettingController::class, 'getAbout']);

// 管理后台接口（需要管理员权限）- 独立出来，不在 inspector 中间件组内
Route::middleware('admin')->prefix('admin')->group(function () {
    // 区域管理
    Route::get('/areas', [AreaController::class, 'index']);
    Route::post('/areas', [AreaController::class, 'store']);
    Route::get('/areas/{id}', [AreaController::class, 'show']);
    Route::put('/areas/{id}', [AreaController::class, 'update']);
    Route::delete('/areas/{id}', [AreaController::class, 'destroy']);

    // 数据统计
    Route::get('/statistics/dashboard', [AdminStatisticsController::class, 'dashboard']);
    Route::get('/statistics/inspection-trend', [AdminStatisticsController::class, 'inspectionTrend']);
    Route::get('/statistics/inspector-ranking', [AdminStatisticsController::class, 'inspectorRanking']);
    Route::get('/statistics/area-heatmap', [AdminStatisticsController::class, 'areaHeatmap']);
    Route::get('/statistics/expiring-leases', [AdminStatisticsController::class, 'expiringLeases']);
    Route::get('/statistics/space-usage', [AdminStatisticsController::class, 'spaceUsage']);
    Route::get('/statistics/lease-trend', [AdminStatisticsController::class, 'leaseTrend']);

    // 操作日志
    Route::get('/operation-logs', [OperationLogController::class, 'index']);
    Route::get('/operation-logs/types', [OperationLogController::class, 'getOperationTypes']);
    Route::get('/operation-logs/objects', [OperationLogController::class, 'getOperationObjects']);

    // 管理员消息
    Route::get('/messages', [AdminMessageController::class, 'index']);
    Route::get('/messages/unread-count', [AdminMessageController::class, 'getUnreadCount']);
    Route::get('/messages/{id}', [AdminMessageController::class, 'show']);
    Route::put('/messages/{id}/read', [AdminMessageController::class, 'markAsRead']);
    Route::put('/messages/read-all', [AdminMessageController::class, 'markAllAsRead']);
    Route::delete('/messages/{id}', [AdminMessageController::class, 'destroy']);

    // 车位管理
    Route::get('/spaces', [AdminSpaceController::class, 'index']);
    Route::post('/spaces', [AdminSpaceController::class, 'store']);
    // 必须定义在 /spaces/{id} 之前，否则会被通配路由捕获
    Route::get('/spaces/availability', [AdminSpaceController::class, 'availability']);
    // 按车位反查当前生效租约（「新建临时出租」需要 lease_id）
    Route::get('/spaces/{spaceId}/active-lease', [AdminSpaceController::class, 'activeLease']);
    Route::get('/spaces/export', [AdminSpaceController::class, 'export']);
    Route::get('/spaces/{id}', [AdminSpaceController::class, 'show']);
    Route::put('/spaces/{id}', [AdminSpaceController::class, 'update']);
    Route::delete('/spaces/{id}', [AdminSpaceController::class, 'destroy']);
    Route::post('/spaces/batch-import', [AdminSpaceController::class, 'batchImport']);
    Route::post('/spaces/import', [AdminSpaceController::class, 'importExcel']);

    // 租赁管理
    Route::get('/leases', [AdminLeaseController::class, 'index']);
    Route::post('/leases', [AdminLeaseController::class, 'store']);
    // 一体化导入（客户 + 车牌 + 租约）：一行数据直接落一条可用租约
    // 注意：静态路径 /leases/import 必须排在 /leases/{id} 之前，
    // 否则会被通配路由当成 id=import 吞掉（同 /spaces/availability 的教训）
    Route::post('/leases/import', [AdminLeaseController::class, 'importBundle']);
    Route::get('/leases/{id}', [AdminLeaseController::class, 'show']);
    Route::put('/leases/{id}', [AdminLeaseController::class, 'update']);
    Route::post('/leases/{id}', [AdminLeaseController::class, 'update']); // 备选路由
    Route::delete('/leases/{id}', [AdminLeaseController::class, 'destroy']);
    // 兼容 POST/PUT：后台前端历史实现使用 PUT，后端原本只注册 POST 导致 405
    Route::match(['post', 'put'], '/leases/{id}/renew', [AdminLeaseController::class, 'renew']);
    Route::match(['post', 'put'], '/leases/{id}/terminate', [AdminLeaseController::class, 'terminate']);

    // 临时出租与闲置申报（管理员端）
    Route::prefix('temporary-rentals')->group(function () {
        Route::get('/', [\App\Http\Controllers\Api\Admin\TemporaryRentalController::class, 'index']);
        Route::post('/', [\App\Http\Controllers\Api\Admin\TemporaryRentalController::class, 'store']);
        Route::post('/{id}/cancel', [\App\Http\Controllers\Api\Admin\TemporaryRentalController::class, 'cancel']);
    });
    Route::prefix('leave-requests')->group(function () {
        Route::get('/', [\App\Http\Controllers\Api\Admin\LeaveRequestController::class, 'index']);
        Route::post('/{id}/approve', [\App\Http\Controllers\Api\Admin\LeaveRequestController::class, 'approve']);
        Route::post('/{id}/reject', [\App\Http\Controllers\Api\Admin\LeaveRequestController::class, 'reject']);
    });

    // 客户管理
    Route::get('/customers', [AdminCustomerController::class, 'index']);
    Route::post('/customers', [AdminCustomerController::class, 'store']);
    // 注意：静态路径必须注册在带 {id} 的路由之前，否则会被 /customers/{id} 吞掉
    // （历史 bug：POST /customers/import 命中 update('import') → 404）
    Route::post('/customers/import', [AdminCustomerController::class, 'importExcel']);
    Route::get('/customers/export', [AdminCustomerController::class, 'export']);
    Route::get('/customers/{id}', [AdminCustomerController::class, 'show']);
    Route::put('/customers/{id}', [AdminCustomerController::class, 'update']);
    Route::post('/customers/{id}', [AdminCustomerController::class, 'update']); // 备选路由
    Route::delete('/customers/{id}', [AdminCustomerController::class, 'destroy']);
    // 忘记密码：管理员重置客户密码（生成随机初始密码）
    Route::post('/customers/{id}/reset-password', [AdminCustomerController::class, 'resetPassword']);

    // 巡检员管理
    Route::get('/inspectors', [AdminInspectorController::class, 'index']);
    Route::post('/inspectors', [AdminInspectorController::class, 'store']);
    Route::get('/inspectors/{id}', [AdminInspectorController::class, 'show']);
    Route::put('/inspectors/{id}', [AdminInspectorController::class, 'update']);
    Route::delete('/inspectors/{id}', [AdminInspectorController::class, 'destroy']);
    Route::post('/inspectors/{id}/reset-password', [AdminInspectorController::class, 'resetPassword']);

    // 巡检记录管理（注意：export路由必须放在带参数路由之前）
    Route::get('/inspections/export', [AdminInspectionController::class, 'export']);
    Route::get('/inspections', [AdminInspectionController::class, 'index']);
    Route::get('/inspections/{id}', [AdminInspectionController::class, 'show']);
    // 已移除 /inspections/debug/mismatch-stats：指向控制器中不存在的方法（历史死路由，访问必 500），管理端前端无调用方

    // 异常记录管理
    Route::get('/reports', [AdminReportController::class, 'index']);
    Route::get('/reports/export', [AdminReportController::class, 'export']);
    Route::get('/reports/{id}', [AdminReportController::class, 'show']);
    Route::put('/reports/{id}/handle', [AdminReportController::class, 'handle']);

    // 管理员获取当前用户信息
    Route::get('/user', [AuthController::class, 'me']);

    // 关于我们设置
    Route::get('/settings/about', [\App\Http\Controllers\Api\Admin\SettingController::class, 'getAbout']);
    Route::post('/settings/about', [\App\Http\Controllers\Api\Admin\SettingController::class, 'saveAbout']);

    // 管理员账户管理
    Route::get('/admins', [AdminController::class, 'index']);
    Route::post('/admins', [AdminController::class, 'store']);
    Route::get('/admins/current', [AdminController::class, 'getCurrentAdmin']);
    Route::get('/admins/{id}', [AdminController::class, 'show']);
    Route::put('/admins/{id}', [AdminController::class, 'update']);
    Route::delete('/admins/{id}', [AdminController::class, 'destroy']);
    Route::post('/admins/change-password', [AdminController::class, 'changePassword']);
});

// 通用认证接口（全角色共用）：
// BUG-009 修复：/user 与 /logout 原挂在 inspector 中间件组内，车主 token 调用 /user 恒 403，
// 导致小程序「自动登录」对车主永远失败（登录页会因 403 清空本地登录态）。
// me()/logout() 内部自行通过 TokenResolver 解析任意角色并做未登录防护。
Route::get('/user', [AuthController::class, 'me']);
Route::post('/logout', [AuthController::class, 'logout']);

// 巡检员专用接口
Route::middleware(['inspector'])->group(function () {

    // OCR识别
    Route::post('/ocr/recognize', [OcrController::class, 'recognize']);

    // 区域和车位
    Route::get('/areas', [AreaController::class, 'index']);
    Route::get('/areas/{area}/spaces', [AreaController::class, 'spaces']);
    Route::get('/spaces/search', [AreaController::class, 'search']);

    // 巡检记录
    Route::get('/inspections', [InspectionController::class, 'index']);
    Route::post('/inspections', [InspectionController::class, 'store']);
    Route::post('/inspections/upload-photo', [InspectionController::class, 'uploadPhoto']);
    Route::get('/inspections/statistics', [InspectionController::class, 'statistics']);
    Route::get('/inspections/{id}', [InspectionController::class, 'show']);

    // 异常上报
    Route::get('/reports', [ReportController::class, 'index']);
    Route::post('/reports', [ReportController::class, 'store']);
    Route::get('/reports/{id}', [ReportController::class, 'show']);
    Route::patch('/reports/{id}/status', [ReportController::class, 'updateStatus']);

    // 车位闲置上报（巡检员在现场发现车位空置时提交）
    // 注意：必须挂在 /inspector 前缀下，避免与 customer 组的 /leave-requests 同名路由互相覆盖
    Route::prefix('inspector')->group(function () {
        Route::get('/leave-requests/spaces', [\App\Http\Controllers\Api\Inspector\LeaveRequestController::class, 'availableSpaces']);
        Route::get('/leave-requests', [\App\Http\Controllers\Api\Inspector\LeaveRequestController::class, 'index']);
        Route::post('/leave-requests', [\App\Http\Controllers\Api\Inspector\LeaveRequestController::class, 'store']);
    });
});

// 图片代理 - 无需认证，用于解决小程序 HTTPS 限制问题
// 仅允许常见图片扩展名，防止路径穿越和恶意文件类型
Route::get('/inspections/photos/{filename}', [InspectionController::class, 'proxyPhoto'])
    ->middleware('throttle:120,1')
    ->where('filename', '[A-Za-z0-9_\-\.]+\.(jpg|jpeg|png|gif|webp)');

// 车主端认证接口 - 只使用 customer 中间件（auth:sanctum 使用的是 users provider，不匹配）
Route::middleware('customer')->group(function () {
    // 消息通知
    Route::get('/messages', [UserMessageController::class, 'index']);
    Route::get('/messages/unread-count', [UserMessageController::class, 'getUnreadCount']);
    Route::put('/messages/{id}/read', [UserMessageController::class, 'markAsRead']);
    Route::put('/messages/read-all', [UserMessageController::class, 'markAllAsRead']);
    // 删除/清空消息（注意：静态路径 read-all 与 {id} 路由的顺序）
    Route::delete('/messages', [UserMessageController::class, 'destroyAll']);
    Route::delete('/messages/{id}', [UserMessageController::class, 'destroy']);

    // 租赁信息（注意：静态路径 statistics 必须注册在带 {id} 参数的路由之前，否则会被吞掉）
    Route::get('/leases/my', [LeaseController::class, 'myLeases']);
    Route::get('/leases/statistics', [LeaseController::class, 'statistics']);
    Route::get('/leases/{id}', [LeaseController::class, 'show']);

    // 闲置申报（车主端提交/查询/撤销）
    Route::prefix('leave-requests')->group(function () {
        // 通知摘要：静态路径必须排在带 {id} 的路由之前（同 /leases/statistics 的教训）
        Route::get('/notice', [\App\Http\Controllers\Api\User\LeaveRequestController::class, 'notice']);
        Route::get('/', [\App\Http\Controllers\Api\User\LeaveRequestController::class, 'index']);
        Route::post('/', [\App\Http\Controllers\Api\User\LeaveRequestController::class, 'store']);
        Route::post('/{id}/cancel', [\App\Http\Controllers\Api\User\LeaveRequestController::class, 'cancel']);
    });
});

// 注：消息接口仅对车主开放（messages 表按 customer_id 归属）。
// 巡检员的消息功能在小程序端做本地空态处理，避免与 customer 中间件的同名路由冲突。

// 车主端接口 - 使用 customer guard
Route::middleware('customer')->prefix('user')->group(function () {
    // 租赁信息
    Route::get('/leases', [UserLeaseController::class, 'index']);
    Route::get('/leases/{id}', [UserLeaseController::class, 'show']);
    // 通过space_id获取租赁详情（车主查看车位详情用）
    Route::get('/spaces/{spaceId}/lease', [UserLeaseController::class, 'getBySpaceId']);

    // 巡检记录
    Route::get('/inspections', [UserInspectionController::class, 'index']);
    // 按天分组的巡检记录（车主首页核心展示）
    // 注意：必须注册在 /inspections/{id} 之前，否则 {id} 会吞掉 "grouped" 字面量
    Route::get('/inspections/grouped', [UserInspectionController::class, 'grouped']);

    // 消息通知
    Route::get('/messages', [UserMessageController::class, 'index']);
    Route::put('/messages/{id}/read', [UserMessageController::class, 'markAsRead']);
});

// 密码重置 - 支持巡检员和车主（控制器内部验证token），加限流防止暴力枚举
Route::post('/user/reset-password', [AuthController::class, 'resetPassword'])->middleware('throttle:5,1');
