# 智慧停车巡检系统（PARK）

一套面向**停车场**的巡检计费与运营管理系统：巡检员用小程序拍照打卡，系统自动识别停放车辆并按「实际停放天数」扣减租户额度；管理后台负责车位、租约、异常与审批的日常运营。

## 系统是什么

传统车位按自然日计费——车停没停都扣一天。本系统把计费口径改为**使用额度制**：租户签约 N 天额度，巡检员每日巡检打卡，**当天确实停放才扣 1 天**，可跨不连续日期使用，额度用完合同结束。车位闲置期间可申报临时出租，授权车牌停放不扣租户额度，实现空置时段变现。

**计费口径的代码依据**：`SpaceLease` 模型注释明确「按使用额度计费，签约 N 天额度可跨不连续日期使用」；巡检控制器在当日无停放记录时 `counted === 0` 才执行 `increment('used_days')`，即"停一天扣一天"。

## 三端构成与使用方式

| 端 | 使用者 | 日常操作 |
|---|---|---|
| **微信小程序 · 巡检端** | 停车场巡检员 | 扫车位 → 拍照（百度 OCR 自动识别车牌）→ 确认提交；异常情况一键上报；支持**离线打卡**（地下车库无网时先存本地，网络恢复自动补传，`request_id` 幂等防重复落库） |
| **微信小程序 · 车主端** | 租户（车位承租人） | 查看名下车位、剩余额度、每日停车记录与照片凭证；车位长期不用时**申报闲置**，申报通过后该时段授权的临时车辆停放不扣自己额度 |
| **管理后台（Web）** | 停车场运营方 | 数据概览仪表盘（今日巡检/错配/到期趋势/区域热力）；车位/租约/客户/巡检员的增删改查与 Excel 导入导出；异常上报处理；**闲置申报审批**（通过后自动生成临时出租窗口）；全部写操作留操作日志 |

> 三种登录入口（巡检员 / 车主 / 管理员）共用一个小程序，登录页 Tab 切换；后台独立 Web 域名。

## 核心业务流程

```
巡检员拍照打卡 ──→ OCR 识别车牌 ──→ 与该车位租约登记车牌比对
                                        │
                 ┌──────────────────────┼──────────────────────┐
                 ▼                      ▼                      ▼
           车牌匹配（租户车）      车牌匹配（临时授权）        车牌不匹配 / 无租约
           正常记录                 临时停放记录              错配告警（通知管理端）
           扣减 1 天额度            不扣租户额度
           （当日已扣则跳过）       （当日已扣则跳过）
```

配套机制：

- **闲置申报 → 临时出租**：租户申报闲置 → 管理员审批并填写授权车牌 → 时段内授权车牌停放免扣、不告警（空授权名单不放行任何车牌，杜绝"空名单=全免"后门）
- **错配处理**：识别车牌与登记车牌不符时自动标记错配，管理端可筛选处理，租户端可见提示
- **自动到期**：额度用完次日自动翻转租约状态；提前 7/3/1 天向租户发站内到期提醒
- **照片治理**：巡检照片每日自动归档至冷存储，释放在线空间

## 工程亮点

| 维度 | 说明 |
|---|---|
| **计费准确** | 额度扣减用数据库端条件自增（`WHERE used_days < total_days`），配合车位级 + 租约级分布式锁，杜绝并发双扣；`request_id` 唯一索引幂等防重放 |
| **离线可用** | 巡检端地下车库无网可打卡，恢复后自动补传，幂等键保证不重复扣费 |
| **适老设计** | 小程序按 `DESIGN_SYSTEM.md` 规范开发：大字号、大按钮、分段式车牌键盘，目标用户包含中老年租户 |
| **安全内建** | 登录防爆破限流、图片代理扩展名白名单防 XSS、照片路径防穿越、管理端操作全留痕（`OperationLogService`） |
| **测试覆盖** | 后端 104 tests / 520 assertions（端到端验收 + 多轮审计回归 + 性能专项），小程序端 11 个冒烟脚本，前后端接口契约核对脚本 100% 命中 |
| **职责清晰** | 单一实现原则：建租约、可用性判定、车牌归一化各只有一个入口，历史上"三套口径"的缺陷已收敛 |

## 适用场景

- **包月/长期车位运营方**：需要"按实际停放计费"而非按自然日计费的停车场，避免"人不在还扣费"的租诉
- **多车位、多车辆租户**：一份租约绑定多个车位与多块车牌（新能源+燃油混挂），巡检按全量口径判定
- **分区域外包巡检**：巡检员按区域或按车位分配辖区，跨区打卡被服务端拒绝，杜绝"替他人车位打卡扣额度"
- **有空置变现需求的场站**：租户闲置期申报 → 临时出租授权车牌 → 空置时段创造收益

## 技术栈

`Laravel 10` + `MySQL` + `Redis 缓存`（token / 分布式锁 / 限流） · 原生微信小程序（Vant Weapp） · 后台为原生 HTML/JS 单页 · 百度 OCR 车牌识别 · Sanctum 多角色 Token 鉴权

---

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

---

## 八、License

本项目采用 [MIT License](LICENSE) 开源许可。

你可以自由地使用、复制、修改、合并、发布、分发、再授权和/或销售本软件的副本，唯一的要求是在所有副本或实质性部分中保留上述版权声明与许可声明。

```
Copyright (c) 2026 jackyduhai

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
```

软件按「原样」提供，不附带任何明示或暗示的担保。完整条款见仓库根目录的 [`LICENSE`](LICENSE) 文件。
