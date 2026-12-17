# DEFECT_PATTERNS — 缺陷模式传播矩阵与根因树

> 2026-09-13 扩散排查轮。原则：每个已发现问题抽象为「问题模式」，向全站同构场景扩散；结论 = 代码分析 + 实际运行（PHPUnit 83/452）+ 数据验证。

## 一、缺陷模式清单（由本会话问题抽象）

| 模式 | 定义 | 源发 Bug |
|---|---|---|
| A. 业务口径多处手写 | 同一业务规则在 Controller/Service/Command 各自实现，口径漂移 | BUG-012（到期谓词×12 处）、014（车位反查×5 处）、016（当前租约×4 处）、017（activeLease 覆盖×4 处）、018（性能反模式×2 处）；前轮已统一 plateNumbers/allSpaceIds |
| B. 多车位租约语义落地不彻底 | `space_ids`（JSON 附加车位）特性只在部分调用点生效，「同构场景分批修复未同步」 | BUG-014、BUG-016、BUG-017 |
| C. 环境占位符 + 前端直连外部 URL 无兜底 | .env 占位符未校验即参与拼 URL；前端 img 直连、无代理/回退 | BUG-015 |
| D. 测试耦合实现细节 | 契约测试硬编码前端源码字符串，前端改进即红 | BUG-013 |
| E. 一次性修复产物残留源码树 | 根补丁脚本、游离目录、临时文件 | BUG-001/005/010 |
| F. 公共修改后回归不足 | 重构后只跑目标用例，漏连带破坏 | 本轮闭包 use 变量遗漏致 500（2 用例红后全量回归抓出） |

## 二、传播矩阵（已发现问题 → 全站扩散结果）

| 已发现问题 | 根因 | 相似代码/业务场景 | 全站排查结果 |
|---|---|---|---|
| BUG-012 到期/额度谓词散落 | DRY 缺失 | 全部 `COALESCE(used_days` 手写点 | ✅ 12 处/8 文件收口为 5 作用域；grep 残留 0（仅模型本体 + 1 处有意保留的 orderByRaw） |
| BUG-014 预期车牌 '-'（后台巡检） | covering 口径漏附加车位 | 全部「按车位查租约」调用点（16 处候选） | ✅ 5 处同类修复 → 统一 `coveringSpace/coveringAnySpace`；新增回归测试 |
| BUG-016 车位列表/详情/导出对附加车位失真 | `ParkingSpace::lease()` hasOne 只匹配主车位 | 全部 `->lease` / `activeLease()` 调用方（SpaceController×4、SpaceExport、destroy 守卫） | ✅ 统一 `SpaceLease::mapBySpace()`（车位→最新生效租约映射），6 处收口；新增回归测试 |
| BUG-017 巡检错配通知/区域统计/搜索漏判附加车位 | `ParkingSpace::activeLease()` 关系只匹配主 space_id（与 016 同源，但落在巡检/区域侧） | 全部 `activeLease()` 调用方（InspectionService 通知、InspectionController 守卫、AreaController index/spaces/search） | ✅ 新增 `resolveActiveLease()` 替代关系 + 区域三处改用 `mapBySpace()/coveringAnySpace()`；新增 `GovernanceRound9Test` 7 项锁定 |
| BUG-018 性能反模式（N+1 / 全表+PHP 过滤） | findConflicts 逐车位查、getExpiredLeases 全表加载后 PHP 过滤 | 全部「按车位批量判定」与「到期扫描」调用点 | ✅ findConflicts 改单次 `coveringAnySpace` 批量；getExpiredLeases 下推 SQL 过滤；新增回归测试 |
| BUG-015 照片全挂 | APP_URL 占位符 + 直连无兜底 | ① .env 全文占位符扫描；② 三端所有 photo_url 消费点 | ✅ APP_URL/SANCTUM_STATEFUL/SESSION_DOMAIN 全部改真实域名；后台前端补 resolveInspectionPhoto（代理→回退→占位）；小程序 records.js 验证已有 `/storage/inspections/` 提取→代理逻辑，覆盖失效域名场景，无需改 |
| BUG-013 契约测试红 | 测试耦合前端字符串 | 套件内全部前端源码断言 | ✅ 本处修复；j17/j18 等 ~6 处同类断言登记为脆性风险（行为契约有效，改前端须同步断言，见第四节） |
| BUG-001/005/010 死代码 | 修复产物残留 | 根目录游离物全扫 | ✅ 物理删除（用户授权）；`temp_original_style.css`/`routes_snapshot.txt` 等根目录文件降级登记，未动（可能被 contract_check/部署引用，待 DB/部署审计轮确认） |
| BUG-006/009/011 权限/账号歧义 | 历史演进 | 权限矩阵复核 | ✅ 已核实关单（见 BUG_LEDGER） |

## 三、根因树

```text
系统性问题 A：业务口径缺乏唯一入口（最高优先，已建「唯一入口体系」）
├── BUG-012  到期/额度谓词        → SpaceLease 5 作用域（notExhausted/exhausted/hasRemaining/expiringWithin/effectiveOrNoQuota）
├── BUG-014  按车位反查租约       → coveringSpace / coveringAnySpace
├── BUG-016  车位→当前租约        → SpaceLease::mapBySpace()
└── （前轮） 车牌解析/租约车位集  → plateNumbers() / normalizedPlateNumbers() / allSpaceIds()

系统性问题 B：多车位租约（space_ids）特性分批落地
├── BUG-014（巡检/报表/审批 5 处）
└── BUG-016（车位展示/导出/删除守卫 6 处）
    ↓ 证据：SpaceController:79 与 Inspector/LeaveRequestController 早已是正确口径
      ——同构场景被分批修复，其余调用点未同步扩散

系统性问题 C：环境契约不可验证 + 前端无兜底
├── BUG-015（APP_URL/SANCTUM/SESSION 占位符）
└── 前端照片消费点直连（后台已补兜底，小程序原生已有）

流程性问题 D：测试脆性（BUG-013）
流程性问题 E：修复产物残留（BUG-001/005/010）
流程性问题 F：回归纪律（闭包 use 事件，已固化）

系统性能问题 G：覆盖口径未批量 / 过滤未下推（本轮发现）
└── BUG-018（findConflicts N+1、getExpiredLeases 全表+PHP 过滤）
    ↓ 已收口：统一 coveringAnySpace 批量 + SQL 层 isExpired 等价过滤
```

## 四、Level 3 残留边界（已登记，非缺陷）

1. **Level 3 关系层残留已收口（2026-09-13 末轮）**：区域 `search` 与 `Admin/SpaceController::index`（status 筛选 whereHas→coveredIds、keyword 客户名 orWhereHas→matchedSpaceIds）均已改用 `coveringAnySpace`/`mapBySpace`/`allSpaceIds`，脱离 SQL 关系层主车位语义；`Admin/SpaceController::show` 的 `leases_history` 也由 `leases` hasMany（主车位）改为 `coveringSpace` 覆盖口径。**无需 MySQL 原生 JSON_CONTAINS**——covering 作用域在 SQLite 测试下已验证可用（BUG-017 套件），消除了「需部署验证」的依赖。
2. `SpaceController::show` 的 `leases_history` 原按主车位 hasMany（附加车位历史不全）——**已在本轮修复**（coveringSpace 覆盖口径）。仅剩非缺陷性展示边界：临时出租/闲置申报等以 `space_id` 单列存储的关联仍按主车位，不属租约覆盖范畴。
3. 契约测试中 ~6 处前端源码字符串断言（dp-toolbar/page-lock/quick-chip 等）：行为契约有效，前端改动时须同步（BUG-013 教训）。
4. `BUG-019` 的 FK 缺口（`inspections.vehicle_id`/`customer_id`、`space_leases.vehicle_id` 缺外键）：非阻塞建议，生产 MySQL 加 FK 需先评估存量脏数据，暂不加。

## 五、完成标准九问

1. 每个 Bug 根因？→ 见 BUG_LEDGER（016 已补全）与本文档根因树。
2-3. 同类功能/场景？→ 见传播矩阵「相似代码/业务场景」列（16 处候选、6 处 ->lease 调用方、三端 photo_url 消费点、.env 全文）。
4. 是否全部检查？→ 是（grep 全量 + 逐个读上下文分类，非按页面顺序）。
5. 是否发现新 Bug？→ **BUG-016**（车位列表/详情/导出对附加车位失真，P2）。
6. 新 Bug 已修复？→ 是（mapBySpace 统一收口）。
7. 是否回归？→ **PHPUnit 90 passed / 476 assertions 全绿**（含 BUG-014/016/017/018 新增回归测试），php -l 全过。
8. 更上层根因？→ 模式 A/B/G（已建唯一入口体系 + 覆盖口径批量 + SQL 下推，这是能一次解决多 Bug 的根因修复）。
9. 是否扩大排查？→ 下一轮：MySQL 部署验证收口 §四.1 的 Admin/SpaceController 关系层残留（JSON_CONTAINS）+ BUG-019 FK 缺口评估；性能实测（API 响应/SQL 计数/分页，需部署环境）；部署动作（.env 三项域名同步 + 三端包发布）。
