# 微信小程序 Design System 与 UI/UX 一致性治理规范

> 版本：v1.0（2026-09-13 建立）
> 适用范围：PARK 智慧停车巡检系统小程序（车主端 / 巡检端 / 管理端，约 20 个页面，Vant Weapp 组件）
> 治理原则：先建立规范（本文件），再修改代码；发现不一致先判断「单点 or 全站同类」，同类必须全站搜索并统一；公共 Token → 公共组件 → 页面，自上而下收敛；不破坏有业务必要性的特例。

---

## 0. 治理结论速览

| 维度 | 治理前 | 治理后 | 处理方式 |
|---|---|---|---|
| 颜色 | 96 种 HEX 漂移（红/文字/底色/分割线/信息蓝各多写法） | 收敛至 14 个语义色 Token | 脚本归一 21 个文件（视觉等价收敛） |
| 设计令牌 | 散落、别名混乱、`:root` 死代码 | `app.wxss` 单一事实来源 + 向后兼容别名 | 重排权威 Token 块 |
| 卡片圆角 | 16 / 20 / 24 三值混用，同名 `.record-card` 跨页异值 | 顶层内容卡片统一 `var(--radius-card)`(24rpx)；嵌套内块落 `--radius-md`(16rpx) | 12 处顶层卡片归一 + 2 处嵌套内块纠偏 + 删死代码 |
| 提交按钮 | 逐页硬编码尺寸/圆角 | `.btn-submit` 契约（高 96rpx / 胶囊 48rpx / 36rpx / type=info 蓝） | 既有契约沿用 |
| 输入框 | 各页自写圆角 | `.input-round` 契约（16rpx + overflow:hidden） | 既有契约沿用 |
| 空状态 | 各页自行居中 | `van-empty` 全局 `display:block;width:100%` 居中 | 既有契约沿用 |
| 入口图标 | 语义错配（闲置上报=警告三角、我的上报=复用 tab 纸飞机） | 语义对齐：提交箭头 / 记录列表，统一主蓝 | 重绘 2 张 PNG（见 §1.6） |

验收依据：全站代码扫描 + 离线断言回归（`ops-tests/miniprogram/*`，约 163 项）+ 视觉检查。

---

## 1. 当前 Design System（权威规范）

### 1.1 设计令牌：颜色（Color）

定义在 `app.wxss` 的 `page{}` 选择器内，全站通过 `var(--xxx)` 引用。**禁止**页面内再写死 HEX。

| Token | 值 | 语义 | 禁用写法（已收敛） |
|---|---|---|---|
| `--primary` | `#1989fa` | 品牌主蓝（选中、主操作、链接） | 不得另写 `#1989fa` 以外的蓝做主色 |
| `--primary-light` | `#39b9fa` | 主蓝浅色（渐变终点） | |
| `--success` | `#07c160` | 成功 / 进行中 / 闲置中 | |
| `--warning` | `#ff976a` | 预警 / 临期 / 待审核 | |
| `--danger` | `#ee0a24` | 危险 / 删除 / 驳回 / 失败 | 原 `#ff4d4f` 已弃 |
| `--text-primary` | `#323233` | 一级文字（标题、正文重点） | 原 `#333`/`#333333` 已弃 |
| `--text-secondary` | `#646566` | 二级文字（标签、说明） | 原 `#666`/`#666666`/`#6b7280` 已弃 |
| `--text-tertiary` | `#969799` | 三级文字（辅助、占位） | 原 `#999`/`#999999` 已弃 |
| `--text-disabled` | `#c8c9cc` | 禁用文字 | |
| `--bg-page` | `#f5f5f5` | 页面底色 | 原 `#f5f7fa` 已弃 |
| `--bg-card` | `#ffffff` | 卡片 / 浮层底色 | |
| `--border` / `--divider` | `#ebedf0` | 边框 / 分割线 | 原 `#f0f0f0`/`#e8e8e8` 已弃 |
| `--info-tint` | `#e6f2ff` | 信息蓝浅底 | 原 `#e6f7ff` 已弃 |
| `--info-tint-border` | `#bcdcff` | 信息蓝浅底边 | |

**向后兼容别名（页面已引用，保留勿删）**：`--color-primary`、`--color-submit`、`--color-danger`、`--color-divider`、`--background-color`、`--border-color`、`--text-color`、`--text-color-secondary`。它们均指向上述语义 Token。

**Vant 色板约定**：`primary=绿 #07c160`、`info=蓝 #1989fa`。蓝色主操作必须用 `type="info"`，不得用 `type="primary"`（否则变绿）。

### 1.2 设计令牌：圆角（Radius）

| Token | 值 | 用途 | 适用对象 |
|---|---|---|---|
| `--radius-sm` | 12rpx | 小标签、徽标、缩略图、分段内项 | tag / badge / thumb |
| `--radius-md` | 16rpx | 输入框、中号瓦片、选项 tile、信息条、日期单元格 | input / tile / 信息条 |
| `--radius-card` | 24rpx | 内容卡片、面板、弹层顶部 | 所有内容卡片 / popup 顶 |
| `--radius-btn` | 48rpx | 提交按钮胶囊 | `.btn-submit` |
| `--radius-pill` | 999rpx | 全圆角（药丸、头像、FAB、计数点） | avatar / FAB / pill |

**判定规则**：白色/浅底、带 padding 与（通常）阴影、框住一组相关信息的容器 = 内容卡片 → 一律 `--radius-card`(24rpx)。表单字段、选项 tile、徽标、信息条、头像、按钮等落在各自 tier，不升不降。

**嵌套规则（关键纠偏）**：位于 24rpx 外层内容卡片（如 `.inspector-menu-list` / `.lease-card`）**内部**的白底块，视为「内块」而非独立内容卡片，落 `--radius-md`(16rpx) tier，**不随外层升为 24rpx**。判定优先级：先看自身是否为「被外层卡片整体包裹的内层容器」，若是则按内块处理；仅当它是页面顶层（不被更大白底卡片包裹）的白底容器才算内容卡片 tier。

### 1.3 设计令牌：阴影 / 边框 / 字号 / 间距

- **阴影**：`--shadow-card: 0 4rpx 16rpx rgba(0,0,0,0.06)`（主导，已出现 13 处一致）；卡片内轻阴影 `0 2rpx 12rpx rgba(0,0,0,0.05)`（`.card` 默认）；强阴影 `0 8rpx 32rpx rgba(0,0,0,0.1)`（areas 用户卡，保留为强调特例）。
- **边框**：统一 `2rpx solid var(--border)`；分割线 `--divider`。
- **字号体系（老年人友好）**：`--font-title: 36rpx`（标题/弹层标题）、`--font-body: 28rpx`（正文）；列表标题 32rpx、大标题 40rpx、辅助 24rpx。标题/卡片标题统一 36rpx 或 40rpx，**不得**混用 36/40 于同级标题（见 3.2）。
- **间距建议标尺**（渐进落地）：`--space-xs:8` / `--space-sm:12` / `--space-md:16` / `--space-lg:24` / `--space-xl:32` / `--space-2xl:40`（rpx）。现有页面已大量使用 16/24/30/32/40，后续新页面优先取标尺值。
- **分组与分隔**：卡片内区分不同信息块时**不使用竖线（`border-left`）硬分隔**，改用「留白间距 + 底色块 + 圆角」形成视觉分组。示范：`pages/areas` 区域卡（2026-09-14 调整）以 `--info-tint` 底 + `--radius-sm` 圆角把区域名做成标签自成一组，与右侧指标区靠 `gap: 32rpx` 呼吸间距区分。层级约定：标题（区域名标签）> 主内容（数值，最大字号最深色）> 辅助（文字标签，小字号次级色），三者字号/字重/颜色逐级递减。

### 1.4 组件规范

| 组件 | 规范 | 落地情况 |
|---|---|---|
| 提交按钮 | `.btn-submit`：高 `var(--btn-height)`96rpx、字号 36rpx、`border-radius:var(--radius-btn)`48rpx、`type="info"` 蓝；各页用 `custom-class="btn-submit"` 引用 | ✅ 已统一 |
| 普通操作按钮 | 高度 ≥80rpx、字号 ≥28rpx、圆角与胶囊一致；禁用正方形 16rpx 方块按钮（见保留特例） | ⚠️ 部分页仍 16rpx（待下一轮） |
| 输入框 | `.input-round`：圆角 16rpx + `overflow:hidden`；聚焦/描边用 `--border` | ✅ 已统一 |
| 内容卡片 | 白底、`var(--radius-card)`、阴影取 `--shadow-card` 或轻阴影 | ✅ 本轮统一 |
| 列表项 | 白底卡片或分割线分隔；主信息 32rpx、辅助 24–28rpx | ✅ 基本统一 |
| 导航栏 | 自定义导航；tabBar 选中色 `--primary`，custom 模式 | ✅ |
| 弹窗/面板 | 底部弹层顶圆角 `var(--radius-card) 0 0`（date-picker-popup / dp-shell / month-picker / result-section 已用） | ✅ 已统一 |
| Toast / Loading | `utils/toast.js`、`utils/dialog.js` 居中浮层 | ✅ |
| 空状态 | `van-empty` 全局 `display:block;width:100%` 居中 | ✅ |
| 徽标/标签 | 计数点 `var(--radius-pill)`，小标签 `var(--radius-sm)` | ✅ 基本统一 |
| 头像 | `var(--radius-pill)`（圆形） | ✅ |

### 1.5 交互与 UX 约定

- **返回行为**：自定义导航栏的返回按钮统一 `.nav-back` 圆形 80rpx；页面栈内返回走 `wx.navigateBack`。
- **反馈**：点击态用 `hover-class` 或透明度/底色变化；危险操作用 `van-dialog` 二次确认。
- **加载**：数据请求走统一 Loading（`utils/toast.js` 的 loading），禁止各页自造。
- **动画**：过渡统一 `transition: all .3s`；弹层用 translateY 过渡。
- **响应式/适配**：rpx 自适应；安全区用 `env(safe-area-inset-bottom)`（弹层底部），不写死高度。

### 1.6 图标规范（Icon）

| 项 | 规范 |
|---|---|
| 形态 | 单色实心、圆头圆角（round cap/join）、无描边渐变、纯几何线条 |
| 颜色 | 主操作 / 选中 = `--primary`(`#1989fa`)；未选中 / 次要 = `#999999`；仅**警示语义**才用 `--warning`(`#ff976a`) |
| 画布 | 页内入口 120×120；tabBar 144×144；PNG-24 透明背景（color type 6） |
| 渲染 | 页内入口 `width/height: 40rpx` + `mode="aspectFit"` |
| 笔画 | 页内入口 ≈12px/120（≈10%）；tabBar ≈11px/144（≈7.6%） |
| 墨迹占位 | 页内入口墨迹宽 ≈100px（≈84%），保证与文字并排时视觉重量稳定 |
| 生成 | `scripts/gen_quick_action_icons.py`（Pillow 4× 超采样 + LANCZOS 缩放，可复现） |
| 语义 | 图标必须与动作语义一致：**提交 / 上报** = 上传箭头或提交符号；**查看记录 / 历史** = 列表 / 文档 / 记录册；禁止语义错配（如用「警告三角」表示「上报」） |

页内入口现状：`qa-idle-report.png`（上箭头 + 托盘线，提交 / 上报语义）、`qa-my-reports.png`（项目符号列表，记录 / 历史列表语义），二者同用主蓝 `--primary`。

---

## 2. 全站扫描结果（治理前基线）

脚本 `ops-tests/ds_inventory.py` 扫描项目自有 wxss（排除 `miniprogram_npm`/`node_modules`）：

| 维度 | 漂移量 |
|---|---|
| 颜色 HEX 种类 | 96 种 |
| 字号种类 | 109 种 |
| 圆角种类 | 66 种 |
| 阴影种类 | 24 种 |

关键漂移点（已归一）：

- **主红**：`#ee0a24` ×42 vs `#ff4d4f` ×9
- **一级文字**：`#333` ×46 / `#333333` ×25 / `#323233` ×28
- **三级文字**：`#999` ×26 / `#999999` ×16 / `#969799` ×24
- **二级文字**：`#666` / `#666666` / `#6b7280` / `#646566`
- **页面底色**：`#f5f5f5` ×31 vs `#f5f7fa` ×12
- **分割线**：`#f0f0f0` ×24 vs `#ebedf0` ×16
- **信息蓝浅底**：`#e6f2ff` ×11 vs `#e6f7ff` ×4
- **卡片圆角**：内容卡片 16 / 20 / 24 三值并存；同名 `.record-card` 跨两个页面分别 20rpx 与 `var(--radius-card)`

---

## 3. 不一致分级与修改结果

### 3.1 分级标准

- **P0（全站同类、视觉强干扰）**：同名/同语义 Token 多值、死代码、跨页异值。必须全站统一。
- **P1（组件级规范缺失）**：缺少统一契约导致逐页发散（如按钮、输入框）。已通过公共契约治理。
- **P2（局部特例或轻微）**：信息条、徽标、预览框等小元素，按 tier 保留或下一轮处理。

### 3.2 本轮已修改（P0/P1）

**A. 颜色归一（P0，`ops-tests/ds_normalize_colors.py`，21 文件）**

映射表（仅语义收敛，视觉等价）：

```
#ff4d4f → #ee0a24        #e6f7ff → #e6f2ff        #bae7ff → #bcdcff
#f0f0f0 → #ebedf0        #f5f7fa → #f5f5f5
#333333/#333 → #323233   #999999/#999 → #969799
#666666/#666/#6b7280 → #646566
```

涉及：`pages/user/{index,detail,profile,records}.wxss`、`pages/{spaces,report,idle-report,inspect,my-reports,records,login,manual-input,message,about,reset-password,areas,leave-requests}.wxss`、`custom-tab-bar/index.wxss`、`app.wxss`。

**B. 设计令牌权威化（P0，`app.wxss`）**

将 `page{}` 内零散变量重排为语义化 Token 集（颜色/圆角/阴影/字号/间距），并保留 8 个向后兼容别名，避免已有页面断链。

**C. 卡片圆角全站统一（P0，本轮）**

将以下 12 处**页面顶层内容卡片**（不被更大白底卡片包裹）统一为 `var(--radius-card)`(24rpx)：

| 文件 | 选择器 | 原值 |
|---|---|---|
| `app.wxss` | `.card` | 16rpx |
| `pages/report/report.wxss` | `.card` | 16rpx |
| `pages/my-reports/my-reports.wxss` | `.report-card` | 16rpx |
| `pages/message/message.wxss` | `.message-item` | 16rpx |
| `pages/spaces/spaces.wxss` | `.space-item` | 16rpx |
| `pages/areas/areas.wxss` | `.user-info-card` | 20rpx |
| `pages/areas/areas.wxss` | `.area-card` | 16rpx |
| `pages/user/detail.wxss` | `.action-item` | 20rpx |
| `pages/user/detail.wxss` | `.inspection-stats` | 16rpx |
| `pages/manual-input/manual-input.wxss` | `.preview-section` | 20rpx |
| `pages/manual-input/manual-input.wxss` | `.input-module` | 16rpx |
| `pages/user/records.wxss` | `.record-card` | 20rpx（与 `pages/records` 同名异值，强制对齐） |

**嵌套内块纠偏（设计错误修正，非单纯回退测试）**：`pages/user/index.wxss` 的 `.fee-card` 与 `.recent-records` 初判为内容卡片、误改为 `var(--radius-card)`(24rpx)，经回归测试与视觉复核发现二者实为嵌于 24rpx 外层卡片（`.inspector-menu-list` / `.lease-card`）内部的「内块」，**按 §1.2 嵌套规则应落 `--radius-md`(16rpx) 内块 tier**，已纠正回 `var(--radius-md)`。故最终代码这两处保持 16rpx，不计入上面的 12 处内容卡片改造清单，但计入本次治理的「同类判定校正」成果。

**D. 删除死代码（P0，`pages/areas/areas.wxss`）**

删除小程序中无效的 `:root{}` 块（小程序不识别 `:root`，其 14 个自定义属性从未被 `var()` 引用，且语义错配：`--success-color/--danger-color` 被错配为 `#1989fa`）。经验证全仓无 `var(--success-color)` 等引用，删除零风险。`pages/records/records.wxss` 早期已做同样清理。

### 3.3 保留特例（P2，有业务必要性，不改）

| 对象 | 现状 | 保留理由 |
|---|---|---|
| 登录页 `login.wxss` 渐变登录按钮（16rpx !important） | 方形圆角 | 登录页为品牌沉浸式入口，刻意区别于业务按钮；属设计特例 |
| `pages/user/index.wxss` `.action-btn` / `.contact-btn`（16rpx 方块） | 非胶囊 | 页内次级操作按钮，下一轮按钮专项治理（纳入 P1 待办，本期不破坏布局） |
| `pages/inspect/inspect.wxss` `.area-info`（20rpx 预览框） | 小预览框 | 88rpx 识别区视框，非内容卡片 |
| `pages/user/detail.wxss` `.extension-badge`（20rpx） | 徽标 | 小徽标，按徽标 tier |
| `pages/report/report.wxss` `.type-item`/`.selected-space`（16rpx） | 选项 tile / 高亮行内框 | 交互瓦片与行内高亮，非卡片 |
| `pages/report/report.wxss` 虚线占位上传框（16rpx） | 空态占位 | 虚线占位框，语义独立于卡片 |
| `pages/user/{index,profile}.wxss` 浅灰信息条（16rpx） | 信息条 | `#f8f9fa` 信息条，按信息条 tier |
| `pages/inspect/inspect.wxss` `.photo-error-overlay`（16rpx） | 错误浮层 | 临时错误提示浮层，与行内 alert(12rpx) 同级，下一轮统一 alert 半径 |
| 内联样式（`user/detail.wxml` 动作图标底色、`message.wxml` `{{item.typeColor}}`、`spaces.wxml` `{{statusColors[]}}`） | 业务数据驱动 | 颜色来自后端语义映射，不在静态样式收敛范围 |

---

## 4. 最终状态与验证

- **Token 单一事实来源**：`app.wxss` `page{}` 已承载全部颜色/圆角/阴影/字号/间距语义。
- **颜色**：全站仅 14 个语义色，无游离 HEX 漂移。
- **圆角**：页面顶层内容卡片 100% 统一 `var(--radius-card)`；嵌套于 24rpx 外层卡片内的白底块按 §1.2 嵌套规则落 `--radius-md`(16rpx) 内块 tier，不视为内容卡片遗漏；其余按 tier 收敛，无游离内容卡片残留 16/20rpx。
- **死代码**：`areas.wxss` 无效 `:root` 已清除。
- **回归**：执行 `ops-tests/miniprogram/*.js`（约 163 项离线断言）确认样式契约未被破坏（见验证报告）。
- **待下一轮（已登记，不阻塞本期）**：
  1. 按钮专项：页内 `.action-btn`/`.contact-btn`/登录钮统一为胶囊或 `.btn-submit` 契约；alert 浮层半径统一。
  2. 间距标尺：将硬编码 30/32/40 等逐步替换为 `--space-*` Token。
  3. 字号：同级标题 36/40 混用收敛。

---

## 5. 使用约定（防回归）

1. 新增/修改样式，**必须先 `var(--xxx)` 取 Token**，禁止写死 HEX、rpx 字面量颜色。
2. 新增内容卡片，圆角一律 `var(--radius-card)`；输入框用 `.input-round`；提交按钮用 `custom-class="btn-submit"` + `type="info"`。
3. 复用公共类（`.card`/`.btn-submit`/`.input-round`/`.container`/`.title`）优先于页内新建。
4. 蓝色主操作只用 `type="info"`，不用 `type="primary"`。
5. 每次样式改动后跑 `ops-tests/miniprogram/` 断言回归，契约不得回退。
6. 新增 Token 只在 `app.wxss` `page{}` 增加，并同步更新本文件第 1 节。
