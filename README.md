# 智慧停车巡检系统（PARK）

智慧停车场管理系统，包含 **管理后台**（Web 端）、**微信小程序**（巡检端 / 车主端）与 **Laravel 后端**。

<div align="center">

| 管理后台登录页 | 管理后台仪表盘 |
|---|---|
| ![管理后台登录页](./docs/screenshots/admin-login.png) | ![管理后台仪表盘](./docs/screenshots/admin-dashboard.png) |

| 小程序登录页 | 车主首页 |
|---|---|
| ![小程序登录页](./docs/screenshots/miniprogram-login.png) | ![车主首页](./docs/screenshots/miniprogram-user.png) |

</div>

---

## 一、目录职责（重要，先读这一节）

| 路径 | 职责 | 是否为部署源 |
|---|---|---|
| `backend/` | Laravel 后端应用，**服务端应用根** | ✅ 是 |
| `backend/public/admin/` | **管理后台前端唯一真源** | ✅ 是 |
| `miniprogram/` | 微信小程序（本地编译上传，不走云端） | ✅ 是（走微信开发者工具） |

### ⚠️ 前端真源只有一处

**管理后台前端源码的真源是 `backend/public/admin/`，没有第二处。**

历史上项目根目录曾存在一份 `PARK/admin/` 副本，2026-04-24 后停止更新并与真源分叉。它曾被误当作部署源，导致服务器前端长期停留在 4 月版本、多轮修复未生效。该副本及旧打包脚本均已归档删除，不再保留在仓库中。

**若在项目根目录再次看到 `admin/`，说明出现了异常，请立即执行 `python deploy_tool.py check` 排查。**

---

## 二、部署流程

### 本地：`deploy_tool.py`

所有打包、校验动作统一走这一个脚本。旧的九个打包脚本均已删除，**不要再用**。

```bash
python deploy_tool.py check                   # 1. 部署前自检，任一 FAIL 阻止打包
python deploy_tool.py pack --files <路径>...   # 2. 打包（自动递增版本号 + 生成 md5 清单）
python deploy_tool.py verify <zip>            # 3. 校验包与磁盘逐字节一致
```

`check` 会拦住四类历史事故：前端取错源、废弃副本重现、资源版本号不一致、换行符被改成 CRLF。

### 服务端：`apply_package.sh`

```bash
bash apply_package.sh          # 自动定位包（不假设存放位置）
bash apply_package.sh <zip>    # 显式指定包
```

按序完成：定位包 → 包内路径安全检查 → 备份前端到 `public/admin.bak-<时间戳>` → 解压（含 CRC 校验）→ 清三种缓存 → 按清单逐文件 MD5 核对 → 检查 `storage` 属主。任一文件不符会打印 `[FAIL]` 并给出回滚命令。

### 服务端：`setup_static_cache.sh`

Nginx 缓存策略配置，默认只预览，加 `--apply` 才写入，并带 `nginx -t` 校验与失败自动回滚：

```bash
bash setup_static_cache.sh          # 预览将要注入的配置
bash setup_static_cache.sh --apply  # 备份、注入、校验、失败自动回滚
```

配置已注入过也可重复执行：脚本会识别已有配置块，内容一致则跳过，内容有变化则**原地替换**（先备份），无需手工回滚。

本地回归测试（不碰服务器）：

```bash
bash ops-tests/static_cache/run_tests.sh      # 六场景全跑
bash ops-tests/static_cache/run_tests.sh 2    # 只跑场景 2
```

背景与原理见 `setup_static_cache.sh` 脚本顶部注释。

---

## 三、静态资源缓存约定（必须遵守）

站点通过 Nginx 反向代理到后端，静态资源原本由 PHP 进程吐出，**没有任何 `Cache-Control` 响应头**，浏览器只能走不确定的启发式缓存。现已改为：

| 资源 | 策略 | 依据 |
|---|---|---|
| `/admin/**/*.js`、`*.css`、图片、字体 | `public, max-age=31536000, immutable`（一年 + 不变） | URL 带 `?v=` 版本号，版本变则 URL 变 |
| `/admin/index.html` | `no-cache, no-store, must-revalidate` | 入口必须实时，保证拿到最新资源清单 |

**配置里只写 `add_header Cache-Control`，不要写 `expires`。** `expires` 指令会隐式再生成一条 `Cache-Control`，两者并存会让响应出现两条重复头。

**验证方式看条数，不只看内容**：`curl -sI <url> | grep -ci cache-control` 应输出 `1`。输出 `2` 说明 `expires` 又被写回去了。该策略已于 2026-09-10 在服务器上线并复验通过。

**这套策略成立的前提是「改前端必须提升版本号」。** 漏改一次，用户会强缓存旧 JS 一年且无感知。为此 `deploy_tool.py pack` 在打包含前端文件时**自动递增版本号**，无需手工维护。

若需手工调整版本号：`python deploy_tool.py bump --version 20260911a`。

---

## 四、项目结构与目录映射

```
PARK/
├── backend/                    → 服务端应用根（按实际部署路径放置）
│   ├── app/
│   ├── config/
│   ├── routes/
│   ├── public/                 → 站点文档根
│   │   └── admin/              → 管理后台前端真源
│   └── tests/
├── miniprogram/                → 微信小程序（由微信开发者工具上传）
├── ops-tests/static_cache/     → setup_static_cache.sh 的本地回归测试（不碰服务器）
├── deploy_tool.py              → 本地打包与校验唯一入口
├── apply_package.sh            → 服务端一键部署（备份 + 逐文件核对）
├── setup_static_cache.sh       → 服务端 Nginx 缓存策略配置
└── README.md
```

**打包时的路径映射**：包内一律使用服务端相对路径（`app/`、`config/`、`routes/`、`public/`、`miniprogram/`），**不带 `backend/` 前缀**。因为服务端 Laravel 直接在应用根目录，`unzip -o` 到根目录即可。`deploy_tool.py` 会自动完成这个映射。

---

## 五、部署信息

具体服务器地址、域名与面板路径不在仓库中记录，请以运维侧配置为准。

| 项 | 说明 |
|---|---|
| 应用根目录 | 由部署环境决定，可通过 `PARK_APP` 环境变量指定 |
| 访问入口 | 由部署环境决定 |
| 站点架构 | Nginx 反向代理 → 后端 PHP 进程（默认 `127.0.0.1:6789`） |
| Nginx 配置 | 由部署环境决定，可通过 `PARK_VHOST_DIR` 指定 |
| 应用时区 | Asia/Shanghai |

### 运维红线

1. **禁止用 root 执行 `php artisan`**：会令 `storage/` 文件属主变为 root，`www` 用户写不进日志与缓存，Laravel 会**静默吞掉异常**（表现为「提示成功但没反应」，极难排查）。执行后务必核查属主。
2. **禁止在无备份的情况下覆盖 `public/admin/`**：使用 `apply_package.sh` 带自动备份的脚本。
3. **`config/` 改动后必须 `php artisan config:clear`**：否则配置不生效。

---

## 六、测试

```bash
cd backend && php vendor/phpunit/phpunit/phpunit
```

当前状态：`OK (104 tests, 520 assertions)`

| 套件 | 用例 | 覆盖 |
|---|---|---|
| `tests/Feature/EndToEndAcceptanceTest.php` | 49 | 端到端验收，A–J 十组 |
| `tests/Feature/AuditRegressionTest.php` | 20 | 前六轮审计问题回归 |
| `tests/Feature/GovernanceRound9Test.php` | 多车位租约、可用性、性能口径回归 |
| `tests/Feature/CodeReview20261217Test.php` | 4 | 代码梳理轮缺陷回归（active-lease 字段、end_date 空保护、space_no 口径） |

### 已知测试环境盲区

测试使用 SQLite 内存库，而生产使用 MySQL，且 **SQLite 默认不启用外键约束**。因此涉及级联删除、唯一索引冲突、事务隔离的缺陷，在测试中可能无法暴露，需在生产同构环境补充验证。

---

## 七、相关文档

| 文档 | 内容 |
|---|---|
| `README.md`（本文档） | 项目结构、部署流程、运维红线、测试状态 |
| `deploy_tool.py` | 本地打包与校验唯一入口（附 `--help` 说明） |
| `apply_package.sh` | 服务端一键部署脚本（备份 + 逐文件核对） |
| `setup_static_cache.sh` | Nginx 静态资源缓存策略注入脚本 |
| `contract_check.js` | 前后端接口契约核对脚本 |
| `ops-tests/static_cache/` | 缓存策略本地回归测试（不碰服务器） |
| `backend/database/migrations/` | 数据库表结构迁移文件 |

历史测试报告、审计报告、部署手册等已不再随仓库保留，如有需要请向运维侧索取。
