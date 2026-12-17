# REGRESSION — 回归与测试基础设施

> 记录可执行的验证手段与回归范围。

## 1. 已有测试资产
| 资产 | 路径 | 内容 | 结果 |
|---|---|---|---|
| **后端 PHPUnit 套件** | `backend/tests/Feature/{AuditRegressionTest,EndToEndAcceptanceTest,GovernanceRound9Test}.php` | 审计回归（幂等/去重口径/额度耗尽/越权/token 过期/上传 webshell 防护/公共消息按人已读/多车位租约预期车牌/车位列表附加车位当前租约）+ 端到端验收（三端登录隔离/车位/租约全流程/巡检扣减/闲置申报闭环/统计口径）+ 第九轮治理回归（resolveActiveLease 覆盖附加车位/错配通知送达/findConflicts 批量/getExpiredLeases SQL 过滤/区域统计与列表与搜索覆盖附加车位/后台车位列表 status=leased·available 与 keyword 覆盖附加车位/后台详情 leases_history 覆盖附加车位），**486 断言** | ✅ **94 passed / 0 failed**（2026-09-13 第九轮治理末段，BUG-017 全站收口后） |
| 小程序离线断言 | `ops-tests/miniprogram/test_date_submit.js` | 日期解析 / 提交按钮 / 全站按钮形态等 43 项 | ✅ 43 PASS（2026-09-13 重跑） |
| 端到端 E2E（进程级） | `ops-tests/qa-e2e/run_idle_e2e.sh` | 自建库+种子+单实例服务+17 项断言，跑完自动清进程 | 前序轮次使用，本轮未重跑 |
| 契约核查 | `contract_check.js`（根） | 前端调用接口 vs 后端存在性 | 历史资产 |
| 部署工具 | `deploy_tool.py`（check/bump/pack/verify）、`apply_package.sh`、`setup_static_cache.sh` | 上线打包/校验 | 在用 |

## 1.5 后端套件运行方式（本机已验证）
```bash
cd D:/Trea/PARK/backend && php artisan test --no-coverage
```
- `phpunit.xml` 已配置 **SQLite :memory:**（DB_CONNECTION=sqlite / DB_DATABASE=:memory:），无需 MySQL。
- 本机 PHP 8.1.34 CLI 含 pdo_sqlite/sqlite3/mbstring/tokenizer/openssl。
- ⚠️ 环境坑：php 不认 `/d/...` 路径（须 `D:/...`）；artisan 必须以 `backend/` 为 cwd（否则 vendor 相对路径找不到）；Bash shim 的 dirname/cd 报错为已知噪声。

## 3. 回归纪律（每次公共修改必做）
- 改公共组件/Token/Service/API/状态机 → 跑 `test_date_submit.js` + 受影响模块断言 + 关联前端/后台。
- 改路由 → 验证静态路径不被 `{id}` 吞（现有路由已固化顺序，新增必遵）。
- 改权限 → 越权用例（车主查他人、巡检员越权写）。

## 4. 本轮已回归
- 后端 PHPUnit：BUG-012~018 修复后 **94 passed / 486 assertions 全绿**（含第九轮 `GovernanceRound9Test` 11 项：resolveActiveLease 覆盖附加车位、错配通知送达、findConflicts 批量、getExpiredLeases SQL 过滤、区域统计/列表/搜索覆盖附加车位、后台车位列表 status=leased/available 与 keyword 覆盖附加车位、后台详情 leases_history 覆盖附加车位；期间 search 用例曾因 AreaController 未落 covering 口径 1 用例红，修复后复跑全绿）。
- 小程序离线断言：`test_date_submit.js` 43 项全过（BUG-002/003/004/008 修复后）。
- 后台前端 `app.js`（照片统一解析）：`node --check` 语法通过；改动 PHP `php -l` 全过。
- .env：SANCTUM/SESSION 域名项 python 写入+回读验证（该文件多次交替写曾出现丢失）。
- 死代码删除：stray-root-app 与 6 个补丁脚本物理删除（删除前已确认零引用/零 autoload 影响）。
