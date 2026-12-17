@echo off
chcp 65001 >nul
echo 正在打包后端代码...

set SOURCE=d:\Trea\PARK\backend
set OUTPUT=d:\Trea\PARK\backend_deploy.zip

:: 删除旧文件
if exist "%OUTPUT%" del "%OUTPUT%"

:: 使用PowerShell压缩（排除列表按相对路径匹配，确保 .env / .env.production 等敏感文件不会被打包）
echo 正在压缩文件，请稍候...
powershell -NoProfile -Command "$source='%SOURCE%'; $output='%OUTPUT%'; $excludePatterns=@('\.git($|\\)','vendor($|\\)','^\.env($|\.)','node_modules($|\\)','storage\\framework\\cache','storage\\framework\\sessions','storage\\framework\\views','storage\\logs'); Get-ChildItem $source -Recurse -File | ForEach-Object { $rel=$_.FullName.Substring($source.Length+1); $skip=$false; foreach($p in $excludePatterns){ if($rel -match $p){ $skip=$true; break } }; if(-not $skip){ $_ } } | Compress-Archive -DestinationPath $output -Force; Write-Host '打包完成！'"

echo.
if exist "%OUTPUT%" (
    echo ✅ 打包成功: %OUTPUT%
    for %%I in ("%OUTPUT%") do echo 📊 文件大小: %%~zI 字节
) else (
    echo ❌ 打包失败
)

pause
