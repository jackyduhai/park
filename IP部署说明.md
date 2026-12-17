# 智慧停车巡检系统 - IP部署说明

> ⚠️ **安全提示**：本说明不再包含任何明文密码或默认口令。所有凭据请从密钥管理服务获取；管理员账号 `admin` 的初始口令须由部署者在服务器上随机生成，禁止沿用 `admin123` 等弱口令。

## 服务器信息
- **IP地址**: 218.25.54.60
- **端口**: 888
- **访问地址**: http://218.25.54.60:888

> 强烈建议尽快完成域名解析 + SSL 证书配置（Let's Encrypt），启用 HTTPS；当前 HTTP 明文传输存在中间人攻击风险。

## 宝塔面板部署步骤

### 1. 上传代码
1. 登录宝塔面板
2. 进入网站目录 `/www/wwwroot/218.25.54.60_888`
3. 删除原有文件（保留空目录）
4. 上传 `backend_deploy.zip` 并解压

### 2. 安装PHP依赖
在宝塔终端执行：
```bash
cd /www/wwwroot/218.25.54.60_888
composer install --no-dev --optimize-autoloader
```

### 3. 生成应用密钥
```bash
php artisan key:generate
```

### 4. 创建数据库
宝塔面板 → 数据库 → 添加数据库：
- 数据库名：park_db
- 用户名：park_user
- 密码：<从密钥库获取，并已完成首次轮换>

### 5. 运行数据库迁移
```bash
php artisan migrate
```

### 6. 创建存储链接
```bash
php artisan storage:link
```

### 7. 设置目录权限
```bash
chmod -R 755 storage bootstrap/cache
chown -R www:www storage bootstrap/cache
```

### 8. 配置伪静态
宝塔面板 → 网站 → 设置 → 伪静态 → 选择 **laravel5**

### 9. 清理缓存
```bash
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

## 测试访问

浏览器访问以下地址测试：

| 功能 | 访问地址 |
|------|----------|
| 首页 | http://218.25.54.60:6789 |
| API测试 | http://218.25.54.60:6789/api/areas |
| 管理后台 | http://218.25.54.60:6789/admin |

> 端口说明（2026-09-09 修正）：nginx 无 888 端口 server 块，"888" 仅为宝塔站点目录名。
> IP 访问端口为 **6789**，域名访问为 80/443（www.gongfupanda.cn，小程序 BASE_URL 即此）。
> 注意：服务器 8081 端口是另一套系统 GEOFlow（/www/wwwroot/GEO/），与本项目无关。

## 管理后台登录

⚠️ **生产部署前请务必修改默认口令！** 默认管理员账号：
- 用户名：admin
- 密码：<由部署者在服务器上首次 `php artisan tinker` 创建时随机生成，禁止使用 admin123>

**首次登录后请立即修改密码！**

## 常见问题

### 1. 500错误
检查日志：`storage/logs/laravel.log`

### 2. 数据库连接失败
确认宝塔中数据库已创建，且用户有权限

### 3. 权限问题
执行：`chmod -R 755 storage bootstrap/cache`

### 4. 图片上传失败
检查 `storage/app/public` 目录权限

## ⚠️ 重要提醒

IP访问模式下：
1. 微信小程序无法直接调用（需要域名+HTTPS）
2. 百度OCR可以正常使用
3. 管理后台可以正常使用
4. 建议尽快配置域名和SSL证书

## 后续升级域名

配置好域名后，修改 `.env` 文件：
```env
APP_URL=https://你的域名
SANCTUM_STATEFUL_DOMAINS=你的域名
SESSION_DOMAIN=你的域名
```

然后申请SSL证书，强制HTTPS。
