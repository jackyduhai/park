# 归档：后端根目录调试脚本（18 个）

**归档日期**：2026-09-10
**原因**：这些脚本原先散落在 `backend/` 根目录，而该目录映射到服务端**应用根目录** `/*`。虽然不在站点文档根（`public/`）内、不会被 Web 直接访问，但存在两个问题：

1. **误执行风险**：`fix_all.php`、`fix_js.php`、`fix_app_js.php` 一类脚本会用正则**直接覆写前端文件**（`app.js` 等）。一旦被误执行，会把线上前端覆盖成旧代码，且覆盖后不易察觉。
2. **职责混淆**：调试脚本与业务代码混放，新人容易误以为它们是系统的一部分。

## 归档清单

| 类别 | 文件 |
|---|---|
| 数据/格式检查 | `check_data.php`、`check_format.php`、`check_inspector.php`、`verify_and_fix_format.php` |
| 调试入口 | `debug_api.php`、`debug_simple.php` |
| 修复脚本（含覆写前端能力） | `fix_all.php`、`fix_app_js.php`、`fix_js.php`、`fix_encoding.php`、`fix_table.php` |
| 接口/数据/路由自测 | `test_admin_api.php`、`test_api_format.php`、`test_db.php`、`test_pdo.php`、`test_route.php`、`test_stats.php`、`test_stats_date.php` |

## 归档前核实

- 全仓库检索确认：**没有任何业务代码、路由、脚本或文档引用这些文件**（仅历史文档提到过名称）。
- 移出后 `backend/` 根目录已无残留 `.php` 文件。

## 同类脚本的正当替代

这些脚本当年的用途，现在都有更规范的对应方式：

| 原用途 | 建议替代 |
|---|---|
| 查数据 / 验接口 | `php artisan tinker` |
| 接口契约核对 | `node contract_check.js routes_snapshot.txt backend/public/admin/js miniprogram/utils` |
| 功能回归 | `php artisan test`（现有 71 测试 / 278 断言） |
| 清缓存 | `php artisan config:clear && php artisan cache:clear && php artisan route:clear` |

## 如需取回

```bash
cp _legacy/debug-scripts/<文件名>.php backend/
```

**注意**：取回并执行前，务必先确认脚本内容，尤其是 `fix_*.php` 系列会写文件。不要在服务器上直接执行。
