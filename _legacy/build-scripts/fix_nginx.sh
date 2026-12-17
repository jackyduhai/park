#!/bin/bash
# 修复Nginx配置

echo "=== 修复Nginx配置 ==="

# 1. 检查当前root配置
echo "当前root配置:"
grep "root " /www/server/panel/vhost/nginx/218.25.54.60_888.conf | head -1

# 2. 修改root指向public
sed -i 's|root /www/wwwroot/218.25.54.60_888;|root /www/wwwroot/218.25.54.60_888/public;|g' /www/server/panel/vhost/nginx/218.25.54.60_888.conf

# 3. 验证修改
echo "修改后root配置:"
grep "root " /www/server/panel/vhost/nginx/218.25.54.60_888.conf | head -1

# 4. 检查index配置
echo ""
echo "检查index配置:"
grep "index" /www/server/panel/vhost/nginx/218.25.54.60_888.conf | head -1

# 5. 重启Nginx
echo ""
echo "重启Nginx..."
/etc/init.d/nginx reload

echo ""
echo "=== 修复完成 ==="
echo "请刷新浏览器访问 http://218.25.54.60:888/admin"
