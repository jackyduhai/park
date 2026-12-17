# FUNCTION_MAP — 功能地图

> 基于 `routes/api.php` + `miniprogram/pages/` 实际扫描。模块 → 页面 → API → 业务规则 → 角色。

## 1. 模块总览
| 模块 | 小程序页面 | 后台（admin 前缀） | 核心模型 |
|---|---|---|---|
| 认证登录 | `login` | `admin/login` | Admin / Customer / Inspector / User |
| 区域管理 | `areas`（巡检员看区域车位） | `areas CRUD` | ParkingSpace（按 area 分组） |
| 车位管理 | `spaces`（车主看我的车位） | `spaces CRUD/import/export/availability` | ParkingSpace |
| 巡检 | `inspect, manual-input` | `inspections`（只读+导出） | Inspection |
| 异常上报 | `report` | `reports`（handle） | Report |
| 租赁（车主） | `user/leases, spaces` | `leases CRUD/import/renew/terminate` | SpaceLease |
| 临时出租 | （巡检员/后台） | `temporary-rentals` | TemporaryRental |
| 闲置申报 | `idle-report, user/leave-requests` | `leave-requests`（approve/reject） | LeaveRequest |
| 消息通知 | `message, user/index` | `messages`（管理员消息） | Message / AdminMessage |
| 客户管理 | — | `customers CRUD/import/export/reset-password` | Customer / Vehicle |
| 巡检员管理 | — | `inspectors CRUD/reset-password` | Inspector |
| 管理员管理 | — | `admins CRUD/change-password` | Admin |
| 操作日志 | — | `operation-logs` | OperationLog |
| 数据统计 | `user/index`（车主首页） | `statistics/*`（dashboard/trend/ranking/heatmap…） | 聚合查询 |
| 关于我们 | `about/about` | `settings/about`（get/save） | Setting |
| 图片/OCR | `inspect`（OCR 识别车牌） | `inspections/photos/{file}`（代理） | 文件存储 |

## 2. API 分组与守卫（来自 routes/api.php）
- 公开：`auth/*login`, `customer/wechat-login`, `settings/about`, `inspections/photos/{file}`(图片代理, throttle:120)。
- `admin` 中间件组：所有后台管理接口（区域/统计/日志/消息/车位/租赁/客户/巡检员/异常/管理员/设置）。
- `inspector` 中间件组：OCR、区域车位、巡检、异常上报、巡检员端闲置申报。
- `customer` 中间件组：车主消息、我的租赁、闲置申报（提交/查询/撤销）、`/user/*` 租赁与巡检查看。
- 全局（无前缀，自解析角色）：`/user`, `/logout`, `/user/reset-password`(throttle:5)。

## 3. 角色 × 功能矩阵（摘要）
| 功能 | 车主 | 巡检员 | 普通管理员 | 超级管理员 |
|---|---|---|---|---|
| 登录 | ✓ | ✓ | ✓ | ✓ |
| 查看我的车位/租赁 | ✓ | — | 后台 | 后台 |
| 提交巡检/异常 | — | ✓ | 后台只读 | 后台只读 |
| 闲置申报 | ✓(车主端) | ✓(现场) | 审批 | 审批 |
| 管理客户/巡检员 | — | — | 部分 | 全部+重置密码 |
| 重置他人密码取明文 | — | — | ✗（仅超管） | ✓ |
| 管理管理员账号 | — | — | ✗ | ✓ |

## 4. 未发现项（扫描结论）
- 无「车主」独立页面目录（车主=login 模式 + `user/*` 承载），符合预期。
- 无孤儿页面：18 个页面均有对应业务与接口。
- `reports` 巡检员端可 `store`；后台 `handle`；车主端无上报入口（符合业务：异常由巡检员上报）。
