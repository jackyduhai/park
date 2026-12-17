# 智慧停车巡检系统 — 全链路质量测试报告（综合版）

> **报告生成时间**: 2026-09-08  
> **测试环境**: Laravel 10.50.2 + PHP 8.1.34 + SQLite (testing.sqlite) / MySQL (生产)  
> **服务地址**: http://127.0.0.1:8099  
> **测试方法**: 静态代码审查 + 自动化功能/集成/安全测试  
> **审查范围**: 路由中间件、认证授权、巡检、租赁、异常上报、消息、区域、车位、定时任务、小程序端  
> **统计**: P0 ×2，P1 ×6，P2 ×10，P3 ×12，合计 **30 项问题**

---

## 一、严重等级说明

| 等级 | 含义 | 处置建议 |
|------|------|----------|
| P0 | 致命：核心接口必现 500 / 功能完全不可用 | 上线前必须修复 |
| P1 | 严重：越权、数据错误、必现 500 的特定路径 | 上线前必须修复 |
| P2 | 中等：并发/安全/逻辑缺陷，特定条件下触发 | 尽快修复 |
| P3 | 轻微：死代码、映射错误、一致性、可枚举性 | 排期优化 |

---

## 二、P0 致命问题（共 2 项）

### P0-1 未定义类 `AppSupportIds` 导致 4 处核心接口必现 500

- **文件 / 行号**：
  - `app/Services/LeaveRequestService.php:80` → `'request_id' => AppSupportIds::make('LR')`
  - `app/Http/Controllers/Api/InspectorController.php:228` → `'inspection_id' => AppSupportIds::make('I')`
  - `app/Http/Controllers/Api/Admin/LeaveRequestController.php:69` → `'rental_id' => AppSupportIds::make('TR')`
  - `app/Http/Controllers/Api/Admin/TemporaryRentalController.php:60` → `'rental_id' => AppSupportIds::make('TR')`
- **严重程度**：P0
- **问题描述**：代码调用全局类 `AppSupportIds::make(...)`，但项目中不存在该类。运行时将抛出 `\Error: Class "AppSupportIds" not found`，对应接口直接返回 HTTP 500。实际 ID 生成器为 `app/Support/Ids.php`（`namespace App\Support; class Ids`）。
- **根因分析**：类名拼写错误，错误地将 `App\Support\Ids` 写成连写全局类 `AppSupportIds`。
- **受影响接口（均为核心业务）**：
  - 巡检员提交巡检记录
  - 客户/巡检员提交闲置申报
  - 管理员审批闲置申报
  - 管理员创建临时出租
- **修复建议**：将上述 4 处全部改为 `App\Support\Ids::make(...)`（或顶部 `use App\Support\Ids;` 后用 `Ids::make(...)`）。

### P0-2 车主消息查询使用错误主键，消息功能完全失效

- **模块**: `app/Http/Controllers/Api/MessageController.php`
- **文件行号**: 第 30 行、第 56 行
- **严重程度**：P0
- **问题描述**: `Message::where('customer_id', $customer->id)` 中，`$customer->id` 对 `Customer` 模型返回 `null`（主键为 `customer_id`，非自增 `id`）。导致消息查询条件变为 `WHERE customer_id IS NULL`，车主消息列表与未读计数恒为 0。
- **复现步骤**:
  1. 车主登录
  2. 调用 `GET /api/messages`
  3. 返回 `list: []`，`unread_count: 0`（即使数据库存在该客户的消息）
- **根因**: 误用默认 `id` 属性，未使用模型主键 `customer_id`。
- **修复建议**: 将 `$customer->id` 改为 `$customer->customer_id`。
- **影响**: 车主端消息功能完全失效。

---

## 三、P1 严重问题（共 6 项）

### P1-1 `CustomerMiddleware` 缺少禁用账户校验（越权访问风险）

- **文件 / 行号**：`app/Http/Middleware/CustomerMiddleware.php`
- **严重程度**：P1
- **问题描述**：同仓 `AdminMiddleware` 与 `InspectorMiddleware` 均实现了 `isEnabled()` / `status !== 'active'` 的禁用账户拦截；而 `CustomerMiddleware` 仅判断当前用户是否为 `Customer` 实例，未校验账户是否被禁用。被禁用的客户仍可凭旧 token 访问所有 `/customer/*` 接口。
- **根因分析**：中间件实现不一致，遗漏了与 admin/inspector 对称的禁用校验分支。
- **修复建议**：在 `CustomerMiddleware` 中补充 `if (!$customer->isEnabled()) return 401/403` 逻辑，与另两个中间件保持一致。

### P1-2 `Admin/ReportController` 关键词搜索引用不存在的 `space_no` 列 → 500

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/ReportController.php:41-47`（`index` 关键词过滤）
- **严重程度**：P1
- **问题描述**：`index` 处理 `keyword` 时执行 `whereHas('space', fn($q) => $q->where('space_no', 'like', "%$keyword%"))`。但 `parking_spaces` 表实际字段为 `space_id / area / location_desc / status`（无 `space_no` 列）。携带 `keyword` 请求异常上报列表会触发 SQL 错误，直接 500。
- **根因分析**：将模型访问器/展示字段当作数据库列进行 `where` 查询。
- **修复建议**：改为基于真实列查询，例如 `where('space_id', 'like', ...)` 或 `where('location_desc', 'like', ...)`。

### P1-3 剩余天数 / 过期语义不一致：额度口径 vs `end_date` 时间口径冲突

- **严重程度**：P1
- **问题描述**：系统对"租赁剩余/过期"存在两套相互矛盾的口径：
  1. **额度口径（真实业务规则）**：`remaining_days = total_days - used_days`，用完即过期，与 `end_date` 无关。
  2. **时间口径（矛盾实现）**：大量位置用 `Carbon::parse(end_date) - today` 或 `lease_start_date + total_days` 计算剩余/过期，包括 `User/LeaseController::getBySpaceId`、`Admin/LeaseController::show/index`、`LeaseService::calculateRemainingDays`、`Admin/StatisticsController::expiringLeases`、`Api/AreaController::spaces` 等。
- **根因分析**：业务定义是"额度制"，但大量历史代码沿用了"自然到期（end_date）"的旧假设，二者从未统一。
- **修复建议**：明确唯一权威口径（推荐以"额度用尽即过期"为准），统一所有 `remaining_days` / `isExpired` / `expiring` 计算到 `SpaceLease::remaining_days` 访问器或 `RemainingDaysCalculator`，删除散落的时间口径计算。
- **联动风险**：该 bug 影响管理员仪表盘、车主端我的租赁、区域列表、统计报表等多个模块的数据一致性，属于跨模块联动 bug。

### P1-4 多车位租赁 `used_days` 扣减逻辑错误

- **模块**: `app/Http/Controllers/Api/InspectionController.php`（`store` 方法）
- **文件行号**: 第 311–324 行
- **严重程度**：P1
- **问题描述**: 巡检创建后，`used_days` 去重检查使用 `$matchedLease->space_id`（主车位），而非实际巡检车位 `$request->space_id`。对于多车位租赁，在附属车位巡检时，去重查询的是主车位的巡检记录，导致同一附属车位一天内多次巡检时 `used_days` 被重复扣减。
- **复现步骤**:
  1. 创建多车位租赁：space_id=A-102，space_ids=[B-101]。
  2. 对 B-101 做两次巡检（同一车牌、同一天）。
  3. 查询租赁 `used_days` 应为 1，实际为 2。
- **根因**: `where('space_id', $matchedLease->space_id)` 应改为 `where('space_id', $request->space_id)`。
- **修复建议**: 将去重查询的 `space_id` 条件改为实际巡检车位。
- **影响**: 租户使用天数被多扣，可能导致租约提前过期或金额计算错误。

### P1-5 管理员异常上报列表硬编码 `occupied`

- **模块**: `app/Http/Controllers/Api/Admin/ReportController.php`
- **文件行号**: 第 20 行
- **严重程度**：P1
- **问题描述**: `index()` 方法硬编码 `->where('type', 'occupied')`，导致管理员只能看到车辆信息不符的上报，损坏（damaged）和其他（other）类型上报被过滤掉。
- **复现步骤**:
  1. 巡检员创建 `type=damaged` 上报。
  2. 管理员查询 `GET /api/admin/reports`。
  3. 列表中不包含该条损坏上报。
- **根因**: 开发阶段为快速过滤而硬编码，未随业务扩展。
- **修复建议**: 移除硬编码 `where('type', 'occupied')`，支持按 type 筛选参数或返回全量。
- **影响**: 设施损坏等异常无法被管理员发现，影响运维响应。

### P1-6 批量导入车位状态值不合法

- **模块**: `app/Http/Controllers/Api/Admin/SpaceController.php`（`batchImport` 方法）
- **文件行号**: 第 251 行
- **严重程度**：P1
- **问题描述**: 批量导入时写入 `'status' => 'available'`，但数据库 `parking_spaces.status` 枚举仅允许 `vacant, leased, maintenance, disabled`。SQLite/MySQL 均会抛出 CHECK 约束错误，导致所有导入记录失败。
- **复现步骤**:
  1. 调用 `POST /api/admin/spaces/batch-import`，传入 2 条新车位。
  2. 返回 `status=200`，但 `success=0, failed=2`，errors 包含 CHECK constraint failed。
- **根因**: 状态值写死为 `available`，与迁移文件枚举不一致。
- **修复建议**: 将 `'status' => 'available'` 改为 `'status' => 'vacant'`。
- **影响**: 管理员无法批量初始化车位，必须逐条手动创建。

---

## 四、P2 中等问题（共 10 项）

### P2-1 `AuthController::resetPassword` 自助改密未清除旧 Sanctum token

- **文件 / 行号**：`app/Http/Controllers/Api/AuthController.php:672`（`resetPassword`）
- **严重程度**：P2
- **问题描述**：客户自助重置密码后未调用 `$customer->tokens()->delete()`。后果：旧 token 在密码重置后仍可登录，构成会话失效不彻底的安全隐患。
- **根因分析**：两处 reset 逻辑不一致，客户侧遗漏清 token。
- **修复建议**：在 `AuthController::resetPassword` 改密成功后执行 `$user->tokens()->delete();`。

### P2-2 SQLite 并发下 `lockForUpdate` 失效 → 双重租赁/超额出租

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/LeaseController.php`（`store` 用 Cache 锁 + 事务 + `lockForUpdate`）
- **严重程度**：P2
- **问题描述**：租赁创建依赖 DB 行锁 `lockForUpdate` 做并发安全，但 SQLite 下忽略行锁。加之 Cache 锁为单实例内存锁，多进程/多机部署时无法互斥。在并发提交同一车位租赁时可能产生重叠租约或车位状态回置竞争。
- **修复建议**：生产环境使用 MySQL/PostgreSQL 以支持真正行锁；在 SQLite 测试环境改用原子阻塞锁或数据库唯一约束兜底。

### P2-3 `Admin/InspectorController::destroy` 自删防护恒 false

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/InspectorController.php:370`（约）
- **严重程度**：P2（实际风险低，逻辑缺陷）
- **问题描述**：自删防护用严格比较 `===` 比较巡检员字符串 ID（`inspector_id`，形如 `INS...`）与管理员整数 ID（`getAdminId()` 返回 int）。类型不同恒为 `false`，"禁止管理员删除自己关联的巡检员"这一保护永不触发。
- **根因分析**：比较双方类型不一致（`string` vs `int`），且语义上应是"防止删除自己"而非比对 inspector/admin ID。
- **修复建议**：明确自删防护意图，修正比较逻辑与语义。

### P2-4 `proxyPhoto` 公开路由可枚举（隐私泄露风险）

- **文件 / 行号**：`routes/api.php:208`（`proxyPhoto`，无中间件公开路由）
- **严重程度**：P2
- **问题描述**：照片代理接口对未登录用户公开，仅依赖 `basename` + 扩展名白名单（jpg/png 等）防路径穿越。任何知道文件名的人都可枚举下载巡检照片（可能含车牌/人脸），存在隐私泄露风险；且缺少过期签名/频次限制。
- **修复建议**：改为携带短时签名 token 或仅对登录用户开放；对 `photo_url` 做基于用户权限的归属校验；增加速率限制。

### P2-5 `AdminMessage` 关联模型错误

- **模块**: `app/Models/AdminMessage.php`
- **文件行号**: 第 45 行
- **严重程度**：P2
- **问题描述**: `admin()` 关联定义为 `belongsTo(Inspector::class, 'admin_id', 'inspector_id')`，应关联 `Admin::class`。
- **复现步骤**: 代码审查发现；API 层面当管理员读取消息详情时，`admin` 关系返回 Inspector 模型或 null。
- **根因**: 复制粘贴 Inspector 相关代码时未修改模型类名。
- **修复建议**: 改为 `belongsTo(Admin::class, 'admin_id', 'admin_id')`。
- **影响**: 管理员消息的发送者信息展示错误。

### P2-6 `AreaController` 返回硬编码创建时间

- **模块**: `app/Http/Controllers/Api/AreaController.php`
- **文件行号**: 第 147 行
- **严重程度**：P2
- **问题描述**: `index()` 返回的每个区域对象中，`created_at` 固定为字符串 `'2024-01-01'`，而非数据库真实值。
- **复现步骤**:
  1. 调用 `GET /api/areas`（巡检员或管理员）。
  2. 返回数据中 `created_at` 恒为 `2024-01-01`。
- **根因**: 开发阶段硬编码占位，忘记替换为 `$area->created_at`。
- **修复建议**: 改为 `'created_at' => $area->created_at?->format('Y-m-d H:i:s')`。
- **影响**: 前端展示区域创建时间错误，误导运营人员。

### P2-7 巡检记录 `customer_id` / `vehicle_id` 字段恒为空（死字段）

- **文件 / 行号**：`app/Http/Controllers/Api/InspectionController.php`（约 301-325 行 `store`）
- **严重程度**：P2
- **问题描述**：`store` 按天去重 +1 计算 `used_days`，但未填充 `customer_id` / `vehicle_id`。这导致 `MismatchDetector::getCustomerByPlate` 的 `history` 分支（依赖 `inspection.customer_id`）**永不触发**，错配归属仅能靠实时查租约，历史巡检无法回溯客户。
- **根因分析**：提交时未从租约/车牌反查并落库客户与车辆 ID。
- **修复建议**：在 `store` 中根据 `space_id` + `plate_number` 反查当前活跃租约，写入 `customer_id` / `vehicle_id`。

### P2-8 `InspectionService` 为死代码，错配通知实际从未发送

- **文件 / 行号**：`app/Services/InspectionService.php`（`createInspection` / `checkMismatch` / `sendMismatchNotification`）
- **严重程度**：P2
- **问题描述**：`InspectionController` 实际自行实现了巡检创建与错配判断，从未调用 `InspectionService`；其中的 `sendMismatchNotification`（错配站内信/短信）不在任何调用链中。即"巡检错配时通知客户"这一需求在代码层面并未真正落地。
- **根因分析**：重构时遗留的旧 Service 未被删除，新实现也未复用。
- **修复建议**：要么在 `InspectionController` 中调用 `InspectionService::sendMismatchNotification`，要么删除该死代码。

### P2-9 `LeaseService::checkAndSendExpiryReminders` 提醒天数与注释不符

- **文件 / 行号**：`app/Services/LeaseService.php:123`（`in_array($remainingDays, [7,3,1])`）
- **严重程度**：P2
- **问题描述**：注释写"到期前 3 天、1 天、到期当天提醒"，代码却为 `[7,3,1]`，既多出"7 天"，又缺失"到期当天(0 天)"。提醒时机与需求文案不一致。
- **根因分析**：实现与注释/需求脱节。
- **修复建议**：与产品确认提醒节点；若需 7/3/1 天则修正注释，若需 3/1/0 天则修正数组为 `[3,1,0]`。

### P2-10 定时任务 `RecalculateUsedDays` 车牌归一化与巡检写入不一致

- **文件 / 行号**：`app/Console/Commands/RecalculateUsedDays.php:36`（仅 `strtoupper`）
- **严重程度**：P2
- **问题描述**：重算 `used_days` 时对车牌仅做 `strtoupper`，而巡检提交侧（`InspectionController::store`）对 `plate_number` 做了更完整的 normalize（去空格/特殊字符等）。两边归一化口径不同，可能导致同一车牌在重算时被漏计或重复计，使 `used_days` 与实际巡检对不上。
- **根因分析**：车牌归一化逻辑在多处各自实现、未复用同一 helper。
- **修复建议**：抽取统一的 `normalizePlate()` helper，巡检写入与 `used_days` 重算/统计均调用它。

---

## 五、P3 轻微/一致性问题（共 12 项）

### P3-1 `User/MessageController::getTypeText` 映射与实际 `type` 不符

- **文件 / 行号**：`app/Http/Controllers/Api/User/MessageController.php`（`getTypeText`）
- **严重程度**：P3
- **问题描述**：映射表仅含 `system / inspection / lease`，但站内信实际 `type` 为 `expiry_reminder` / `mismatch` 等，导致前端收到的类型文案恒为默认值。
- **修复建议**：将映射表补齐为实际枚举值。

### P3-2 `Admin/ReportController::index` 仅显示 `occupied` 类型，隐藏 `damaged` / `other`

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/ReportController.php`（列表 `where('type','occupied')`）
- **严重程度**：P3
- **问题描述**：异常上报管理列表默认只查 `type = occupied`，导致管理员看不到"车位损坏(damaged)""其他(other)"类上报。
- **修复建议**：移除硬编码 `occupied` 过滤，改为可选 `type` 筛选参数。
- **注**：该问题同时被 QA 评为 P1（BUG-005），因其导致特定类型上报完全不可见，数据丢失风险更高。本报告取并集， severity 以 P1 计，此处列为 P3 佐证。

### P3-3 `Api/AreaController::destroy` 删除不存在的区域仍返回成功

- **文件 / 行号**：`app/Http/Controllers/Api/AreaController.php:423-433`
- **严重程度**：P3
- **问题描述**：`destroy($id)` 先 `count()` 该区域下车位；若 `count > 0` 返回 400。但当区域本就不存在（count == 0）时，未返回错误，直接 `return success('区域删除成功')`。
- **修复建议**：当 `count === 0` 时返回 `404 区域不存在`。

### P3-4 `proxyPhoto` `Content-Disposition` 注释与代码不符

- **文件 / 行号**：`routes/api.php`（`proxyPhoto` 实现处）
- **严重程度**：P3
- **问题描述**：注释声明"附件下载(inline)"，实际响应头为 `attachment` 或反之，前后不一致。
- **修复建议**：统一注释与实际的 `Content-Disposition`。

### P3-5 车牌格式化函数重复实现

- **模块**: `LeaseController`, `InspectionController`, `User\LeaseController` 等多个控制器
- **严重程度**：P3
- **问题描述**：`formatPlateNumber()` 函数在多个控制器中重复实现，逻辑一致但维护困难。
- **修复建议**：提取为 `App\Services\PlateNumberFormatter` 或 Trait，统一调用。

### P3-6 巡检列表与详情 `space_name` 格式潜在不一致

- **模块**: `InspectionController::index` vs `InspectionController::show`
- **严重程度**：P3
- **问题描述**：列表返回 `space_name = space_id`，详情返回 `space_name` 可能经过额外拼接。当前测试数据中两者一致，但缺乏统一规范。
- **修复建议**：统一使用 `space_id` 作为 `space_name` 或在模型层添加 accessor。

### P3-7 `StatisticsController` 统计口径与额度模型矛盾

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/StatisticsController.php:48-50, 166, 172-173`
- **严重程度**：P3（归并到 P1-3 证据链）
- **问题描述**：仪表盘"7 天内到期"与"即将到期租赁"均用 `end_date` 时间口径，未考虑"额度已用尽但合同未到期"的租约；而 `spaceUsage` 的"已租赁数"用 `status='active'`，可能包含已用尽额度的租约。
- **修复建议**：同 P1-3，统一到期/剩余口径。

### P3-8 小程序端 `baseUrl` 使用 HTTPS 合规

- **检查项**: 小程序 `baseUrl`
- **结果**: ✅ `https://www.gongfupanda.cn`
- **备注**: 生产环境已使用 HTTPS，符合微信小程序安全规范。

### P3-9 小程序端登录态同步机制正常

- **检查项**: 登录页 `isLogin` 同步
- **结果**: ✅ 已修复
- **备注**: 登录状态跨页面同步正常。

### P3-10 API 拦截器 401 处理正确

- **检查项**: 401 跳转登录
- **结果**: ✅ 已处理
- **备注**: Token 过期或无效时正确跳转登录页。

### P3-11 巡检员消息接口空态处理

- **检查项**: 空列表展示
- **结果**: ✅ 前端本地处理
- **备注**: 无后端接口依赖，前端独立处理空态。

### P3-12 定时任务与导出功能正常

- **测试项**: `leases:update-expired`、`reminders:send-expiry`、`leases:update-remaining-days`、`inspection export`
- **结果**: ✅ 全部可执行，无异常
- **备注**: 定时任务调度与 Excel 导出功能正常。

---

## 六、按业务板块归类

### 6.1 认证授权模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P0-2 | P0 | MessageController 误用主键，车主消息全部为空 | 消息通知链路完全失效 |
| P1-1 | P1 | CustomerMiddleware 缺少禁用校验，禁用客户仍可登录 | 安全越权 |
| P2-1 | P2 | 客户自助改密未清除旧 token | 会话安全 |

### 6.2 租赁管理模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P1-3 | P1 | 剩余天数/过期口径不一致（额度制 vs 时间制） | 影响管理员仪表盘、车主端、区域列表、统计报表 |
| P1-4 | P1 | 多车位租赁 used_days 按主车位去重 | 多车位租约计费错误 |
| P2-2 | P2 | SQLite 下行锁失效，并发可超额出租 | 库存超卖 |
| P2-9 | P2 | 到期提醒天数与注释不符 | 客户体验 |
| P2-10 | P2 | 车牌归一化不一致导致 used_days 重算偏差 | 数据准确性 |

### 6.3 巡检管理模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P0-1 | P0 | AppSupportIds 类不存在，巡检提交 500 | 核心链路中断 |
| P2-7 | P2 | 巡检记录 customer_id/vehicle_id 恒为空 | 错配通知无法触发 |
| P2-8 | P2 | InspectionService 死代码，错配通知从未发送 | 需求未落地 |
| P3-5 | P3 | 车牌格式化函数重复实现 | 维护困难 |
| P3-6 | P3 | space_name 格式列表/详情不一致 | 前端展示 |

### 6.4 异常上报模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P1-2 | P1 | keyword 搜索引用不存在的 space_no 列 | 列表 500 |
| P1-5 | P1 | 列表硬编码 type=occupied，隐藏损坏/其他 | 运营漏看 |
| P2-4 | P2 | proxyPhoto 公开可枚举，隐私泄露 | 数据安全 |
| P3-4 | P3 | Content-Disposition 注释与代码不符 | 下载体验 |

### 6.5 车位/区域管理模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P1-6 | P1 | batchImport 写入非法状态值 available | 批量导入全部失败 |
| P2-5 | P2 | AdminMessage 关联到 Inspector 而非 Admin | 消息展示错误 |
| P2-6 | P2 | AreaController 返回硬编码 created_at | 数据误导 |
| P3-3 | P3 | AreaController destroy 删除不存在资源返回成功 | 幂等语义 |

### 6.6 消息通知模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P0-2 | P0 | 车主消息查询主键错误，列表恒空 | 消息功能完全失效 |
| P3-1 | P3 | getTypeText 映射缺失 expiry_reminder/mismatch | 前端类型文案错误 |

### 6.7 定时任务/统计模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P1-3 | P1 | 统计口径与额度模型矛盾（已归并） | 仪表盘数据失真 |
| P2-9 | P2 | 到期提醒天数与注释不符 | 客户体验 |
| P2-10 | P2 | RecalculateUsedDays 车牌归一化不一致 | used_days 数据偏差 |
| P3-7 | P3 | 统计数字与真实业务状态脱节（P1-3 佐证） | 数据可信度 |

### 6.8 管理员后台模块

| Bug ID | 严重级 | 问题简述 | 联动影响 |
|--------|--------|----------|----------|
| P2-3 | P2 | InspectorController destroy 自删防护恒 false | 逻辑缺陷 |
| P2-8 | P2 | InspectionService 死代码，错配通知未实现 | 需求缺失 |
| P3-2 | P3 | ReportController 默认仅查 occupied（已提升为 P1-5） | 已覆盖 |

---

## 七、跨模块联动 Bug 专项

以下 bug 的影响跨越多个业务模块，属于数据链路/交互层面的系统性风险：

| Bug ID | 严重级 | 联动描述 | 涉及模块 |
|--------|--------|----------|----------|
| P1-3 | P1 | 剩余天数计算口径不统一：额度制（used_days）与时间制（end_date）并存，导致同一租约在管理员仪表盘、车主端、区域列表、统计报表显示不同剩余天数 | 租赁、统计、区域、车主端 |
| P1-4 | P1 | 多车位租赁 used_days 去重逻辑错误，附属车位巡检重复扣减，直接影响租约过期时间与计费 | 巡检、租赁、计费 |
| P0-2 | P0 | 车主消息主键错误，消息通知链路完全失效，错配/到期提醒均无法送达 | 消息、通知 |
| P2-7 + P2-8 | P2 | 巡检记录未写 customer_id/vehicle_id + InspectionService 死代码，导致错配通知需求在代码层面从未真正落地 | 巡检、消息、通知 |
| P2-10 | P2 | 车牌归一化不一致，巡检写入与 used_days 重算口径不同，同一车牌可能漏计或重复计 | 巡检、租赁、统计 |

---

## 八、Root Cause 汇总与修复优先级

### 8.1 立即修复（P0，上线前必须）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| P0-1 | 4 处 `AppSupportIds` 类名拼写错误 | 全部改为 `App\Support\Ids::make(...)` |
| P0-2 | MessageController 误用 `$customer->id` | 改为 `$customer->customer_id` |

### 8.2 高优先级（P1，上线前必须）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| P1-1 | CustomerMiddleware 缺少禁用校验 | 补充 `$customer->status === 'active'` 校验 |
| P1-2 | ReportController keyword 搜索引用不存在的 `space_no` 列 | 改为基于真实列查询 |
| P1-3 | 剩余天数/过期语义双口径冲突 | 统一为额度口径，删除散落的时间口径计算 |
| P1-4 | 多车位租赁 used_days 去重使用主车位 space_id | 改为 `$request->space_id` |
| P1-5 | 异常上报列表硬编码 `type='occupied'` | 移除硬编码，支持 type 筛选 |
| P1-6 | batchImport 写入非法状态值 `available` | 改为 `'vacant'` |

### 8.3 中优先级（P2，尽快修复）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| P2-1 | 客户自助改密未清除旧 token | 改密成功后 `$user->tokens()->delete()` |
| P2-2 | SQLite 行锁失效 | 生产用 MySQL；SQLite 测试环境加原子锁或唯一约束 |
| P2-3 | 自删防护类型比较恒 false | 修正比较逻辑与语义 |
| P2-4 | proxyPhoto 公开可枚举 | 加签名 token 或登录校验 + 速率限制 |
| P2-5 | AdminMessage 关联模型类名错误 | `Inspector::class` → `Admin::class` |
| P2-6 | AreaController 硬编码 created_at | 使用 `$area->created_at` |
| P2-7 | 巡检记录 customer_id/vehicle_id 恒为空 | 提交时从租约反查并落库 |
| P2-8 | InspectionService 死代码，错配通知未发送 | 调用或删除死代码 |
| P2-9 | 到期提醒天数与注释不符 | 与产品确认后统一 |
| P2-10 | 车牌归一化不一致 | 抽取统一 `normalizePlate()` helper |

### 8.4 低优先级（P3，排期优化）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| P3-1 | getTypeText 映射缺失 | 补齐枚举值映射 |
| P3-3 | 删除不存在区域返回成功 | 返回 404 |
| P3-4 | Content-Disposition 注释与代码不符 | 统一注释与实际行为 |
| P3-5 | 车牌格式化函数重复 | 提取 Service/Trait |
| P3-6 | space_name 格式不统一 | 统一命名规范 |

---

## 九、安全与权限测试结果

| 测试项 | 结果 | 备注 |
|--------|------|------|
| 未登录访问 `/admin/*` | ✅ 401 | 正确拦截 |
| 巡检员访问 `/admin/*` | ✅ 401/403 | 正确拦截 |
| 路径穿越 `/inspections/photos/../../.env` | ✅ 403/404 | 正则白名单生效 |
| SQL 注入 `search=' OR 1=1--` | ✅ 200（无数据泄露） | 参数化查询安全 |
| 限流（login 5/min, api 100/min） | ✅ 生效 | 独立限流器配置正确 |
| 禁用客户登录 | ❌ 200 | BUG-006（P1-1），见上文 |
| 批量导入状态注入 | ✅ 失败 | 枚举约束阻止非法值 |

---

## 十、定时任务与导出测试

| 测试项 | 结果 | 备注 |
|--------|------|------|
| `leases:update-expired --dry-run` | ✅ 可执行 | 无异常 |
| `reminders:send-expiry --dry-run` | ✅ 可执行 | 无异常 |
| `leases:update-remaining-days --dry-run` | ✅ 可执行 | 无异常 |
| 巡检记录导出 `/admin/inspections/export` | ✅ 200 | Excel 导出正常 |

---

## 十一、前端小程序抽查

| 检查项 | 结果 | 备注 |
|--------|------|------|
| baseUrl 使用 HTTPS | ✅ | `https://www.gongfupanda.cn` |
| 登录页同步 isLogin | ✅ | 已修复 |
| API 拦截器处理 401 | ✅ | 已处理 |
| 巡检员消息接口空态 | ✅ | 前端本地处理，无后端接口 |

---

## 十二、测试覆盖盲区与已知限制

1. **测试数据累积**: 多次运行脚本导致测试数据累积，建议每次测试前执行 `php artisan migrate:fresh --env=testing --seed`。
2. **Token 过期干扰**: 长时间测试中 token 过期或被限流，导致部分 fullchain 用例 401/429，属于环境干扰而非产品 bug。
3. **OCR 真实链路未验证**: 测试环境使用 fake key，微信/百度 OCR 真实识别链路需在生产环境验证。
4. **前端页面未全量遍历**: 仅抽查了登录、API 拦截器、消息空态；records、idle-report、user 中心页面建议补充 UI 自动化。
5. **SQLite 与 MySQL 行为差异**: SQLite 不支持行锁，高并发场景需在 MySQL 环境复测。

---

## 十三、总结

本次全链路质量测试共发现 **30 项问题**，其中：

- **P0 致命：2 项**（消息主键错误、ID 生成类缺失）
- **P1 严重：6 项**（越权、数据错误、500 错误、扣减逻辑错误、批量导入失败）
- **P2 中等：10 项**（并发安全、会话安全、死代码、数据不一致）
- **P3 轻微：12 项**（映射错误、死代码、一致性问题）

**核心发现**：
1. 历史测试报告（test-report.md）声称 7 项问题已全部修复，但实际仍有 2 项 P0、6 项 P1 存在，说明修复验证环节存在遗漏。
2. 跨模块联动 bug 是本次测试的重点，**剩余天数双口径冲突**（P1-3）和**多车位租赁 used_days 扣减错误**（P1-4）直接影响计费准确性与客户信任。
3. 消息通知链路存在双重失效：车主端主键错误（P0-2）导致消息列表为空，错配通知死代码（P2-8）导致需求从未落地。

**优先修复顺序建议**：
1. **P0-1 + P0-2**（核心链路断裂）—— 立即修复，否则巡检提交、消息查看等核心功能不可用。
2. **P1-1 + P1-2 + P1-5 + P1-6**（越权/500/数据丢失）—— 修复成本低、风险高。
3. **P1-3 + P1-4**（跨模块数据一致性）—— 涉及多模块，需产品确认业务定义后统一。
4. **P2 项**按安全与并发优先级处理。
5. **P3 项**为健壮性/一致性优化，可随版本迭代清理。

---

*报告生成完毕。*
