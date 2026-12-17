@echo off
chcp 65001 >nul
echo ==========================================
echo  智慧停车巡检系统 - 后端代码打包工具
echo ==========================================
echo.

set SOURCE_DIR=d:\Trea\PARK\backend
set OUTPUT_FILE=d:\Trea\PARK\backend_deploy.zip

echo 源目录: %SOURCE_DIR%
echo 输出文件: %OUTPUT_FILE%
echo.

:: 删除旧文件
if exist "%OUTPUT_FILE%" (
    echo 删除旧的打包文件...
    del /f /q "%OUTPUT_FILE%"
)

echo.
echo 正在打包文件...
echo 包含: app, config, database, public, routes, resources, storage, artisan, composer.json, composer.lock, .env.example, 部署说明
echo 排除: .git, vendor, node_modules, 缓存文件, .env, .env.production（含密钥，严禁打包）
echo.

:: 使用PowerShell打包
powershell -NoProfile -ExecutionPolicy Bypass -Command "
    $source = '%SOURCE_DIR%';
    $output = '%OUTPUT_FILE%';
    
    # 要包含的目录和文件
    $items = @(
        'app',
        'bootstrap',
        'config', 
        'database',
        'public',
        'resources',
        'routes',
        'storage',
        'artisan',
        'composer.json',
        'composer.lock',
        '.env.example',
        'README.md',
        '部署说明.txt',
        'IP部署说明.md',
        'nginx.conf'
    );
    
    # 清理storage中的缓存
    $storageDirs = @(
        'storage/framework/cache/data',
        'storage/framework/sessions', 
        'storage/framework/testing',
        'storage/framework/views',
        'storage/logs'
    );
    
    foreach ($dir in $storageDirs) {
        $fullPath = Join-Path $source $dir;
        if (Test-Path $fullPath) {
            Get-ChildItem $fullPath -File -Recurse | Remove-Item -Force;
        }
    }
    
    # 创建压缩文件
    Compress-Archive -Path (Join-Path $source 'app') -DestinationPath $output -Force;
    
    foreach ($item in $items) {
        $itemPath = Join-Path $source $item;
        if (Test-Path $itemPath) {
            Compress-Archive -Path $itemPath -DestinationPath $output -Update;
        }
    }
    
    Write-Host '打包完成!';
"

echo.
if exist "%OUTPUT_FILE%" (
    for %%I in ("%OUTPUT_FILE%") do (
        echo ✅ 打包成功!
        echo 📦 文件: %OUTPUT_FILE%
        echo 📊 大小: %%~zI 字节
    )
    echo.
    echo ==========================================
    echo  下一步操作:
    echo ==========================================
    echo 1. 上传 %OUTPUT_FILE% 到服务器
    echo 2. 参考 IP部署说明.md 进行部署
    echo.
    echo 服务器信息:
    echo   IP: 218.25.54.60:888
    echo   访问: http://218.25.54.60:888/admin
    echo ==========================================
) else (
    echo ❌ 打包失败
)

pause
