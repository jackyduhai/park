# 后端服务故障排查指南

## 已知问题：服务崩溃（错误代码 -1073741571）

### 问题表现
- 后端服务启动后不久自动退出
- 错误代码：`-1073741571`（Windows 堆栈溢出）
- 小程序和管理后台都无法连接

### 根本原因

#### 问题1：Sanctum 认证循环引用（已修复）
**配置冲突**：
- `config/auth.php` 中定义了 `'inspector' => ['driver' => 'sanctum', ...]`
- `config/sanctum.php` 中配置了 `'guard' => ['web', 'inspector']`

**循环逻辑**：
```
Sanctum 尝试认证 → 检查 'inspector' guard → 
inspector guard 使用 sanctum driver → 再次触发 Sanctum 认证 → 
无限循环 → 堆栈溢出
```

**解决方案**：
保持 `config/sanctum.php` 中的 guard 配置为 `['web']`，不要添加其他使用 `sanctum` driver 的 guard。

#### 问题2：大量调试日志（已修复）
在 Windows 环境下，大量 `<?php \Log::info() ?>` 调用可能导致 PHP 进程崩溃。

**解决方案**：
- 生产环境禁用或限制日志
- 使用日志级别控制（debug/info/warning/error）

### 预防措施

1. **不要修改 sanctum.php 的 guard 配置**
   ```php
   // 正确的配置
   'guard' => ['web']
   
   // 危险的配置（会导致循环引用）
   'guard' => ['web', 'inspector', 'admin', 'customer']
   ```

2. **添加新 guard 时的注意事项**
   - 如果 guard 使用 `sanctum` driver，不要将其加入 `sanctum.guard` 列表
   - 使用 `session` driver 的 guard 可以安全加入

3. **日志使用规范**
   ```php
   // 开发环境可以使用的日志
   \Log::debug('调试信息');  // 只在开发环境显示
   \Log::info('一般信息');    // 重要操作记录
   
   // 避免在循环中使用
   foreach ($items as $item) {
       // 不要这样做！
       \Log::info("处理项目: {$item->id}");
   }
   ```

### 启动脚本

#### 简单启动（命令行）
```bash
cd d:\Trea\PARK\backend
php artisan serve --port=8000
```

#### 自动重启脚本（PowerShell）
```powershell
# 以管理员身份运行 PowerShell
.\server-monitor.ps1
```

#### 批处理脚本
```bash
# 双击运行
start-server.bat
```

### 健康检查

服务启动后，可以通过以下 URL 检查服务状态：
- API 健康检查：`http://127.0.0.1:8000/api/areas`
- 管理后台：`http://127.0.0.1:8000/admin/index.html`

### 紧急恢复步骤

如果服务反复崩溃：

1. **检查配置文件**
   ```bash
   # 检查 sanctum.php
   cat config/sanctum.php | grep "'guard'"
   
   # 应该输出：'guard' => ['web'],
   ```

2. **清除缓存**
   ```bash
   php artisan config:clear
   php artisan cache:clear
   php artisan route:clear
   ```

3. **检查日志**
   ```bash
   tail -f storage/logs/laravel.log
   ```

4. **重启服务**
   ```bash
   # 关闭占用 8000 端口的进程
   # Windows: 
   netstat -ano | findstr :8000
   taskkill /F /PID <进程ID>
   
   # 重新启动
   php artisan serve --port=8000
   ```

### 联系支持

如果以上步骤无法解决问题，请记录：
1. 最后修改的文件
2. 完整的错误日志
3. 触发问题的操作步骤
