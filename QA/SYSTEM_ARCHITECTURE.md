# SYSTEM_ARCHITECTURE — PARK 系统架构事实库

> 建立日期：2026-09-13。本文件是系统级治理的「单一事实来源」之一，所有结论基于实际扫描，非推测。

## 0. 一句话定位
PARK 是一套「智慧停车巡检」业务系统：微信小程序（车主 + 巡检员双角色） + Laravel 后端 API + Vue 管理后台，三端通过 REST API 联动。

## 1. 物理子系统（实际存在的代码）
| 子系统 | 路径 | 技术栈 | 入口/部署 |
|---|---|---|---|
| 微信小程序（前端） | `miniprogram/` | 原生小程序 + Vant Weapp | 微信开发者工具；`BASE_URL=https://www.gongfupanda.cn` |
| Laravel 后端 | `backend/` | Laravel + Sanctum + MySQL(Eloquent) | `backend/artisan`；`baseURL=/api`（后台）；部署于 `218.25.54.60` |
| 管理后台（Vue SPA） | `backend/public/admin/{css,js,images,index.html}` | Vue（构建产物，源码未在仓库内） | 由后端静态托管 |

> 注意：管理后台**真源不在** `backend/resources/`（那里只有 `app.js`/`bootstrap.js`/`welcome.blade.php` 占位）。SPA 构建产物在 `backend/public/admin/`，源码仓库内缺失，治理时需标记为「源码不可见，仅能审计产物/接口」。

## 2. 后端分层（已扫描）
```
routes/api.php ──▶ Controller/Api/{根, Admin, User, Inspector}
                        │
                        ▼
                   Service/ (10 个)
                        │
                        ▼
                   Model/  (14 个实体)
                        │
                        ▼
                   Database (40 migrations, Eloquent)
```
辅助层：`Helpers/`、`Imports/`、`Exports/`、`Exceptions/`、`Providers/`、`Support/`。

### Controllers（Api 下）
- 根：`AreaController, AuthController, InspectionController, LeaseController, OcrController, ReportController, Controller`(基类)
- Admin（14）：`AdminBaseController, AdminController, CustomerController, InspectionController, InspectorController, LeaseController, LeaveRequestController, MessageController, OperationLogController, ReportController, SettingController, SpaceController, StatisticsController, TemporaryRentalController`
- User（4）：`InspectionController, LeaseController, LeaveRequestController, MessageController`
- Inspector（1）：`LeaveRequestController`

### Services（10）
`CacheService, InspectionService, LeaseAvailabilityService, LeaseService, LeaveRequestService, NotificationService, OperationLogService, PhotoArchiveService, RemainingDaysCalculator, WechatService`

### Models（14）
`Admin, AdminMessage, AdminMessageRead, Customer, Inspection, Inspector, LeaveRequest, Message, OperationLog, ParkingSpace, Report, SpaceLease, TemporaryRental, User, Vehicle`

## 3. 认证与权限
- 鉴权：Laravel Sanctum Token；三类身份（巡检员 `inspector`、车主 `customer`、管理员 `admin`）由 `TokenResolver` 解析，路由中间件 `inspector`/`customer`/`admin` 分别守卫。
- 管理员角色：`Admin.role === 0` = 超级管理员，`1` = 普通管理员（`isSuperAdmin()` 判定）。
- 限流：RateLimiter `login`(每 IP 5/min)、`api`(默认)、`export`、`strict`。

## 4. 前端（小程序）结构
`pages/` 共 18 个 wxml：
`login, areas, inspect, manual-input, report, my-reports, message, spaces, idle-report, reset-password,
about/{about,agreement,privacy}, records,
user/{index, profile, detail, records, leave-requests}`
- 双角色：巡检员（`inspect/areas/report/manual-input` 等）、车主（`user/*/spaces/idle-report/leases/messages`）。无独立「车主目录」，车主是 `login` 的「车主登录」模式。
- Design System：`miniprogram/DESIGN_SYSTEM.md` 已建立（颜色 Token / 圆角三档 / 阴影 / 按钮形态 `type="info"` 蓝）。

## 5. 已知外部系统（同服务器，非本仓库）
`freight-system`(:80)、`GEOFlow`(:8081, PG)、`CRM`、企微 `wecom.*`。本治理以 PARK 仓库（`backend/`+`miniprogram/`）为边界，外部系统仅作依赖说明。

## 6. 待确认 / 风险点
- 管理后台 Vue 源码不在仓库 → 后台视觉/交互治理只能审计接口契约与产物，无法直接改源码。
- 数据库类型（MySQL/PG）需在 `backend/.env` 或 migration 中确认（本仓库未扫描 env）。
- 根目录存在若干一次性补丁脚本与乱码目录，见 BUG_LEDGER。
