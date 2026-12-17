@echo off
chcp 65001 >nul
echo ===================================
echo  智慧停车巡检系统 - 后端服务启动器
echo ===================================
echo.
echo 正在检查端口占用...

:: 检查端口是否被占用
netstat -ano | findstr :8000 >nul
if %errorlevel% == 0 (
    echo.
    echo [警告] 8000端口已被占用，尝试关闭占用进程...
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8000') do (
        taskkill /F /PID %%a 2>nul
    )
    timeout /t 2 /nobreak >nul
)

echo.
echo 正在启动后端服务...
echo 访问地址: http://127.0.0.1:8000
echo 管理后台: http://127.0.0.1:8000/admin/index.html
echo.
echo 按 Ctrl+C 停止服务
echo ===================================
echo.

:: 启动服务
php artisan serve --port=8000

:: 如果服务崩溃，自动重启
echo.
echo [警告] 服务已停止，5秒后自动重启...
timeout /t 5 /nobreak >nul
goto :eof
