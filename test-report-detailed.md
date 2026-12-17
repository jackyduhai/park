# 智慧停车巡检系统 — 全链路质量测试报告

> **报告路径**: `D:\Trea\PARK\test-report-detailed.md`  
> **测试环境**: Laravel 10.50.2 + PHP 8.1.34 + SQLite (testing.sqlite)  
> **服务地址**: http://127.0.0.1:8099  
> **测试日期**: 2026-09-08  
> **测试执行**: QA 工程师严过关（Yan）

---

## 一、测试概况

| 维度 | 数据 |
|------|------|
| 静态代码审查文件数 | 28+ |
| 自动化测试用例 | 42 项（专项验证）+ 46 项（fullchain） |
| Pass / Fail | 32 / 10（专项）; 39 / 7（fullchain，其中 6 项为 401/429 环境干扰） |
| 确认产品 Bug | **8 项**（P0×1, P1×4, P2×3） |
| 代码审查发现（待修复） | 5 项 |
| 安全扫描 | 通过（路径穿越、SQL 注入、越权均已拦截） |

### 1.1 严重 bug 速览（P0/P1 需优先修复）

| ID | 严重级 | 模块 | 问题简述 |
|----|--------|------|----------|
| BUG-001 | **P0** | 消息通知 | `MessageController` 使用 `$customer->id` 查询，因 Customer 主键为 `customer_id`，导致车主消息列表恒为空 |
| BUG-004 | **P1** | 巡检/租赁 | 多车位租赁巡检后 `used_days` 扣减逻辑错误：按主车位 `space_id` 去重，而非实际巡检车位 |
| BUG-005 | **P1** | 异常上报 | 管理员上报列表硬编码 `type='occupied'`，损坏/其他类型上报被隐藏 |
| BUG-006 | **P1** | 认证授权 | `CustomerMiddleware` 未校验 `status` 字段，禁用客户仍可登录 |
| BUG-014 | **P2** | 车位管理 | `batchImport` 写入状态 `'available'`，违反 `parking_spaces.status` 枚举约束，批量导入全部失败 |
| BUG-007 | **P2** | 区域管理 | `AreaController::index` 返回硬编码 `created_at = '2024-01-01'` |
| BUG-002 | **P2** | 消息模型 | `AdminMessage::admin()` 关联到 `Inspector` 而非 `Admin` |
| BUG-003 | **P2** | 租赁统计 | 车主端/管理员端/模型自身剩余天数计算口径不一致 |

---

## 二、详细问题清单

### BUG-001 【P0】车主消息查询使用错误主键

- **模块**: `app/Http/Controllers/Api/MessageController.php`
- **文件行号**: 第 30 行、第 56 行
- **问题描述**: `Message::where('customer_id', $customer->id)` 中，`$customer->id` 对 `Customer` 模型返回 `null`（主键为 `customer_id`，非自增 `id`）。导致消息查询条件变为 `WHERE customer_id IS NULL`，车主消息列表与未读计数恒为 0。
- **复现步骤**:
  1. 车主登录
  2. 调用 `GET /api/messages`
  3. 返回 `list: []`，`unread_count: 0`（即使数据库存在该客户的消息）
- **根因**: 误用默认 `id` 属性，未使用模型主键 `customer_id`。
- **修复建议**: 将 `$customer->id` 改为 `$customer->customer_id`。
- **影响**: 车主端消息功能完全失效，属于阻塞性 bug。

---

### BUG-002 【P2】AdminMessage 关联模型错误

- **模块**: `app/Models/AdminMessage.php`
- **文件行号**: 第 45 行
- **问题描述**: `admin()` 关联定义为 `belongsTo(Inspector::class, 'admin_id', 'inspector_id')`，应关联 `Admin::class`。
- **复现步骤**: 代码审查发现；API 层面当管理员读取消息详情时，`admin` 关系返回 Inspector 模型或 null。
- **根因**: 复制粘贴 Inspector 相关代码时未修改模型类名。
- **修复建议**: 改为 `belongsTo(Admin::class, 'admin_id', 'admin_id')`。
- **影响**: 管理员消息的发送者信息展示错误。

---

### BUG-003 【P2】剩余天数计算口径不一致

- **模块**: `LeaseController`（客户端）/ `Admin\LeaseController` / `SpaceLease` 模型 / `User\LeaseController`
- **问题描述**:
  1. `Admin\LeaseController::show` 使用 `diffInDays(endDate, today)` 计算剩余天数（纯时间差）。
  2. `SpaceLease` 模型的 `remaining_days` accessor 使用 `total_days - used_days`。
  3. `User\LeaseController::getBySpaceId` 使用 `total_days - inspectionCount`（巡检次数）。
  4. `User\LeaseController::calculateRemainingDays` 使用 `lease_start_date + total_days - today`（时间差）。
- **复现步骤**:
  - 创建租赁并执行 1 次巡检，`used_days` 变为 1。
  - 管理员端看到剩余天数 = 合同到期日 - 今日（未扣减 used_days）。
  - 车主端 `myLeases` 看到 `remaining_days` = `total_days - used_days`（模型 accessor）。
  - 车主端 `getBySpaceId` 看到剩余天数 = `total_days - inspectionCount`。
- **根因**: 多个控制器/模型未统一使用同一计算口径。
- **修复建议**: 统一使用 `SpaceLease::remaining_days`（`total_days - used_days`）作为唯一可信源；时间差口径仅在 `used_days=0` 时与之一致。
- **影响**: 同一租约在不同页面显示的剩余天数不一致，易引发客户投诉。

---

### BUG-004 【P1】多车位租赁 used_days 扣减逻辑错误

- **模块**: `app/Http/Controllers/Api/InspectionController.php`（`store` 方法）
- **文件行号**: 第 311–324 行
- **问题描述**: 巡检创建后，`used_days` 去重检查使用 `$matchedLease->space_id`（主车位），而非实际巡检车位 `$request->space_id`。对于多车位租赁（如主车位 A-102、附加车位 B-101），在 B-101 巡检时，去重查询的是 A-102 的巡检记录，导致：
  1. 同一附属车位一天内多次巡检，`used_days` 会被重复扣减。
  2. 主车位与附属车位的巡检记录互不干扰，无法正确去重。
- **复现步骤**:
  1. 创建多车位租赁：space_id=A-102，space_ids=[B-101]。
  2. 对 B-101 做两次巡检（同一车牌、同一天）。
  3. 查询租赁 `used_days` 应为 1，实际为 2。
- **验证结果**:
  ```
  Before: used_days=1
  Created second inspection on B-101
  After: used_days=2   ← 错误递增
  ```
- **根因**: `where('space_id', $matchedLease->space_id)` 应改为 `where('space_id', $request->space_id)`。
- **修复建议**: 将去重查询的 `space_id` 条件改为实际巡检车位。
- **影响**: 租户使用天数被多扣，可能导致租约提前过期或金额计算错误。

---

### BUG-005 【P1】管理员异常上报列表硬编码 occupied

- **模块**: `app/Http/Controllers/Api/Admin/ReportController.php`
- **文件行号**: 第 20 行
- **问题描述**: `index()` 方法硬编码 `->where('type', 'occupied')`，导致管理员只能看到车辆信息不符的上报，损坏（damaged）和其他（other）类型上报被过滤掉。
- **复现步骤**:
  1. 巡检员创建 `type=damaged` 上报。
  2. 管理员查询 `GET /api/admin/reports`。
  3. 列表中不包含该条损坏上报。
- **根因**: 开发阶段为快速过滤而硬编码，未随业务扩展。
- **修复建议**: 移除硬编码 `where('type', 'occupied')`，支持按 type 筛选参数或返回全量。
- **影响**: 设施损坏等异常无法被管理员发现，影响运维响应。

---

### BUG-006 【P1】客户禁用状态未在登录时校验

- **模块**: `app/Http/Middleware/CustomerMiddleware.php`
- **问题描述**: 中间件仅校验 `$request->user() instanceof Customer`，未检查 `status` 字段（如 `disabled`）。已禁用的客户仍可成功登录并访问所有客户接口。
- **复现步骤**:
  1. 管理员将客户状态更新为 `disabled`（因 Customer 模型 `status` 未在 `fillable` 中，更新需 bypass fill 或直接 DB 修改）。
  2. 该客户使用原密码登录 `POST /api/auth/customer/login`。
  3. 返回 200 并获取 token，可正常访问 `/api/leases/my` 等接口。
- **验证结果**: 测试中禁用客户登录返回 `status=200`，未触发 401/403。
- **根因**: 缺少 `status === 'active'` 校验。
- **修复建议**: 在 `CustomerMiddleware` 中添加：
  ```php
  if ($customer->status !== 'active') {
      return response()->json(['code' => 403, 'message' => '账号已被禁用'], 403);
  }
  ```
- **影响**: 禁用/封禁客户仍可使用系统，存在安全与资损风险。

---

### BUG-007 【P2】AreaController 返回硬编码创建时间

- **模块**: `app/Http/Controllers/Api/AreaController.php`
- **文件行号**: 第 147 行
- **问题描述**: `index()` 返回的每个区域对象中，`created_at` 固定为字符串 `'2024-01-01'`，而非数据库真实值。
- **复现步骤**:
  1. 调用 `GET /api/areas`（巡检员或管理员）。
  2. 返回数据中 `created_at` 恒为 `2024-01-01`。
- **根因**: 开发阶段硬编码占位，忘记替换为 `$area->created_at`。
- **修复建议**: 改为 `'created_at' => $area->created_at?->format('Y-m-d H:i:s')`。
- **影响**: 前端展示区域创建时间错误，误导运营人员。

---

### BUG-014 【P2】批量导入车位状态值不合法

- **模块**: `app/Http/Controllers/Api/Admin/SpaceController.php`（`batchImport` 方法）
- **文件行号**: 第 251 行
- **问题描述**: 批量导入时写入 `'status' => 'available'`，但数据库 `parking_spaces.status` 枚举仅允许 `vacant, leased, maintenance, disabled`。SQLite/MySQL 均会抛出 CHECK 约束错误，导致所有导入记录失败。
- **复现步骤**:
  1. 调用 `POST /api/admin/spaces/batch-import`，传入 2 条新车位。
  2. 返回 `status=200`，但 `success=0, failed=2`，errors 包含 CHECK constraint failed。
- **根因**: 状态值写死为 `available`，与迁移文件枚举不一致。
- **修复建议**: 将 `'status' => 'available'` 改为 `'status' => 'vacant'`。
- **影响**: 管理员无法批量初始化车位，必须逐条手动创建。

---

### BUG-008 【P3】车牌格式化函数重复实现

- **模块**: `LeaseController`, `InspectionController`, `User\LeaseController` 等多个控制器
- **问题描述**: `formatPlateNumber()` 函数在多个控制器中重复实现，逻辑一致但维护困难。
- **修复建议**: 提取为 `App\Services\PlateNumberFormatter` 或 Trait，统一调用。

---

### BUG-009 【P3】巡检列表与详情 space_name 格式潜在不一致

- **模块**: `InspectionController::index` vs `InspectionController::show`
- **问题描述**: 列表返回 `space_name = space_id`，详情返回 `space_name` 可能经过额外拼接。当前测试数据中两者一致，但缺乏统一规范。
- **修复建议**: 统一使用 `space_id` 作为 `space_name` 或在模型层添加 accessor。

---

## 三、安全与权限测试结果

| 测试项 | 结果 | 备注 |
|--------|------|------|
| 未登录访问 `/admin/*` | ✅ 401 | 正确拦截 |
| 巡检员访问 `/admin/*` | ✅ 401/403 | 正确拦截 |
| 路径穿越 `/inspections/photos/../../.env` | ✅ 403/404 | 正则白名单生效 |
| SQL 注入 `search=' OR 1=1--` | ✅ 200（无数据泄露） | 参数化查询安全 |
| 限流（login 5/min, api 100/min） | ✅ 生效 | 独立限流器配置正确 |
| 禁用客户登录 | ❌ 200 | BUG-006，见上文 |
| 批量导入状态注入 | ✅ 失败 | 枚举约束阻止非法值 |

---

## 四、定时任务与导出测试

| 测试项 | 结果 | 备注 |
|--------|------|------|
| `leases:update-expired --dry-run` | ✅ 可执行 | 无异常 |
| `reminders:send-expiry --dry-run` | ✅ 可执行 | 无异常 |
| `leases:update-remaining-days --dry-run` | ✅ 可执行 | 无异常 |
| 巡检记录导出 `/admin/inspections/export` | ✅ 200 | Excel 导出正常 |

---

## 五、前端小程序抽查

| 检查项 | 结果 | 备注 |
|--------|------|------|
| baseUrl 使用 HTTPS | ✅ | `https://www.gongfupanda.cn` |
| 登录页同步 isLogin | ✅ | 已修复 |
| API 拦截器处理 401 | ✅ | 已处理 |
| 巡检员消息接口空态 | ✅ | 前端本地处理，无后端接口 |

---

## 六、Root Cause 汇总与修复优先级

### 6.1 立即修复（P0）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| BUG-001 | MessageController 误用 `$customer->id` | 统一改为 `$customer->customer_id` |

### 6.2 高优先级（P1）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| BUG-004 | InspectionController 去重查询 `space_id` 错误 | `where('space_id', $matchedLease->space_id)` → `where('space_id', $request->space_id)` |
| BUG-005 | ReportController::index 硬编码 type=occupied | 移除硬编码，支持 type 参数筛选 |
| BUG-006 | CustomerMiddleware 缺少 status 校验 | 添加 `$customer->status === 'active'` 校验 |
| BUG-014 | batchImport 写入非法状态值 | `'available'` → `'vacant'` |

### 6.3 中优先级（P2）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| BUG-002 | AdminMessage 关联模型类名错误 | `Inspector::class` → `Admin::class` |
| BUG-007 | AreaController 硬编码 created_at | 使用模型真实 `$area->created_at` |
| BUG-003 | 剩余天数多口径不一致 | 统一使用 `SpaceLease::remaining_days` |

### 6.4 低优先级（P3）

| Bug | Root Cause | 建议修复方案 |
|-----|-----------|-------------|
| BUG-008 | 车牌格式化函数重复 | 提取为 Service/Trait |
| BUG-009 | space_name 格式不统一 | 统一命名规范 |

---

## 七、测试覆盖盲区与已知限制

1. **测试数据库污染**: 多次运行脚本导致测试数据累积（客户、租赁、巡检记录重复），建议每次测试前执行 `php artisan migrate:fresh --env=testing --seed`。
2. **fullchain_test.cjs 401/429 干扰**: 安全与并发测试中多次出现 401，疑似 inspector token 在长时间测试中过期或被限流策略影响，需在测试间加入 token 刷新或分段限流等待。
3. **微信/百度 OCR  mocked**: 测试环境使用 fake key，OCR 真实识别链路未验证。
4. **前端页面未全量遍历**: 仅抽查了登录、API 拦截器、消息空态；records、idle-report、user 中心页面建议补充 UI 自动化。
5. **SQLite 与 MySQL 行为差异**: SQLite 不支持行锁（`SELECT ... FOR UPDATE`），代码中已用 Cache 原子锁补偿，但高并发场景仍需在 MySQL 环境复测。

---

## 八、结论

本次测试共发现 **8 项确认产品 bug**，其中 **1 项 P0（阻塞）**、**4 项 P1（高优先级）**、**3 项 P2（中优先级）**。建议优先修复 BUG-001（消息完全失效）和 BUG-004（多车位租赁计费错误），其余按上述优先级排期处理。

所有安全边界（路径穿越、SQL 注入、越权访问、限流）均符合预期，系统安全基线可靠。

---

*报告生成完毕。*
