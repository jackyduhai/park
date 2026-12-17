# 后端代码打包脚本
$sourceDir = "d:\Trea\PARK\backend"
$outputZip = "d:\Trea\PARK\backend_deploy.zip"

# 删除旧文件
if (Test-Path $outputZip) {
    Remove-Item $outputZip -Force
}

# 创建临时目录
$tempDir = "d:\Trea\PARK\backend_temp"
if (Test-Path $tempDir) {
    Remove-Item $tempDir -Recurse -Force
}
New-Item -ItemType Directory -Path $tempDir | Out-Null

# 复制文件
$items = @(
    "app", "bootstrap", "config", "database", "public", 
    "resources", "routes", "storage", "artisan",
    "composer.json", "composer.lock",
    ".env.example",
    "README.md", "部署说明.txt", "IP部署说明.md", "nginx.conf"
)

foreach ($item in $items) {
    $sourcePath = Join-Path $sourceDir $item
    if (Test-Path $sourcePath) {
        $destPath = Join-Path $tempDir $item
        if (Test-Path $sourcePath -PathType Container) {
            Copy-Item $sourcePath $destPath -Recurse -Force
        } else {
            Copy-Item $sourcePath $destPath -Force
        }
    }
}

# 清理缓存
$cacheDirs = @(
    "storage/framework/cache/data",
    "storage/framework/sessions",
    "storage/framework/testing", 
    "storage/framework/views",
    "storage/logs"
)

foreach ($dir in $cacheDirs) {
    $fullPath = Join-Path $tempDir $dir
    if (Test-Path $fullPath) {
        Get-ChildItem $fullPath -File -Recurse -ErrorAction SilentlyContinue | Remove-Item -Force
    }
}

# 压缩
Compress-Archive -Path "$tempDir\*" -DestinationPath $outputZip -Force

# 清理
Remove-Item $tempDir -Recurse -Force

# 显示结果
$fileSize = (Get-Item $outputZip).Length / 1MB
Write-Host "✅ 打包完成!" -ForegroundColor Green
Write-Host "📦 文件: $outputZip" -ForegroundColor Cyan
Write-Host "📊 大小: $([math]::Round($fileSize, 2)) MB" -ForegroundColor Cyan
