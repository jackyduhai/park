#!/bin/bash
# 后端修复文件上传脚本
# 使用方法：上传此脚本到云端后执行
# bash upload_fixes.sh /tmp/PARK_第三轮修复_20260910.zip

set -e

ZIP_FILE="${1:?用法: bash upload_fixes.sh <zip路径>}"

if [ ! -f "$ZIP_FILE" ]; then
    echo "错误: 文件不存在: $ZIP_FILE"
    exit 1
fi

TARGET_DIR="/www/wwwroot/218.25.54.60_888"
BACKEND_DIR="$TARGET_DIR"

echo "目标目录: $BACKEND_DIR"
echo "解压中..."
unzip -o "$ZIP_FILE" -d "$BACKEND_DIR"

echo "验证 md5..."
echo "config/excel.php: $(md5sum $BACKEND_DIR/config/excel.php 2>/dev/null | cut -d' ' -f1)"
echo "User/MessageController.php: $(md5sum $BACKEND_DIR/app/Http/Controllers/Api/User/MessageController.php 2>/dev/null | cut -d' ' -f1)"
echo "Admin/OperationLogController.php: $(md5sum $BACKEND_DIR/app/Http/Controllers/Api/Admin/OperationLogController.php 2>/dev/null | cut -d' ' -f1)"
echo "migration: $(md5sum $BACKEND_DIR/database/migrations/2026_09_05_000001_add_end_date_to_space_leases.php 2>/dev/null | cut -d' ' -f1)"
echo "DemoDataSeeder: $(md5sum $BACKEND_DIR/database/seeders/DemoDataSeeder.php 2>/dev/null | cut -d' ' -f1)"

echo "清理缓存..."
cd $BACKEND_DIR
php artisan config:clear
php artisan cache:clear
php artisan route:clear

echo "完成！"
