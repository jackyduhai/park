# 停车场租赁系统 Bug 诊断报告

诊断日期：2026-09-08
诊断方式：代码走查 + 测试环境实证复现（构造 `start=2026-05-03, total_days=90, used_days=27`，得到 `end_date=2026-08-01`、`remaining_days=63`，与现象描述完全吻合）

---

## 一、结论速览

| 编号 | 现象 | 是否 Bug | 定性 |
|------|------|----------|------|
| 现象1 | 租期截止 2026-08-01，车主端显示"还有 63 天到期" | **是，但非算术错误** | 口径不一致的设计缺陷 + UI 文案错配。63 是"剩余使用额度"，被当成"距到期天数"展示 |
| 现象2 | 编辑租赁时改结束时间，四个车位恒显示"可租赁" | **是** | 表面由"排除自身"触发（符合设计），实质是校验全放前端且后端无时间区间校验 |

**核心判断**：

- 现象1 的 63 不是算错，是**口径错配**。按合同日期口径，该租约已超期 38 天；按额度口径剩 63 天。系统内部同时存在三套互斥的过期判定，导致状态自相矛盾。
- 现象2 的直接触发点确实是"排除当前租约自身"，但真正的风险在于：可用性判断完全由前端基于分页缓存完成，后端 `store`/`update` 只查 `status='active'` 而**不判断时间区间**，一旦缓存不全或并发操作就会产生重复出租。

---

## 二、现象1：剩余天数 63

### 2.1 根因定位

**代码位置**：`backend/app/Models/SpaceLease.php` 第 65 行

```php
public function getRemainingDaysAttribute(): int
{
    $total = (int) ($this->total_days ?? 0);
    $used  = (int) ($this->used_days ?? 0);
    return max(0, $total - $used);
}
```

**计算表达式**：`remaining_days = total_days - used_days`

该表达式**完全不涉及当前日期，也不涉及 `end_date`**。`remaining_days` 是模型的 append 属性，数据库无此列。

### 2.2 三种口径实测对比

以构造数据复现（`lease_start_date=2026-05-03`，`total_days=90`，`used_days=27`，今天 2026-09-08）：

| 口径 | 计算式 | 结果 |
|------|--------|------|
| A. 额度口径（当前实现） | `total_days - used_days` = 90 - 27 | **63** |
| B. 日期口径（合同截止） | `end_date - today` = 2026-08-01 - 2026-09-08 | **-38 天（已超期 38 天）** |
| C. 顺延口径（车主端详情页） | `today + remaining_days` = 2026-09-08 + 63 | 有效到期日 2026-11-10 |

**63 天是否正确**：取决于业务口径。若业务为"买 N 天额度、不连续使用、用完为止"，63 算术正确；若业务为"租期到 2026-08-01 截止"，63 完全错误，应为已过期。代码注释显示产品**明确选择了额度口径**（见下），但实现上存在矛盾。

### 2.3 真正的缺陷：三套互斥的过期口径

| 位置 | 文件与行号 | 判定依据 |
|------|-----------|----------|
| 模型 `isExpired()` | `SpaceLease.php:76` | 额度口径：`remaining_days <= 0`，**返回 false** |
| 定时任务 | `UpdateExpiredLeases.php:53-59` | `$byEnd \|\| $byUsage`，`$byEnd` 按 `end_date`，**返回 true** |
| 后台列表筛选 | `Admin/LeaseController.php:34-52` | `end_date` 口径 |
| `getExpiredButNotMarkedLeases` | `RemainingDaysCalculator.php:141` | `end_date` 口径 |
| `updateLeaseRemainingDays` | `RemainingDaysCalculator.php:62` | 额度口径（调 `isExpired()`） |

**实证结果**：

```
模型 isExpired()（额度口径）         = false
UpdateExpiredLeases $byUsage        = false
UpdateExpiredLeases $byEnd（日期）  = true   ← end_date 2026-08-01 已过
综合判定 $byEnd || $byUsage          = true  → 定时任务会把该租约置为 expired

置为 expired 后：
  status          = expired
  remaining_days  = 63        ← 已过期却仍显示 63 天
  isExpired()     = false     ← 模型仍认为未过期
  前端展示         = "已过期" + "剩余 63 天"，自相矛盾
```

**注释与实现直接矛盾**：`UpdateExpiredLeases.php` 第 42 至 44 行注释写明"过期 = 使用额度用完，不再按 end_date 时间自然过期，因此不能用 `whereDate('end_date','<',today)`"，但第 56 至 58 行代码仍执行 `$byEnd = end_date < today`，构成自相矛盾。

### 2.4 加剧误导的顺延逻辑

**代码位置**：`backend/app/Http/Controllers/Api/User/LeaseController.php` 第 188 至 189 行

```php
$today = now()->startOfDay();
$effectiveEndDate = $today->copy()->addDays($remainingDays);   // 今天 + 63 = 2026-11-10
```

把"剩余额度"直接加到今天得出"有效到期日"，让 63 天看起来像是到期倒计时，是现象1最直接的误导源。第 221 行 `extended_days` 计算方向也反了，`max(0, ...)` 后又恒为 0。

### 2.5 修复方案

需要先与业务确认唯一口径。两条路径：

**路径 A：保留额度口径（推荐，与现有注释一致）**

1. 统一 `UpdateExpiredLeases`，删除 `$byEnd` 分支，只按额度判定
2. 车主端文案改造：把"还有 N 天到期"改为"剩余使用额度 N 天"，并单独展示合同截止日 `end_date`
3. 删除或修正 `getBySpaceId` 的顺延逻辑（`effectiveEndDate`），避免虚构到期日

**路径 B：改回日期口径**

1. `getRemainingDaysAttribute` 改为按 `end_date` 计算
2. 同步修改 `isExpired()`、`isExpiringSoon()`、`updateLeaseRemainingDays`

**无论选哪条，都必须先做的止血项**：

```php
// SpaceLease.php：让 remaining_days 感知状态，避免"已过期却剩余 63 天"
public function getRemainingDaysAttribute(): int
{
    if ($this->status === 'expired') {
        return 0;
    }
    return max(0, (int) ($this->total_days ?? 0) - (int) ($this->used_days ?? 0));
}
```

---

## 三、现象2：车位可用性未做占用校验

### 3.1 根因定位

**代码位置**：`admin/js/app.js` 第 1056 至 1115 行 `querySpacesAvailability()`

**前端匹配与排除逻辑**（1072 至 1080 行）：

```javascript
const spaceLeases = leases.filter(lease => {
    if (excludeLeaseId && (lease.id == excludeLeaseId || lease.lease_id == excludeLeaseId)) {
        return false;                       // ← 排除当前编辑的租约
    }
    const leaseSpaceId = lease.space?.space_id || lease.space?.id || lease.space_id;
    const leaseSpaceIds = lease.spaces ? lease.spaces.map(s => s.space_id || s.id) : [leaseSpaceId];
    return leaseSpaceIds.includes(spaceId) || leaseSpaceIds.includes(parseInt(spaceId));
});
```

**时间重叠判断**（1091 行）：

```javascript
if (startDate <= leaseEnd && endDate >= leaseStart) { ... }
```

闭区间判断，逻辑本身正确（字符串 `YYYY-MM-DD` 字典序等价于时间序）。

### 3.2 对您四个排查方向的逐项回应

| 排查方向 | 核查结论 |
|----------|----------|
| 起止时间开闭区间处理 | **基本正确**。`startDate <= leaseEnd && endDate >= leaseStart` 是标准闭区间相交判断。需注意：A 租约 `end=08-01` 与 B 租约 `start=08-01` 会被判为重叠一天，若业务允许"当天交接"则属误杀，需业务确认 |
| 编辑场景排除自身是否排除了全部占用 | **是，这正是直接原因**。李四的 4 个车位同属一个租约（`space_ids` 字段支持多车位），排除该租约后 4 个车位再无其他占用记录，`spaceLeases` 为空数组，`startDate/endDate` 完全不参与判断，因此改结束时间不影响结果 |
| 是否遗漏生效中与未开始租约的过滤 | 前端按时间区间判断，未开始租约若区间重叠会被检出，此项无遗漏。**但后端完全不做时间区间判断**，是更严重的缺口 |
| 是否仅依赖状态字段未按租期范围校验 | **后端正是如此**。见下 |

### 3.3 后端冲突校验的真实缺口

**新增**：`Admin/LeaseController.php` 第 165 至 175 行

```php
$existingLease = SpaceLease::where('status', 'active')
    ->where(function ($query) use ($spaceId) {
        $query->where('space_id', $spaceId)
              ->orWhereJsonContains('space_ids', $spaceId);
    })
    ->exists();
```

**编辑**：`Admin/LeaseController.php` 第 388 至 394 行

```php
$conflict = SpaceLease::where('status', 'active')
    ->where('lease_id', '!=', $lease->lease_id)
    ->where(function ($query) use ($spaceId) {
        $query->where('space_id', $spaceId)
              ->orWhereJsonContains('space_ids', $spaceId);
    })
    ->exists();
```

**两处都只判断 `status='active'`，完全没有时间区间条件**。后果有两个方向：

- **漏判**：两条时间完全重叠的租约，只要其中一条状态非 active（例如被误置为 terminated），就会被放行
- **误杀**：一条 2026-01-01 至 2026-02-01 的旧租约只要状态仍为 active，就会阻止 2026-07-01 的新租约，尽管时间毫无交集

**与前端完全不一致**：前端按时间区间，后端按状态存在性。同一操作在两个层面结论可能相反。

### 3.4 附带发现的两个前端隐患

1. **分页缓存导致漏检（高危）**：`state.dataCache.leases` 来自 `GET /admin/leases`，默认 `pageSize=20`，只缓存当前页。租约超过 20 条时，其他页的占用记录不在缓存中，冲突检测静默遗漏，全部显示"可租赁"。
2. **字段缺失静默失效**：若 `end_date` 为 `null` 或 `undefined`，`startDate <= undefined` 恒为 `false`，冲突判断整段跳过，车位恒显示"可租赁"，且不报错。

### 3.5 修复方案

**第一步（必须）：后端补上时间区间校验，作为唯一权威**

```php
// 新增与编辑共用：判断某车位在 [newStart, newEnd] 是否被占用
$conflict = SpaceLease::where('status', 'active')
    ->where('lease_id', '!=', $currentLeaseId)          // 编辑时排除自身，新增时传空
    ->where(function ($q) use ($spaceId) {
        $q->where('space_id', $spaceId)
          ->orWhereJsonContains('space_ids', $spaceId);
    })
    // 左边界：已有租约开始日 <= 新租约结束日
    ->whereDate('lease_start_date', '<=', $newEnd)
    // 右边界：已有租约结束日 >= 新租约开始日（end_date 为空时用 start + total_days 兜底）
    ->whereRaw(
        'COALESCE(end_date, DATE_ADD(lease_start_date, INTERVAL total_days DAY)) >= ?',
        [$newStart]
    )
    ->exists();
```

等价 SQL 条件（区间相交标准式）：

```sql
WHERE status = 'active'
  AND lease_id <> :current_lease_id
  AND (space_id = :space_id OR JSON_CONTAINS(space_ids, :space_id_json))
  AND DATE(lease_start_date)                                        <= :new_end_date
  AND COALESCE(end_date, DATE_ADD(lease_start_date, INTERVAL total_days DAY)) >= :new_start_date
```

相交条件是 `new_start <= old_end AND new_end >= old_start`，闭区间。若业务要求"当天可交接"，改为严格小于：`new_start < old_end AND new_end > old_start`。

**第二步：新增专门的后端可用性查询接口，取代前端本地判断**

```
GET /api/admin/spaces/availability?start_date=&end_date=&exclude_lease_id=
```

返回每个车位的 `available / occupied / conflict` 及冲突方信息。前端不再依赖分页缓存做业务判断，只负责渲染。

**第三步：前端改造**

- `querySpacesAvailability` 改为调用新接口，不再读 `state.dataCache.leases`
- 排除自身的语义保留，但改为由服务端 `exclude_lease_id` 参数处理
- 编辑态下，对**已被本租约占用**的车位显式标注"本租约使用中"，不要显示成"可租赁"，避免误以为空闲

**第四步：边界处理**

- 新增接口与写入校验必须共用同一个 `LeaseAvailabilityService`，避免前后端各写一套
- 并发写入用现有 `Cache::lock` + 事务（store 已实现，update 需补齐）

---

## 四、需补充的边界用例

| 编号 | 场景 | 预期结果 | 当前风险 |
|------|------|----------|----------|
| 1 | 续租，新结束日与后续租约区间重叠 | 拒绝并提示冲突方 | 后端不判断区间，可能放行 |
| 2 | 续租，新结束日无重叠 | 允许 | 后端按 status 误杀（若存在无关 active 租约） |
| 3 | 退租（terminated）后该车位重新租赁 | 允许，terminated 不算占用 | 需确认 status 过滤条件含 terminated 排除 |
| 4 | 到期（expired）后重新租赁 | 允许 | 同上 |
| 5 | 跨天边界：A 租约 end=08-01，B 租约 start=08-01 | 按业务确认是否允许当天交接 | 当前闭区间判为冲突，可能误杀 |
| 6 | 跨天边界：A end=08-01，B start=08-02 | 允许 | 应无冲突 |
| 7 | 多车位同时编辑，其中 1 个有冲突 | 整体拒绝，事务回滚，车位状态不变 | 需确认 update 事务已覆盖 |
| 8 | 编辑时缩小车位范围，释放的车位 | 立即变为可租赁 | 释放逻辑已存在，需与区间校验联动 |
| 9 | 编辑时新增车位 | 新增车位必须单独做区间校验 | 当前只校验 status，无区间 |
| 10 | 未开始的租约（start 在未来）参与检测 | 区间重叠时应判冲突 | 依赖 status=active，若状态非 active 会漏判 |
| 11 | 多车位租约与自身比较 | 不得与自身冲突 | 编辑已用 `lease_id !=` 排除；新增无此问题 |
| 12 | `end_date` 为 null（MySQL 生成列异常） | 用 `start + total_days` 兜底 | 当前前端字符串比较会静默失效 |
| 13 | 额度用尽（used_days = total_days） | `isExpired()` 为 true，状态翻转 | 额度口径下生效 |
| 14 | 并发创建同一车位租约 | 仅一条成功 | store 有 Cache::lock，update 需补齐 |

---

## 五、建议修复优先级

| 优先级 | 事项 | 理由 |
|--------|------|------|
| P0 | 后端 `store`/`update` 补时间区间校验 | 直接关系数据完整性，当前可产生重复出租 |
| P0 | 统一过期判定口径（删除 `$byEnd` 或明确保留） | 当前状态与展示自相矛盾 |
| P1 | 新增后端可用性查询接口，前端改为调用 | 消除分页缓存漏检 |
| P1 | 车主端文案与口径对齐 | 消除"已过期却剩 63 天"的用户困惑 |
| P2 | 修正 `effectiveEndDate` 顺延逻辑与 `extended_days` | 消除虚构到期日 |

---

## 六、需在生产库核实的数据

我无法直接访问生产数据库，以下需您确认：

```sql
SELECT lease_id, space_id, space_ids, lease_start_date, end_date,
       total_days, used_days, status
FROM space_leases
WHERE customer_id = (SELECT customer_id FROM customers WHERE name = '李四');
```

**核实要点**：

1. 四个车位是否属于**同一个租约**的 `space_ids`（若是，现象2 的直接原因即被确认）
2. `total_days - used_days` 是否确为 63
3. 该租约当前 `status` 是 active 还是 expired（若为 active，说明定时任务 `leases:update-expired` 未按预期执行或未配置 crontab）

若第 3 点为 active 且定时任务未跑，则现象1 的表面症状（显示 63 天）会持续存在，需一并检查 crontab 配置。
