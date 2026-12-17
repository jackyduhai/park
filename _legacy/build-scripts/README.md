# 旧打包与部署脚本（已废弃）

**不要使用本目录下的任何脚本。** 它们已被项目根目录的两个工具取代：

| 旧脚本 | 取代者 | 取代原因 |
|---|---|---|
| `打包.bat` | `deploy_tool.py pack --all` | 硬编码源目录，无源校验 |
| `打包上传.bat` | `deploy_tool.py pack --all` | 同上，且会在打包前清空项目 storage 缓存 |
| `create_deploy_zip.ps1` | `deploy_tool.py pack --all` | 同上，且依赖 PowerShell |
| `create_zip.py` | `deploy_tool.py pack --all` | 同上 |
| `build_round7_zip.py` | `deploy_tool.py pack --files` | 文件清单硬编码，每轮需手改 |
| `verify_round7_zip.py` | `deploy_tool.py verify` | 逻辑内置 |
| `apply_round7.sh` | `apply_package.sh` | 包 MD5 与校验表硬编码，只适用于第七轮 |
| `upload_fixes.sh` | `apply_package.sh` | 校验表硬编码为第三轮，且假设包在 `/tmp` |
| `fix_nginx.sh` | `setup_static_cache.sh` | 只做 root 路径替换，无备份、无 `nginx -t` 校验 |

---

## 为什么废弃

这批脚本的核心问题是**分散**：九个脚本做三四件事，各自硬编码源目录、包名、校验值。由此反复引发事故：

1. **取错部署源**：所有脚本都从 `backend/` 取源，但服务器前端历史上是根目录 `admin/` 旧副本。两条路径平行存在，无人能判断哪份生效。
2. **包内路径缺层级**：第六轮的包只有扁平的 `app.js`，解压后落到应用根目录而非 `public/admin/js/`。
3. **校验表过期**：`upload_fixes.sh` 至今仍在校验第三轮的文件 MD5，跑起来必然全 `fail`，反而制造噪音。
4. **静默空转**：脚本先解压后清缓存，但解压失败时不清缓存，看起来"执行成功"。

新工具把「源校验」放在最前面，源不对就中止，从机制上消除第 1、2 条。

---

## 新工具对照

**本地** `deploy_tool.py`

```bash
python deploy_tool.py check                    # 源校验，任一 FAIL 阻止后续
python deploy_tool.py bump                     # 递增前端资源版本号
python deploy_tool.py pack --files <路径>...    # 打包，自动附 md5 清单
python deploy_tool.py pack --all               # 全量打包后端
python deploy_tool.py verify <zip>             # 校验包与磁盘逐字节一致
```

**服务端** `apply_package.sh`

```bash
bash apply_package.sh              # 自动定位包、备份、解压、清缓存、逐文件核对
bash apply_package.sh <zip路径>     # 显式指定包
```

**服务端** `setup_static_cache.sh`

```bash
bash setup_static_cache.sh          # 预览将要注入的 Nginx 配置
bash setup_static_cache.sh --apply  # 备份、注入、nginx -t 校验、失败自动回滚
```

详见项目根目录 `README.md`。
