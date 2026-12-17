# CURRENT_STATUS — 当前状态快照

> 生成：2026-09-13。用于 Context Compression 后恢复状态。

## 1. 治理进度
- 系统扫描：✅ 已完成（架构/功能/数据/接口/权限五张图建立）
- /QA/ 事实库：✅ 已建 9 份（架构/功能/数据/接口/权限/缺陷/历史/状态/回归）
- 小程序 Design System：✅ 已建立并合规（前序 + 本轮收敛）
- **后端测试基线：✅ 已刷新为 PHPUnit 94 passed / 486 assertions（SQLite :memory: 本机可跑）**
- 后端深度审计：✅ 已完成（Services 逐文件：findConflicts N+1、getExpiredLeases 全表+PHP 过滤已修复 = BUG-018；CacheService/OperationLogService/RemainingDaysCalculator 审计健康；巡检/区域侧 activeLease 覆盖口径已收口 = BUG-017）
- 数据库 migration 审计：✅ 已完成（40 个迁移核完；补 3 个次级索引迁移 = BUG-019；FK 缺口登记建议）
- MySQL `JSON_CONTAINS`/`whereRaw`/`COALESCE` 残留 grep：✅ 已完成（无越界口径漂移，COALESCE 仅位于 SpaceLease 作用域内部）
- 部署：✅ **已完成（2026-09-14 09:55 实测）**。合并包 `PARK_第九轮治理_性能专项_20260914.zip`（1735 条目、verify 0 FAIL、前端 `20260912d`）已上线，判据全中：`unzip` 落位、两条迁移 `09_13 [8] Ran` + `09_14 [9] Ran`、清缓存成功、`storage` 属主 `www`、`index.html` 版本 `?v=20260912d`。**第九轮治理 + 性能专项的后端与后台前端已在生产生效**
- 性能实测：🔶 代码层已完成并复测（见 `性能专项_优化报告_20260914.md`）；**生产 MySQL `EXPLAIN` 与真机性能面板待跑**
- 小程序发布：⚪ **待办**（需在微信开发者工具编译上传；在此之前旧小程序 + 新后端可正常工作，批量接口带回退）

## 2. 缺陷统计
| 级别 | 累计发现 | 已修复/关闭 | 遗留 OPEN |
|---|---|---|---|
| P0 | 0 | 0 | 0 |
| P1 | 1 | 1 (BUG-009) | 0 |
| P2 | 9 | 9 (002/006/011/012/014/015/016/017/018；006 WONTFIX 其余 FIXED) | 0 |
| P3 | 9 | 8 (001/003/004/005/008/010/013/019) | 1 (BUG-007 §4待办，用户明确不阻塞) |

> 当前 **P0=0 / P1=0 / P2=0**，唯一 OPEN 为 BUG-007（用户节奏控制）。另 §四.1 Admin/SpaceController 关系层残留与 BUG-019 FK 缺口为**非阻塞建议**，留待 MySQL 部署验证轮。缺陷模式抽象与根因树见 `DEFECT_PATTERNS.md`。

## 3. 待办（下一轮优先级）

1. **小程序发布（唯一阻断项）**：在微信开发者工具编译 `miniprogram/` 并上传发布；体验版先验「区域页首屏只转一次」「车主首页最近 7 天正常」。后端已兼容旧小程序（批量接口带回退），无发布窗口风险。
2. **生产性能实测**：MySQL `EXPLAIN` 核对三个新索引命中（`inspections(space_id,is_temporary,inspect_time)`、`space_leases(status,lease_start_date)`、`leave_requests(status)`）；真机性能面板复核首屏与 setData。
3. **打包排除 `miniprogram/`（建议）**：`pack --all` 会把 1500+ 个小程序文件（含 `node_modules`）解压进 web 根，公网可扫且运行无必要；建议在 `collect_files` 中排除，改由小程序专用通道发布。
4. **git 基线缺失（建议优先）**：仓库 `git rev-list --all --count = 0`（1872 文件未提交、无远端），磁盘损坏即全丢；建议用 `git-baseline-hygiene` 建基线，并评估加远端/备份。
5. BUG-019 FK 缺口评估是否加约束（先查存量脏数据，非阻塞）。
6. 根目录游离临时文件处置（`temp_original_style.css` / `routes_snapshot.txt` 等，待确认 `contract_check` 依赖）。
7. BUG-007：§4 三项 DS 待办（用户节奏）。

> **已闭环（留档备查，勿重复处理）**
> - **`www` 身份跑 artisan 走不通**：`www` 登录 shell 是 `/sbin/nologin`（`su - www -c` 报 `account is currently not available`）；改 `su www -s /bin/bash -c` 会把 PATH 重置到系统 php 8.1.2，被 `platform_check`（要求 ≥8.4）拦死。**正确做法 = root 跑 `php artisan`，紧跟 `chown -R www:www storage bootstrap/cache` 并验 `stat -c %U storage`**（root 的 php 就是宝塔 8.4）。技能错误对照表与 MEMORY.md 旧红线均已修正。
> - **打包泄漏 `bootstrap/cache/*.php`**：本地 dev 的包发现清单（含 require-dev 的 collision）曾被打进包导致 artisan 全挂；工具已加「排除 `bootstrap/cache/*.php`、保留 `.gitignore`」，线上亦已清理。
> - **部署清单里的「额外上传物」是高频失败点**（`apply_package.sh` 连续两轮未传 → 命令整段空转）；流程已简化为「**只传 1 个 zip + 粘一段命令**」。
> - **判据陷阱**：`curl "...?v=新版本号"` 返回 200 不能证明前端已更新（nginx 忽略查询串）；**权威判据 = `public/admin/index.html` 里的 `?v=` 与 `migrate:status`**。手册 5.1 与技能均已补充。

> 注：`DEFECT_PATTERNS` §四.1/§四.2 的「关系层残留」已于末轮用 SQLite 兼容的 covering 作用域收口，**不再依赖 MySQL 部署验证**（原担心的 `JSON_CONTAINS` 不兼容已证伪：covering 作用域在 SQLite 测试下可用）。

## 4. 已知约束
- 管理后台 Vue 源码不在仓库 → 仅能审计接口契约与产物。
- 性能/SQL 实测需借助 `run_idle_e2e.sh` 或部署环境；数据库类型待 `.env` 确认（生产 MySQL / 测试 SQLite）。
