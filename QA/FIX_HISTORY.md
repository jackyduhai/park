# FIX_HISTORY — 修复历史

> 仅记录已落地修复。每次修复含：时间、问题、根因、改动、影响、回归。

## 2026-09-10 ~ 09-12（前序多轮，来自既有审计报告）
- **第 1~8 轮系统审计/修复**：累计修复路由通配吞静态路径、405 PUT/POST 兼容、BUG-009 自动登录 403、CSV 导入 422、OCR 车牌识别、闲置申报口径统一（登记车牌优先于临时出租名单）、统计口径、部署源归一与缓存优化等。详见仓库 `系统审计报告_第*轮.md`、`端到端验收测试报告_第七轮.md`、`生产部署验收报告.md` 等既有文档（本轮不重复抄录，以彼为权威）。
- **小程序 Design System 建立**：`miniprogram/DESIGN_SYSTEM.md` 落地（颜色 Token / 圆角三档 / 阴影 / 按钮形态 `type="info"` 蓝 / 图标规范）。

## 2026-09-13（前序会话收尾）
- **BUG-002 滚动容器阴影**：根因 = scroll-view 裁剪 box-shadow；修复 = `.areas-section` padding 归零、`.area-list` 加 padding:32rpx（留白下沉）。全站同类审计：user/detail、user/records、spaces、message、report、user/index(leave-popup-body) 均结构性安全。
- **BUG-003 车主页 DS 合规**：`#ff4d4f`→`#ee0a24`(5处)；`border-radius:24rpx`→`var(--radius-card)`（user/* 全部，徽标→`var(--radius-pill)`）。
- **BUG-004 登录文案**：两处统一。
- **回归**：`ops-tests/miniprogram/test_date_submit.js` 43 项全过（含「全站无 type=primary 按钮」断言）。

## 2026-09-13（本轮）
- **BUG-001 清理游离死代码**：确认根 `app/` 无 composer 映射、无引用，quarantine 至 `_legacy/stray-root-app-20260913`（可逆）。
- **建立 /QA/ 事实库**：SYSTEM_ARCHITECTURE / FUNCTION_MAP / DATA_MODEL / API_CONTRACT / PERMISSION_MATRIX / BUG_LEDGER / FIX_HISTORY / CURRENT_STATUS / REGRESSION 九份文件，内容基于实际扫描。
- **后端测试基线建立（重大发现）**：`backend/tests/` 存在真实 PHPUnit 套件（`AuditRegressionTest` ~20 用例 + `EndToEndAcceptanceTest` ~40+ 用例，445 断言），`phpunit.xml` 用 SQLite :memory:，本地可跑。命令：`cd backend && php artisan test --no-coverage`（PHP 8.1.34 本机可用；注意 artisan 需 cwd=backend，php 路径用 `D:/` 风格）。
- **BUG-013 契约测试过期断言**：基线首跑 80 过 1 挂（idle-report 快捷胶囊 Toast 断言）。根因=前端 UX 改进（冒号→空格 + 'info',1200ms）未同步测试；确认行为正确后对齐断言。
- **BUG-012 DRY 统一（本轮核心）**：到期/额度谓词 12 处/8 文件 → `SpaceLease` 5 个查询作用域（notExhausted/exhausted/hasRemaining/expiringWithin/effectiveOrNoQuota）。SQL 等价，`php -l` 全过，**PHPUnit 81 passed / 445 assertions 全绿**。
- **BUG-005/010 清理**：6 个根补丁脚本移入 `_legacy/debug-scripts/`；乱码空目录用 Python 确认后删除（bash 对该路径编码失真，须用 Python）。

## 2026-09-13（下午：用户报障修复 + 遗留全清）
- **BUG-015 巡检照片加载失败（用户报障）**：双根因 ① `APP_URL=https://your-domain.com` 占位符使 `Storage::url()` 生成的 photo_url 全部失效；② 后台前端直连 photo_url 无兜底。修复：APP_URL 改 `https://www.gongfupanda.cn`（.env/.env.production，服务器侧待同步）；`app.js` 新增 `resolveInspectionPhoto`（同源代理优先 → 原始 URL 回退 → 占位图），列表缩略图与明细大图两处统一；wxfile:// 识别为「照片未同步」；proxyPhoto 删每图 2 条 info 日志。历史失效 URL 无需刷库（代理按文件名兼容）。
- **BUG-014 预期车牌号缺失（用户报障）**：后台巡检列表只查主 `space_id`，多车位租约（space_ids 附加车位）反查不到 → expected_plate '-'。全局同类扫描 16 处，确认 5 处同类遗漏（后台列表、ReportController×2、LeaveRequest 审批校验回退、UpdateExpiredLeases --space），统一 `SpaceLease::coveringSpace/coveringAnySpace` 作用域修复；车牌展示改走唯一入口 `plateNumbers()`；新增回归测试 `test_admin_inspections_expected_plate_covers_secondary_space`。**踩坑**：重构后闭包 `use ($leases,...)` 未同步改 `$leaseBySpace` 致 500（2 用例红），修正后全绿——公共修改后必须全量回归，不能只跑目标用例。
- **BUG-011 收口**：车主账号唯一实体 = Customer（users 表零业务查询）；User 为脚手架遗留被 `config/auth.php` 引用 → 保留，清理 AuthController 未用 import。
- **BUG-006 核实关单**：operation_log 零明文（显式字段白名单），响应一次性明文为业务设计 → WONTFIX。
- **BUG-008 修复**：4 页 5 处 `border-radius:24rpx` → `var(--radius-card)`，全站残留 0。
- **死代码删除（用户授权）**：`_legacy/stray-root-app-20260913/` 与 6 个补丁脚本物理删除。
- **回归**：后端 PHPUnit **82 passed / 448 assertions 全绿**；小程序离线断言 43 项全过；app.js `node --check` 通过；改动 PHP `php -l` 全过。

## 2026-09-13（扩散排查轮：问题模式抽象 + 同类全站清查）
- **方法论**：将本会话全部已修复问题抽象为 6 个缺陷模式（A 口径多处手写 / B 多车位语义分批落地 / C 环境占位符+直连无兜底 / D 测试脆性 / E 修复产物残留 / F 回归纪律），按模式全站横向扫描。产出 `QA/DEFECT_PATTERNS.md`（模式清单 + 传播矩阵 + 根因树 + Level 3 残留登记 + 九问自检）。
- **BUG-016（扩散新发现，P2→FIXED）**：`ParkingSpace::lease()` hasOne 只匹配主车位 → 后台车位**列表/详情/导出/删除守卫** 6 处对附加车位失真（误判 available、租户车牌缺失）。修复：新增 `SpaceLease::mapBySpace()` 统一「车位→最新生效租约」映射，6 处收口（含 activeLease 反查去全表扫描）；新增回归测试锁定。
- **模式 C 扩散结果**：`.env` 的 SANCTUM_STATEFUL_DOMAINS / SESSION_DOMAIN 占位符同步修复（.env.production 为 GBK 编码，须按二进制/python 处理，sed 多次交替写会出现写入丢失，最终以 python 写入+回读验证落地）；小程序端 records.js 照片转换经验证已覆盖失效域名场景，无需改。
- **踩坑**：.env 多次 sed/python 交替写出现写入丢失（SANCTUM 行消失），教训=同一文件多处修改用单一脚本一次写入并回读验证。
- **回归**：后端 PHPUnit **83 passed / 452 assertions 全绿**（含 BUG-014/016 两条新增回归测试）；php -l 全过。
