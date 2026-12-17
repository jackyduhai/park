# PERMISSION_MATRIX — 权限矩阵

> 基于 `routes/api.php` 中间件分组 + `Admin.isSuperAdmin()`(role===0) + `CustomerController.resetPassword` 注释。

## 1. 身份与守卫
| 身份 | Guard / 中间件 | 令牌来源 | 说明 |
|---|---|---|---|
| 超级管理员 | `admin` (role=0) | `admin/login` | 全量后台权限 |
| 普通管理员 | `admin` (role=1) | `admin/login` | 受限后台（无账号管控） |
| 巡检员 | `inspector` | `inspector/login` | 现场作业 + 现场闲置申报 |
| 车主 | `customer` | `customer/login` / `wechatPhoneLogin` | 查看/申报自身数据 |

## 2. 关键权限规则（已核实）
- **重置密码**：`CustomerController::resetPassword` 仅超级管理员可调用（代码注释 + 逻辑「普通管理员无账号管控权」）。✅ 已收敛。
- **管理员账号管理**：`AdminController` 中 `role`/`status` 的 `requiredIf(isSuperAdmin())` → 普通管理员改他人账号时不能改角色/状态；超级管理员可。
- **后台写操作**全部在 `admin` 中间件组内，后端不依赖前端传权限（符合「后端不信前端」原则）。✅

## 3. 仍需核查的权限点
- **`/admins/change-password`**：当前登录管理员改自己密码（旧密码校验），是否允许普通管理员改自己？需确认（当前逻辑：校验 old_password 后 bcrypt 新密码，未限制角色，应仅限本人）。
- **巡检员端 `/inspector/leave-requests/store`**：现场提交闲置申报，是否校验该巡检员对该车位的管辖？属越权写入风险点，待审。
- **车主端 `/user/spaces/{spaceId}/lease`**：是否严格按 `customer_id` 过滤（防 A 车主查 B 车位租约）？待契约核查。
- **`OperationLog`**：谁可写、谁可读，是否记录敏感操作（重置密码）？`resetPassword` 已写 operation_log（见 CustomerController:291），✅ 但明文密码不应入日志。

## 4. 安全结论（初步）
- 无 CORS 跨域开放问题记录（fruitcake/php-cors 已装）。
- 文件上传：导入口用 `extensions:xlsx,xls,csv` + PHP 类文件扩展名拦截（`shouldBlockPhpUpload`），安全性基本可控。
- SQL 注入：未发现原始 `DB::raw` 拼接（待 Services 逐文件确认）。
- 明文密码出现在 API 响应（见 BUG_LEDGER BUG-006），属 P2 设计权衡。
