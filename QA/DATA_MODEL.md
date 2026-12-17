# DATA_MODEL — 数据模型

> 基于 `backend/app/Models`（14 个）实际关系方法扫描。数据库类型待 `.env` 确认（migration 用 Eloquent，疑似 MySQL）。

## 1. 实体与关系
```
Customer 1─┬─< Vehicle            (customer_id)
           ├─< SpaceLease         (customer_id)  ※ 多车客户用 belongsTo(vehicle_id)，非 hasOne
           ├─< Message            (customer_id)
           └─< LeaveRequest       (customer_id)

ParkingSpace 1─┬─< SpaceLease     (space_id，hasMany)
               ├─< Inspection     (space_id)
               ├─1 SpaceLease     (hasOne 当前生效租约，见下注)
               └─< TemporaryRental / LeaveRequest (space_id)

SpaceLease  belongsTo ParkingSpace, Customer, Vehicle
Inspection  belongsTo ParkingSpace, Inspector
Inspector   1─< Inspection, Report
Report      belongsTo Inspector, ParkingSpace
Message     belongsTo Customer
LeaveRequest belongsTo Customer, ParkingSpace, SpaceLease
TemporaryRental belongsTo ParkingSpace, SpaceLease
AdminMessage belongsTo Admin; 1─< AdminMessageRead
AdminMessageRead belongsTo AdminMessage
OperationLog (操作审计，独立)
User (车主账户，与 Customer 关系待确认：疑似 1:1 或 Customer 即车主)
Vehicle belongsTo Customer
```

## 2. 关键设计点 / 风险
- **`ParkingSpace.hasOne(SpaceLease)` vs `SpaceLease` 多车客户**：`SpaceLease.php:220` 注释明确「历史实现 hasOne(customer_id) 会取任意一辆车」，现已改为 `belongsTo(Vehicle, vehicle_id)`。→ 一个客户多车多租约，车位「当前生效租约」需按 `lease_id`/`space_id` + 时间窗口判定，不能用简单 hasOne。**此为业务核心，治理时需验证 `LeaseAvailabilityService` 口径与前端三处（巡检端/车主端/后台）一致**（见 memory 闲置申报口径约定）。
- **`User` 与 `Customer` 关系**：小程序车主登录走 `customer/login` + `wechatPhoneLogin`，但存在 `User` 模型。需确认 `User` 是否为另一套账号（巡检员?）还是历史残留。⚠️ 待确认。
- **软删除**：14 模型是否统一 `SoftDeletes` 待逐文件确认（未在本次扫描逐行核对）。
- **唯一约束**：`space_id` 在 `ParkingSpace` 应为唯一业务键（租约/巡检均以外键 `space_id` 关联，非自增 id）。需核对 migration 是否有唯一索引。

## 3. 待治理核查项
- 逐模型核对：`$fillable` / `$hidden`（密码字段必须 hidden）/ `SoftDeletes` / 时间戳。
- 核对 40 个 migration：索引（尤其 `space_id`, `customer_id`, `inspector_id`, `lease_id`）、唯一约束、外键、nullable、默认值。
- 确认 `User` 模型真实用途与数据是否孤儿。
