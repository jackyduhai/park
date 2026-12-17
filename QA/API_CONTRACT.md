# API_CONTRACT — 接口契约

> 基于 `backend/routes/api.php` 实际路由 + `Controller.php` 基类。所有接口挂在 `/api` 前缀。

## 1. 响应信封（统一）
- 成功：`success($data=null, $message='success')` → `{code:0, data, message}` 风格（需以 Controller.php:84 实际返回体为准，统一为 `code/message/data` 三字段）。
- 失败：`error($message, $code=400, $data=null)` → 同上，`code` 为非 0 / HTTP 状态码。
- 分页约定（来自 memory 契约）：响应体 `data.list` + `data.pagination`（前后端必须一致）。

## 2. HTTP 状态码使用
- `400` 参数校验失败（含 `error($msg,400)`）、原密码不正确等。
- `401/403` 由 `admin/inspector/customer` 中间件返回（未登录/越权）。
- `404` 资源不存在；⚠️ 历史坑：静态路径（如 `/customers/import`）未排在 `{id}` 前会被当 id 吞掉 → 全栈已用「静态路由优先注册」纪律规避（见 routes 注释多处）。
- `422` 文件上传校验（CSV 因 finfo 判 text/plain 曾恒 422，已在 CustomerController 放宽 extensions 修复）。
- `429` 限流命中（login/api/export/strict）。
- `500` 未捕获异常；已移除指向不存在方法的死路由（如 `/inspections/debug/mismatch-stats`）。

## 3. 限流（RateLimiter）
| 名称 | 规则 | 用途 |
|---|---|---|
| login | 每 IP 5/min | 四类登录接口 |
| api | 默认 | 通用 |
| export | — | 导出 |
| strict | — | 严格 |

## 4. 路由注册纪律（已被多处踩坑固化）
1. **静态路径必须注册在 `{id}` 通配路由之前**（`/spaces/availability`, `/leases/import`, `/customers/import`, `/inspections/export`, `/leases/statistics`, `/inspections/grouped`, `/leave-requests/notice`, `/messages/read-all`）。否则被通配吞掉 → 404/405。
2. **`POST` 与 `PUT` 兼容**：后台前端历史用 PUT，后端补 `match(['post','put'], ...)` 避免 405。
3. **跨前缀同名路由隔离**：巡检员端 `/inspector/leave-requests` 与车主端 `/leave-requests` 分属不同中间件组，避免互相覆盖。

## 5. 已知契约债
- `/user` 与 `/logout` 因 BUG-009（车主 token 调 `/user` 恒 403）被移出 `inspector` 组、改为全局自解析角色。属修正式补丁，建议在 AuthController 收敛为统一 `/me` 语义（记录于 FIX_HISTORY）。
- 图片代理 `/inspections/photos/{file}` 公开无鉴权（解决小程序 HTTPS 限制），已用 `where` 限制扩展名防穿越。
