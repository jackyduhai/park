# PARK 项目长期记忆

> 方法论在技能，过程在日报 `YYYY-MM-DD.md`，此处只留结论。｜前端版本号 `?v=20260910e`｜线上基线提交 `f7c6ae3`

## 服务器 218.25.54.60

- PARK `/www/wwwroot/218.25.54.60_888`（:6789 + www.gongfupanda.cn）｜运费 `freight-system`（:80）｜GEOFlow `/www/wwwroot/GEO`（:8081, PG db:geo）｜CRM `/www/wwwroot/CRM`｜企微 `wecom.*`（09-09 起 502 未查）
- 系统时区 UTC，Laravel `Asia/Shanghai`
- 红线：**别用 root 跑 artisan 只说对一半**——本机 `www` 是 `/sbin/nologin`（`su - www -c` 必失败），改用 `su www -s /bin/bash -c` 又会把 PATH 重置到系统 php 8.1.2 被 composer platform_check 拦下（要求 >=8.4）。**可靠做法 = root 跑 `php artisan`，跑紧跟 `chown -R www:www storage bootstrap/cache` 并 `stat -c %U storage` 验 www**；root 的 `php` 就是宝塔 8.4（`/www/server/php/84/bin/php`，判据 `php --ini` 指向 `84/etc/php-cli.ini`）｜判活目录用 `grep 目录名 /www/server/panel/vhost/nginx/*.conf`｜解压前确认包内无顶层目录

## 上线与部署

- **流程、判据、踩坑全在技能 `laravel-bt-panel-deploy`**：核查顺序、指纹核对、路由缓存、属主、CRLF、Nginx 缓存、路径映射
- 项目特有：打包必须显式含 `database/`（硬依赖 `inspections.request_id`、`admin_message_reads`）；包放应用根、裸文件名解压，**不要放 /tmp**；前端真源唯一 `backend/public/admin/`，版本号由 `deploy_tool.py pack` 自动递增
- 工具链：`deploy_tool.py`（check/bump/pack/verify）、服务端 `apply_package.sh`、`setup_static_cache.sh`；旧脚本已归档，不要用
- 本地 Bash 工具需先 `export PATH=/usr/bin:/bin:/mingw64/bin:/c/Windows/System32:$PATH`，否则 dirname/head/tail 全部 not found（环境 shim 损坏）
- 端到端复跑入口：`bash ops-tests/qa-e2e/run_idle_e2e.sh`（自建库+种子+单实例服务+17 项断言，跑完自动清进程）

## 小程序

- 复用 `utils/date.js`（`resolvePickerValue`）、`utils/toast.js`（`Toast.show`）、`utils/format.js`（`formatBeijing`）；新页面别直接用 `wx.showToast`
- `app.wxss` 已落设计令牌 + 全局类：`.btn-submit`（提交按钮唯一形态，**蓝 type="info"，09-11 起弃用 warning 橙**）。注意 Vant Weapp 色板：**primary=绿 #07c160、info=蓝 #1989fa**（与 Vue 版直觉相反），蓝色必须 info；field 右图标事件是 `bind:click-icon`；新页面提交按钮一律 `type="info"`
- 离线单测 `node ops-tests/miniprogram/test_date_submit.js`；Vant 契约见技能 `wechat-miniprogram-page-verify`
- **加载态唯一入口 = `utils/loading.js`（09-17 定）**：请求层与页面层共用同一计数器（`begin`/`end`/`reset`）。铁律两条：① `wx.showLoading/hideLoading` 与 `wx.showToast/hideToast` 是**两套** API，`Toast.clear()` **绝不能**用 `wx.hideToast` 关 loading；② **每个 `Toast.loading` 必须有配对的 `Toast.clear`** —— 计数泄漏 +1 的后果不是「多转一会」，而是后续所有请求的遮罩**再也不显示**。新增页面别再自己写 `wx.showLoading`。回归测试 `ops-tests/miniprogram/test_loading_pairing.js`
- **离线数据唯一入口 = `utils/offline.js` 的 `OfflineManager`（09-17 定）**：待传队列键 `pending_inspections`（**裸键、无前缀**），而 `utils/storage.js` 写出的键都带 `parking_` 前缀，两边互不可见。**禁止「A 处写、B 处读」或对着裸键 `wx.getStorageSync`** —— 历史缺陷就是这么产生的（待传记录读错键 ⇒ 离线列表恒空；车位/区域缓存写读不同键 ⇒ 缓存从未生效，该功能已整条移除）
- `utils/storage.js` 已收敛为 4 个导出（`setStorage/getStorage/removeStorage/clearStorage`）；`utils/format.js` 收敛为 4 个（`formatPlateNumber/validatePlateNumber/formatDate/formatBeijing`）；`utils/api.js` 方法**全部有调用点**（新增死方法请连同调用方一起评审）
- 新增契约校验：`node ops-tests/miniprogram/test_import_contract.js`（运行时 require 拿真实导出面，校验全部解构导入 → 当前 112 处 0 问题）。**静态正则解析 `module.exports` 会漏嵌套导出**（`dialog.js` 实际是 `{ Dialog: {…} }`），必须运行时校验
- 全页面冒烟：`node ops-tests/miniprogram/test_pages_bootstrap.js`（遍历 app.json 19 个页面，真跑 require→Page()→onLoad→onShow；含容错 wx Proxy 桩）。**动过大范围删除/改过 utils 后必跑**
- 列表渲染回归：`node ops-tests/miniprogram/test_list_render.js`（用**后端真实结构**驱动 areas/records 两页，断言列表真能出数据 + WXML 变量都在 data 里）。**报「列表页空白」时先跑它** —— 它区分「数据为空」与「渲染坏了」
- **WXML 引用了 data 里没有的变量 = 静默渲染为空**（不报错、不警告）。这类缺陷表现为「加载态永不显示」「空状态永不显示」「列表恒空」，极难排查。**新增/改动 wxml 后核对一遍变量来源**；注意 data 键缩进不固定、`setData` 有嵌套对象，正则要按缩进与大括号配对取。**wxml 注释里也不要写 `{{...}}` 字面量**（会被扫描工具计入）
- **小程序禁用触发 `@babel/runtime` helper 注入的语法（09-17 定）**：`[...a]`、`const [x]=expr`（含形参 `([a,b])=>`）、`{...a}`/`{...rest}`、`f(...args)`、**`{ [k]: v }` 计算属性键**、`for...of`。增强编译会注入 helper，工具侧解析不可控 ⇒ 报 `module '@babel/runtime/helpers/xxx.js' is not defined`、页面 JS 加载失败、**整页空白**（伴随 `Component is not found in path "wx://not-found"`）。**修法 = 改写成 `concat`/下标取元素/`Object.assign`/先建 patch 再 setData/传统 for，装依赖已验证无效**。守卫 `ops-tests/miniprogram/test_no_helper_syntax.js`。**三条判据：① 报错行号在文件顶部 require 区，真凶在文件内任意位置；② 扫描类工具必须跨行 + 双向验证（新代码全过且旧代码必红），按行正则会把「`...item,` 单独占一行」整片漏判（首轮漏 19 处）；③ 动态 setData 路径（`recordList[0].x`）别写成计算属性字面量，用 `patch[key]=v` 再 setData**
- 小程序「局部更新 setData」唯一形态：`const patch = {}; patch['recordList[' + i + '].photo_url'] = v; this.setData(patch);`（先例 `pages/user/records.js::setPhotoState`）
- **隐私接口（09-17 定）**：实际只使用 **Camera（拍照/识别）+ Album（相册选图）**；**不得**留未使用的地理位置、相册写入等隐私 API 包装（审核扫描会标记，Location 还需后台单独申请接口权限）。已删 `app.js` 三个零调用包装；注释里也别写被删 API 标识符（扫描计入注释文本）
- **DS 规范权威**：`miniprogram/DESIGN_SYSTEM.md`（颜色/圆角/阴影/组件/图标令牌；§1.6 图标规范：单色圆头、页内入口 120×120 墨迹≈84%、笔画≈12px、语义必须匹配）。页内入口图标由 `scripts/gen_quick_action_icons.py` 生成（Pillow 4× 超采样，可复现）

## 契约速查

- 后台 `baseURL`=`/api`；小程序 `BASE_URL`=`https://www.gongfupanda.cn`
- 登录 `/api/auth/admin/login`（**不是** `/api/admin/login`）；`/api/admin/*`、`/api/inspector/*`、`/api/customer/*`
- 分页统一 `data.list` + `data.pagination`；静态路由须排在 `{id}` 之前
- `GET /api/user/inspections/grouped`：`space_id`（单车位，响应 `{space_id,range,days}`）与 **`space_ids`（逗号分隔，批量，响应 `{range,groups:{spaceId:[days]}}`）** 二选一，后者为性能专项新增；前端 `getGroupedInspectionsBatch` 失败会回退逐车位
- 性能专项结论（09-14）：热路径禁用 `whereDate/whereMonth` 包裹列（改范围比较）；列表/统计类接口禁止循环内查询；`utils/storage.js` 读路径禁打日志（token 每请求都读）；页面自管 loading 时 API 必须传 `{loading:false}`（否则与请求层默认全屏遮罩叠两层）；静默后台请求（离线补传、切前台刷小红点）一律关遮罩
- 后台取「今天」用 `date-utils.js` 的 `getLocalDateStr()`，别用 `toISOString().split('T')[0]`
- 闲置申报语义（09-12 定）：授权车牌只豁免**非登记**车辆、**允许为空**（纯闲置登记）；登记车辆在窗口内停放**照常扣减**，巡检端两段式确认（`need_confirm` → `confirm_idle`）；`idle_period` 口径 = pending+approved，巡检端/车主端/后台三处必须一致。**登记车牌优先于临时出租名单**（巡检判定里 `coversSpace` 排在租约匹配之前，必须先排除登记车牌，否则误填一个车牌就能让整条规则失效）；审批/手动新建临时出租时命中登记车牌直接 400
- Laravel Excel 导入三坑见技能 `laravel-e2e-contract-audit`

## 卫生与遗留

- 基线 `4797314` + `f7c6ae3`；**无远端**，只在本机，磁盘损坏即全丢
- `.gitattributes`（`* text=auto eol=lf`）务必保留
- `_legacy/`：`admin-20260424/`、`debug-scripts/`、`build-scripts/`
- 待确认清理：根目录游离 `app/Http/Controllers/Api/Admin/{InspectorController,TemporaryRentalController}.php`；`.workbuddy/memory/2026-09-10/` 孤立日志
- 未修：file 锁仅单机有效（多节点须 Redis + `space_leases` 唯一约束）｜明文密码仅超管重置返回（BUG-006 权衡，禁止入 operation_log）｜性能项待补规模基线
- 文档索引：根目录 `*_2026091*.md` 系列 + `系统审计报告_第一轮.md`、`系统修复报告_Phase8-22.md`、`端到端验收测试报告_第七轮.md`

## 系统治理 /QA/（2026-09-13 起）
- 治理事实库 `D:\Trea\PARK\QA\`（9 文件）；Context 压缩后先读 CURRENT_STATUS+BUG_LEDGER 恢复状态
- 后端 PHPUnit 本机可跑：`cd backend && php artisan test`（SQLite :memory:；php 须 `D:/` 路径、cwd=backend）；**当前基线 100 passed/508 assertions**（性能专项后；含 `PerfBaselineTest` 性能基线与 `PerfOptimizationsTest` 行为锁定）
- 租约到期/额度判定唯一入口 = `SpaceLease` 5 作用域（notExhausted/exhausted/hasRemaining/expiringWithin/effectiveOrNoQuota），禁止再手写 whereRaw COALESCE(used_days)
- 「按车位反查租约」唯一入口 = `coveringSpace/coveringAnySpace` 作用域；「车位→当前租约」唯一入口 = `SpaceLease::mapBySpace()` + `ParkingSpace::resolveActiveLease()`（hasOne lease 关系只匹配主车位，附加车位场景禁用）；车牌展示唯一入口 `plateNumbers()`
- 缺陷模式/根因树/残留登记 = `QA/DEFECT_PATTERNS.md`；.env.production 是 GBK 编码，改 env 用 python 一次写入+回读验证（交替写会丢）
- 后台前端照片一律走同源代理 `/api/inspections/photos/{file}`（app.js `resolveInspectionPhoto`），APP_URL 已改 `https://www.gongfupanda.cn`（服务器侧 .env 待同步）
- 车主账号唯一实体 = Customer；User.php 为脚手架遗留（config/auth.php 引用）勿删
- 已清理：根游离 app/、6 个根补丁脚本（均入 _legacy/）、乱码空目录
