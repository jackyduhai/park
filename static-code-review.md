# 静态代码审查报告 — 智慧停车巡检系统（Laravel Backend）

- **审查对象**：`D:\Trea\PARK\backend`（Laravel 10 + Sanctum 多 guard：admin / inspector / customer）
- **审查方式**：只读静态代码分析（未运行、未修改任何文件）
- **审查范围**：路由与中间件、认证、巡检、租赁、异常上报、消息、OCR、管理员、定时任务、异常处理器
- **统计**：P0 ×1，P1 ×3，P2 ×4，P3 ×9（含跨模块证据项）

---

## 一、严重等级说明

| 等级 | 含义 | 处置建议 |
|------|------|----------|
| P0 | 致命：核心接口必现 500 / 功能完全不可用 | 上线前必须修复 |
| P1 | 严重：越权、数据错误、必现 500 的特定路径 | 上线前必须修复 |
| P2 | 中等：并发/安全/逻辑缺陷，特定条件下触发 | 尽快修复 |
| P3 | 轻微：死代码、映射错误、一致性、可枚举性 | 排期优化 |

---

## 二、P0 致命问题

### P0-1 未定义类 `AppSupportIds` 导致 4 处核心接口必现 500

- **文件 / 行号**：
  - `app/Services/LeaveRequestService.php:80` → `'request_id' => AppSupportIds::make('LR')`
  - `app/Http/Controllers/Api/InspectorController.php:228` → `'inspection_id' => AppSupportIds::make('I')`
  - `app/Http/Controllers/Api/Admin/LeaveRequestController.php:69` → `'rental_id' => AppSupportIds::make('TR')`
  - `app/Http/Controllers/Api/Admin/TemporaryRentalController.php:60` → `'rental_id' => AppSupportIds::make('TR')`
- **严重程度**：P0
- **问题描述**：代码调用全局类 `AppSupportIds::make(...)`，但项目中不存在该类，也无 `use` 导入、无 `class_alias`、无 `AliasLoader` 注册。实际 ID 生成器为 `app/Support/Ids.php`（`namespace App\Support; class Ids`，方法 `public static function make(string $prefix): string`）。运行时将抛出 `\Error: Class "AppSupportIds" not found`，对应接口直接返回 HTTP 500。
- **根因分析**：类名拼写错误，错误地将 `App\Support\Ids` 写成连写全局类 `AppSupportIds`。对照同仓正确写法：`Admin/InspectorController.php:174` 用 `\App\Support\Ids::make('INS')`、`Admin/LeaseController.php` 用 `'L'.\Illuminate\Support\Str::uuid()`、`AuthController` 用 `'C'.\Illuminate\Support\Str::uuid()`。
- **受影响接口（均为核心业务）**：
  - 巡检员提交巡检记录（`InspectorController::submitInspection`）
  - 客户/巡检员提交闲置申报 → 走 `LeaveRequestService::submit` 创建 `LeaveRequest`
  - 管理员审批闲置申报（`Admin/LeaveRequestController::approve`）生成 `TemporaryRental`
  - 管理员创建临时出租（`Admin/TemporaryRentalController::store`）
- **修复建议**：将上述 4 处 `AppSupportIds::make(...)` 全部改为 `App\Support\Ids::make(...)`（或顶部 `use App\Support\Ids;` 后用 `Ids::make(...)`）。建议在 CI 中加入 `composer dump-autoload -o` 后的类存在性/PhpStan 检查，避免再出现未定义类。

---

## 三、P1 严重问题

### P1-1 `CustomerMiddleware` 缺少禁用账户校验（越权/失效访问风险）

- **文件 / 行号**：`app/Http/Middleware/CustomerMiddleware.php`（仅校验 `instanceof Customer`）
- **严重程度**：P1
- **问题描述**：同仓 `AdminMiddleware`（约 43-48 行）与 `InspectorMiddleware`（52-57 行）均实现了 `isEnabled()` / `status !== 'active'` 的禁用账户拦截；而 `CustomerMiddleware` 仅判断当前用户是否为 `Customer` 实例，未校验账户是否被禁用（`status` / `is_enabled`）。被禁用的客户仍可凭旧 token 访问所有 `/customer/*` 接口。
- **根因分析**：中间件实现不一致，遗漏了与 admin/inspector 对称的禁用校验分支。
- **修复建议**：在 `CustomerMiddleware` 中补充 `if (!$customer->isEnabled()) return 401/403` 逻辑，与另两个中间件保持一致；并统一封装一个 `ensureActive($user)` 辅助方法，避免三处重复实现再次漂移。

### P1-2 `Admin/ReportController` 关键词搜索引用不存在的 `space_no` 列 → 500

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/ReportController.php:41-47`（`index` 关键词过滤）
- **严重程度**：P1
- **问题描述**：`index` 处理 `keyword` 时执行 `whereHas('space', fn($q) => $q->where('space_no', 'like', "%$keyword%"))`。但 `parking_spaces` 表实际字段为 `space_id / area / location_desc / status`（**无 `space_no` 列**，`space_no` 是模型访问器或代码拼接出来的展示字段）。携带 `keyword` 请求异常上报列表会触发 SQL 错误，直接 500。
- **根因分析**：将模型访问器/展示字段当作数据库列进行 `where` 查询。
- **修复建议**：改为基于真实列查询，例如 `where('space_id', 'like', ...)` 或 `where('location_desc', 'like', ...)`；若需按展示号检索，应先将 `space_no` 映射回 `space_id`（`whereIn`）。建议补充 `parking_spaces` 字段断言测试。

### P1-3 剩余天数 / 过期语义不一致：额度口径 vs `end_date` 时间口径冲突

- **严重程度**：P1
- **问题描述**：系统对"租赁剩余/过期"存在**两套相互矛盾的口径**：
  1. **额度口径（真实业务规则）**：`remaining_days = total_days - used_days`，**用完即过期**，与 `end_date` 无关。`SpaceLease::remaining_days` 访问器、`RemainingDaysCalculator::calculateRemainingDays`（直接返回访问器）、`UpdateRemainingDays`、`UpdateExpiredLeases`（`byEnd || byUsage`）均使用此口径。
  2. **时间口径（矛盾实现）**：以下位置用 `Carbon::parse(end_date) - today` 或 `lease_start_date + total_days` 计算剩余/过期：
     - `User/LeaseController::getBySpaceId`（175 行，`usedDays` 还错误地等于"巡检总次数"而非去重天数）、`calculateRemainingDays`
     - `Admin/LeaseController::show/index`（用 `end_date` 时间口径算 remaining）
     - `LeaseService::calculateRemainingDays`（`Carbon::parse(end_date) - today`）
     - `Admin/StatisticsController::expiringLeases`（172-173 行 `lease_start_date->addDays(total_days)` 再算 diff）、`dashboard` 的"7 天内到期"（`whereBetween end_date`）
     - `Api/AreaController::spaces`（260 行 `remaining_days` 时间口径）、`show` 的 `isExpired` 判断
     - 同一 `RemainingDaysCalculator` 内部：`getExpiringLeases` / `getExpiredButNotMarkedLeases` 又用 `whereDate(end_date...)` 时间口径——**连同一 Service 内都互相打架**。
- **根因分析**：业务定义是"额度制"，但大量历史代码沿用了"自然到期（end_date）"的旧假设，二者从未统一。结果是：客户/管理员看到的"剩余天数""即将到期""已过期"可能完全不同，且可能与系统实际标记的 `status` 不一致。
- **修复建议**：
  - 明确唯一权威口径（推荐以"额度用尽即过期"为准，因为 `UpdateExpiredLeases` 已采用 `byUsage`）。
  - 统一所有 `remaining_days` / `isExpired` / `expiring` 计算到 `SpaceLease::remaining_days` 访问器或 `RemainingDaysCalculator`，删除散落的时间口径计算。
  - 若确有"时间到期"场景（如合同期），需显式区分两个字段（如 `expires_by_quota` vs `expires_by_contract`）并在前端标注，避免混淆。

---

## 四、P2 中等问题

### P2-1 SQLite 并发下 `lockForUpdate` 失效 → 双重租赁/超额出租

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/LeaseController.php`（`store` 用 Cache 锁 + 事务 + `lockForUpdate`）
- **严重程度**：P2
- **问题描述**：租赁创建依赖 DB 行锁 `lockForUpdate` 做并发安全，但代码注释已承认"SQLite 下忽略行锁"。加之 Cache 锁为单实例内存锁，多进程/多机部署时无法互斥。在并发提交同一车位租赁时可能产生重叠租约或车位状态回置竞争。
- **根因分析**：行锁语义未被 SQLite 兑现，且 Cache 锁非分布式。
- **修复建议**：生产环境使用 MySQL/PostgreSQL 以支持真正行锁；在 SQLite 测试环境改用 `Cache::lock(...)->block(...)` 的原子阻塞锁或数据库唯一约束（车位 + 活跃状态 + 时间区间）兜底；租赁创建后再次校验车位 `status` 仍为空闲才提交。

### P2-2 `AuthController::resetPassword` 自助改密未清除旧 Sanctum token

- **文件 / 行号**：`app/Http/Controllers/Api/AuthController.php:672`（`resetPassword`）
- **严重程度**：P2
- **问题描述**：客户自助重置密码后未调用 `$customer->tokens()->delete()`。对照 `Admin/CustomerController::resetPassword`（约 270 行）已正确清除旧 token。后果：旧 token 在密码重置后仍可登录，构成会话失效不彻底的安全隐患。
- **根因分析**：两处 reset 逻辑不一致，客户侧遗漏清 token。
- **修复建议**：在 `AuthController::resetPassword` 改密成功后执行 `$user->tokens()->delete();`（或仅保留当前 token，吊销其余），与管理端行为对齐。

### P2-3 `Admin/InspectorController::destroy` 自删防护 `string===int` 恒 false

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/InspectorController.php:370`（约）`'inspector_id' === $this->getAdminId()`
- **严重程度**：P2（实际风险低，逻辑缺陷）
- **问题描述**：自删防护用严格比较 `===` 比较巡检员字符串 ID（`inspector_id`，形如 `INS...`）与管理员整数 ID（`getAdminId()` 返回 int）。类型不同恒为 `false`，"禁止管理员删除自己关联的巡检员"这一保护**永不触发**。
- **根因分析**：比较双方类型不一致（`string` vs `int`），且语义上应是"防止删除自己"而非比对 inspector/admin ID。
- **修复建议**：明确自删防护意图——若是"防止删除正在操作的管理员本身"应为 admin 自删校验（当前比较对象错误）；若是防误删，应改为软删除/二次确认。至少修正比较逻辑与语义。

### P2-4 `proxyPhoto` 公开路由可枚举（已用扩展名白名单缓解，仍建议加鉴权/签名）

- **文件 / 行号**：`routes/api.php:208`（`proxyPhoto`，无中间件公开路由）
- **严重程度**：P2
- **问题描述**：照片代理接口对未登录用户公开，仅依赖 `basename` + 扩展名白名单（jpg/png 等）防路径穿越。虽已避免 `../` 穿越，但任何知道文件名的人都可枚举下载巡检照片（可能含车牌/人脸），存在隐私泄露风险；且缺少过期签名/频次限制。
- **根因分析**：为小程序直接展示图片而放开鉴权，但未加时效性签名。
- **修复建议**：改为携带短时签名 token 或仅对登录用户（inspector/customer/admin 各自范围）开放；对 `photo_url` 做基于用户权限的归属校验；增加速率限制。

---

## 五、P3 轻微/一致性问题

### P3-1 巡检记录 `customer_id` / `vehicle_id` 字段恒为空（死字段）

- **文件 / 行号**：`app/Http/Controllers/Api/InspectionController.php`（约 301-325 行 `store`）
- **严重程度**：P3
- **问题描述**：`store` 按天去重 +1 计算 `used_days`，但未填充 `customer_id` / `vehicle_id`。这导致 `MismatchDetector::getCustomerByPlate` 的 `history` 分支（依赖 `inspection.customer_id`）**永不触发**，错配归属仅能靠实时查租约，历史巡检无法回溯客户。
- **根因分析**：提交时未从租约/车牌反查并落库客户与车辆 ID。
- **修复建议**：在 `store` 中根据 `space_id` + `plate_number` 反查当前活跃租约，写入 `customer_id` / `vehicle_id`（允许为空以兼容临时/无租约场景）。

### P3-2 `InspectionService` 为死代码，错配通知实际从未发送

- **文件 / 行号**：`app/Services/InspectionService.php`（`createInspection` / `checkMismatch` / `sendMismatchNotification`）
- **严重程度**：P3
- **问题描述**：`InspectionController` 实际自行实现了巡检创建与错配判断，从未调用 `InspectionService`；其中的 `sendMismatchNotification`（错配站内信/短信）不在任何调用链中。即"巡检错配时通知客户"这一需求在代码层面并未真正落地。
- **根因分析**：重构时遗留的旧 Service 未被删除，新实现也未复用。
- **修复建议**：要么在 `InspectionController` 中调用 `InspectionService::sendMismatchNotification`，要么删除该死代码，避免维护误导。同时补充错配通知的测试，确保需求真的被覆盖。

### P3-3 `User/MessageController::getTypeText` 映射与实际 `type` 不符

- **文件 / 行号**：`app/Http/Controllers/Api/User/MessageController.php`（`getTypeText`）
- **严重程度**：P3
- **问题描述**：映射表仅含 `system / inspection / lease`，但站内信实际 `type` 为 `expiry_reminder` / `mismatch` 等，导致前端收到的类型文案恒为默认值（错配/到期提醒显示为未知类型）。
- **根因分析**：类型枚举演进后映射表未同步。
- **修复建议**：将映射表补齐为实际枚举值，或将 `type` 直接作为展示值；并在新增消息类型时同步此处。

### P3-4 `Admin/ReportController::index` 仅显示 `occupied` 类型，隐藏 `damaged` / `other`

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/ReportController.php`（列表 `where('type','occupied')`）
- **严重程度**：P3
- **问题描述**：异常上报管理列表默认只查 `type = occupied`，导致管理员看不到"车位损坏(damaged)""其他(other)"类上报，运营视角不完整。
- **根因分析**：列表默认过滤条件过窄，且无 `type` 筛选入参。
- **修复建议**：移除硬编码 `occupied` 过滤，改为可选 `type` 筛选参数；或默认展示全部类型。

### P3-5 `Api/AreaController::destroy` 删除不存在的区域仍返回成功

- **文件 / 行号**：`app/Http/Controllers/Api/AreaController.php:423-433`
- **严重程度**：P3
- **问题描述**：`destroy($id)` 先 `count()` 该区域下车位；若 `count > 0` 返回 400。但当区域本就不存在（count == 0）时，未返回错误，直接 `return success('区域删除成功')`——对"删除不存在资源"返回 200 成功，属于幂等语义不明确且易误导调用方。
- **根因分析**：缺少 `count === 0` 时的 `404` 分支。
- **修复建议**：当 `count === 0` 时返回 `404 区域不存在`（或明确 `204` 空操作语义）。

### P3-6 `LeaseService::checkAndSendExpiryReminders` 提醒天数与注释不符

- **文件 / 行号**：`app/Services/LeaseService.php:123`（`in_array($remainingDays, [7,3,1])`）
- **严重程度**：P3
- **问题描述**：注释写"到期前 3 天、1 天、到期当天提醒"，代码却为 `[7,3,1]`，既多出"7 天"，又缺失"到期当天(0 天)"。提醒时机与需求文案不一致。
- **根因分析**：实现与注释/需求脱节。
- **修复建议**：与产品确认提醒节点；若需 7/3/1 天则修正注释，若需 3/1/0 天则修正数组为 `[3,1,0]`。

### P3-7 `proxyPhoto` `Content-Disposition` 注释与代码不符

- **文件 / 行号**：`routes/api.php`（`proxyPhoto` 实现处）
- **严重程度**：P3
- **问题描述**：注释声明"附件下载(inline)"，实际响应头为 `attachment` 或反之，前后不一致，影响浏览器内联预览预期。
- **根因分析**：代码调整后遗留注释未更新。
- **修复建议**：统一注释与实际的 `Content-Disposition`，按需选择 `inline`（内联预览）或 `attachment`（下载）。

### P3-8 定时任务 `RecalculateUsedDays` 车牌归一化与巡检写入不一致

- **文件 / 行号**：`app/Console/Commands/RecalculateUsedDays.php:36`（仅 `strtoupper`）
- **严重程度**：P3
- **问题描述**：重算 `used_days` 时对车牌仅做 `strtoupper`，而巡检提交侧（`InspectionController::store`）对 `plate_number` 做了更完整的 normalize（去空格/特殊字符等）。两边归一化口径不同，可能导致同一车牌在重算时被漏计或重复计，使 `used_days` 与实际巡检对不上。
- **根因分析**：车牌归一化逻辑在多处各自实现、未复用同一 helper。
- **修复建议**：抽取统一的 `normalizePlate()` helper，巡检写入与 `used_days` 重算/统计均调用它，保证口径一致。

### P3-9 `StatisticsController` 统计口径与额度模型矛盾（P1-3 佐证）

- **文件 / 行号**：`app/Http/Controllers/Api/Admin/StatisticsController.php:48-50, 166, 172-173`
- **严重程度**：P3（归并到 P1-3 证据链）
- **问题描述**：仪表盘"7 天内到期"与"即将到期租赁"均用 `end_date` 时间口径，未考虑"额度已用尽但合同未到期"的租约；而 `spaceUsage` 的"已租赁数"用 `status='active'`，可能包含已用尽额度的租约。统计数字与真实业务状态脱节。
- **修复建议**：同 P1-3，统一到期/剩余口径。

---

## 六、已确认无问题（审查通过项，供参考）

- **路由顺序**：`export` 在 `{id}` 前、静态路径在动态前，配置正确，无路由遮蔽。
- **越权防护**：`InspectionController(Api)` 的 `show/statistics`、`ReportController(Api/inspector)` 的 `index/show/updateStatus`、`Admin/ReportController::handle`（已用 `getAdminUser()` 填 `handled_by`）、`User/LeaveRequestController` 与 `Inspector/LeaveRequestController` 的 space_id/customer 归属校验、均到位。
- **认证安全**：`AuthController::decryptPhoneNumber` 校验 watermark；`wechatPhoneLogin` 校验；`Admin/AdminController` 超级管理员权限校验完整；`Admin/CustomerController::resetPassword` 已清 token 且生成随机强密码；`SetCustomerDefaultPassword` 命令使用 `random_int` 且不再使用手机号后 6 位等可猜测口令。
- **操作日志**：`OperationLogService::createLog` 已修复"Auth 门面恒为 null 导致 user_id 写入失败"的历史 bug，兼容自定义中间件注入的 user resolver，且写入失败被 try/catch 吞掉不影响业务。
- **异常处理器**：`Handler::unauthenticated`/`invalidJson` 对 API 返回结构化 JSON，生产环境不泄露堆栈。
- **照片归档**：`PhotoArchiveService` 使用 `chunkById` 稳定游标避免漏行；源文件缺失时按已归档处理避免死循环；`ArchiveOldPhotos` 限制凌晨 1-5 点执行（除非 `--force`）。
- **临时出租/闲置申报**：`LeaveRequestService::submit` 含租约有效性、区间不超合同期、重叠检测；`Admin/SpaceController::destroy` 检查活跃租赁；`Admin/TemporaryRentalController` 校验 lease 覆盖车位——均较严谨（但受 P0-1 影响，`submit`/`store`/`approve` 当前会 500）。

---

## 七、总结（按等级统计）

| 等级 | 数量 | 编号 |
|------|------|------|
| P0 | 1 | P0-1 |
| P1 | 3 | P1-1、P1-2、P1-3 |
| P2 | 4 | P2-1、P2-2、P2-3、P2-4 |
| P3 | 9 | P3-1 ~ P3-9（其中 P3-9 归并 P1-3 佐证）|

**优先修复顺序建议**：
1. **P0-1**（4 处 `AppSupportIds` → `App\Support\Ids`）—— 立即修复，否则巡检提交、闲置申报、临时出租审批/创建等核心链路全部 500。
2. **P1-2**（异常上报列表 keyword 500）与 **P1-1**（客户禁用校验缺失）—— 修复成本低、风险高。
3. **P1-3**（额度/时间口径统一）—— 涉及多模块，需产品确认业务定义后统一，避免"剩余天数/到期"数据失真。
4. **P2** 项按安全与并发优先级处理（P2-2 清 token、P2-4 照片鉴权、P2-1 行锁、P2-3 自删逻辑）。
5. **P3** 项为健壮性/一致性优化，可随版本迭代清理。

> 说明：本报告为**只读静态分析**结论，未执行任何运行时验证。建议对 P0/P1 项补充单元/接口测试，并在修复后回归 `InspectionController::submitInspection`、`LeaveRequestService::submit`、`Admin/LeaveRequestController::approve`、`Admin/TemporaryRentalController::store` 四条链路。
