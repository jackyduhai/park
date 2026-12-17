#!/bin/bash
# PARK 静态资源缓存策略注入脚本
#
# 背景：站点通过 Nginx 反向代理到 127.0.0.1:6789，静态资源由后端 PHP 进程吐出。
#       PHP 不会为静态文件设置 Cache-Control，实测响应只有 ETag / Last-Modified。
#       后果是浏览器对 .js/.css 走「启发式缓存」，缓存时长不确定；
#       一旦漏改 ?v= 版本号，用户会长期吃到旧 JS 且毫无感知。
#
# 本脚本做的事：让 Nginx 直接接管静态资源，并施加明确的缓存策略。
#   1) 静态资源（css/js/图片/字体）：一年强缓存 + immutable
#      前提是 URL 带 ?v= 版本号，这一点由 deploy_tool.py pack 自动递增保证。
#   2) 入口 index.html：no-cache，保证版本号更新后立即生效。
#
# 缓存头写法说明（重要，别改回去）：
#   Nginx 的 expires 指令会自己生成一个 Cache-Control 响应头。
#   如果同一个 location 里既写 expires 又写 add_header Cache-Control，
#   响应中会出现两条 Cache-Control，属于冗余且易被审计工具误判。
#   因此本脚本只保留 add_header Cache-Control，不使用 expires。
#
# 用法：
#   bash setup_static_cache.sh            # 只探测与预览，不改动任何文件
#   bash setup_static_cache.sh --apply    # 备份后注入（已注入则原地替换），失败自动回滚
#
# 安全设计：注入前备份、注入后 nginx -t 校验、校验失败自动还原。
set -u

# 路径可用环境变量覆盖，仅为本地自测方便，服务器上无需设置。
APP="${PARK_APP:-/www/wwwroot/PARK_APP_ROOT}"
VHOST_DIR="${PARK_VHOST_DIR:-/www/server/panel/vhost/nginx}"
NGINX_BIN="${PARK_NGINX_BIN:-nginx}"
# 测试模式：设为 1 时跳过 nginx -t 与实际 reload，仅做文件改写。服务器上不要设置。
SKIP_NGINX="${PARK_SKIP_NGINX:-0}"

MARK="PARK_STATIC_CACHE_V1"
APPLY=0
for arg in "$@"; do
  [ "$arg" = "--apply" ] && APPLY=1
done

RULE="------------------------------------------------------------"
rule() { echo "$RULE"; }

rule
echo " PARK 静态资源缓存策略"
rule

# ---------------- 1. 定位站点配置 ----------------
if [ ! -d "$VHOST_DIR" ]; then
  echo "[FAIL] 未找到宝塔 Nginx 配置目录: $VHOST_DIR"
  exit 1
fi

CONF=""
# 站点识别关键字：默认用应用根目录名，可用环境变量覆盖（多个关键字以空格分隔）
for k in ${PARK_SITE_KEYS:-PARK_APP_ROOT park}; do
  CONF=$(grep -rl "$k" "$VHOST_DIR"/*.conf 2>/dev/null | head -1)
  [ -n "$CONF" ] && break
done

if [ -z "$CONF" ]; then
  echo "[FAIL] 未在 $VHOST_DIR 中找到本站点配置。"
  echo "       该目录下的配置文件："
  ls -1 "$VHOST_DIR"/*.conf 2>/dev/null | sed 's/^/         /'
  exit 1
fi

echo "[ OK ] 站点配置: $CONF"
echo
echo "       当前与本项相关的配置："
grep -nE "server_name|proxy_pass|^[[:space:]]*root|include.*rewrite" "$CONF" | sed 's/^/         /'
echo

# ---------------- 2. 决定注入目标 ----------------
# 宝塔的伪静态文件通过 include 引入，追加内容最安全；没有则退回主配置。
REWRITE=""
if grep -q "include" "$CONF"; then
  REWRITE=$(grep -oE "include[[:space:]]+[^;]*rewrite[^;]*\.conf" "$CONF" 2>/dev/null | head -1 | awk '{print $2}')
fi

# 若旧标记已在某个文件里，就地更新那个文件，避免标记散落两处。
TARGET=""
if grep -q "$MARK" "$CONF" 2>/dev/null; then
  TARGET="$CONF"
elif [ -n "$REWRITE" ] && [ -f "$REWRITE" ] && grep -q "$MARK" "$REWRITE" 2>/dev/null; then
  TARGET="$REWRITE"
elif [ -n "$REWRITE" ] && [ -f "$REWRITE" ]; then
  TARGET="$REWRITE"
else
  TARGET="$CONF"
fi

if [ "$TARGET" = "$CONF" ]; then
  echo "[ OK ] 注入目标: $TARGET（主配置，插入到 server 块内首个 location 之前）"
else
  echo "[ OK ] 注入目标: $TARGET（伪静态文件）"
fi

# ---------------- 3. 生成片段 ----------------
SNIPPET=$(cat <<EOF

# ===== $MARK =====
# PARK 静态资源缓存策略，由 setup_static_cache.sh 注入于 $(date '+%Y-%m-%d %H:%M')
# 依赖约定：前端资源 URL 带 ?v= 版本号（deploy_tool.py pack 会自动递增）。
# 版本号变更即 URL 变更，因此可安全使用 immutable 长缓存。
# 注意：此处只写 add_header，不再写 expires。两者同时存在会产生两条
#       Cache-Control 响应头（expires 会隐式生成一条），故刻意省略。

# 静态资源：Nginx 直出 + 一年强缓存（绕过后端，性能也更优）
location ~* ^/admin/.+\.(?:css|js|svg|png|jpe?g|gif|ico|woff2?|ttf|eot|map)\$ {
    root $APP/public;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    access_log off;
    try_files \$uri =404;
}

# 管理后台入口 HTML：绝不缓存，保证版本号更新后立即生效
location = /admin/index.html {
    root $APP/public;
    add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    add_header Pragma "no-cache" always;
    add_header Expires "Thu, 01 Jan 1970 00:00:00 GMT" always;
    try_files \$uri =404;
}
# ===== end $MARK =====
EOF
)
# 说明：$( ) 会吃掉尾部空行，所以「块后留一个空行」在写入时显式补，见下方两处 print ""

# 比较用：去掉日期注释行与空行，避免仅时间不同就判定为变化。
normalize() {
  grep -v "setup_static_cache.sh 注入于" | grep -v "^[[:space:]]*$" | sed 's/[[:space:]]*$//'
}

strip_block() {
  # 标记经 ENVIRON 传入：awk -v 只按首个 = 切分赋值，
  # 而标记本身含多个 = ，用 -v 会静默截断搜索串。
  MARK="$MARK" awk '
    BEGIN {
      s = "# ===== " ENVIRON["MARK"] " ====="
      e = "# ===== end " ENVIRON["MARK"] " ====="
    }
    {
      if (inblk) { if (index($0, e) > 0) { inblk = 0; dropblank = 1 } next }
      if (dropblank) { dropblank = 0; if ($0 ~ /^[[:space:]]*$/) next }
      if (index($0, s) > 0) {
        inblk = 1
        while (n > 0 && buf[n] ~ /^[[:space:]]*$/) n--
        next
      }
      buf[++n] = $0
    }
    END { for (i = 1; i <= n; i++) print buf[i] }
  ' "$1"
}

extract_block() {
  MARK="$MARK" awk '
    BEGIN {
      s = "# ===== " ENVIRON["MARK"] " ====="
      e = "# ===== end " ENVIRON["MARK"] " ====="
    }
    {
      if (inblk) { print; if (index($0, e) > 0) exit; next }
      if (index($0, s) > 0) { inblk = 1; print }
    }
  ' "$1"
}

ALREADY=0
if grep -q "$MARK" "$TARGET" 2>/dev/null; then
  ALREADY=1
  CUR=$(extract_block "$TARGET")

  if [ "$(printf '%s\n' "$CUR" | normalize)" = "$(printf '%s\n' "$SNIPPET" | normalize)" ]; then
    echo
    rule
    echo " 已注入且内容与当前模板一致（标记 $MARK），无需操作。"
    rule
    exit 0
  fi

  echo
  echo "[提示] 检测到已注入的旧版本配置，本次将原地替换。"
  echo
  rule
  echo " 现有配置"
  rule
  echo "$CUR"
  echo
  rule
  echo " 替换为"
  rule
  echo "$SNIPPET"
else
  echo
  rule
  echo " 将要注入的配置"
  rule
  echo "$SNIPPET"
fi

if [ "$APPLY" -eq 0 ]; then
  echo
  rule
  echo " 当前为预览模式，未改动任何文件。"
  echo " 确认无误后执行:  bash setup_static_cache.sh --apply"
  rule
  exit 0
fi

# ---------------- 4. 备份 ----------------
STAMP=$(date '+%Y%m%d-%H%M%S')
BAK="$TARGET.bak-$STAMP"
cp "$TARGET" "$BAK" || { echo "[FAIL] 备份失败，中止"; exit 1; }
echo
echo "[ OK ] 已备份 -> $BAK"

# ---------------- 5. 写入 ----------------
if [ "$ALREADY" -eq 1 ]; then
  strip_block "$TARGET" > "$TARGET.stripped" || { echo "[FAIL] 移除旧配置失败，已还原"; cp "$BAK" "$TARGET"; exit 1; }
  mv "$TARGET.stripped" "$TARGET"
  echo "[ OK ] 已移除旧版本配置"
fi

# 片段经 ENVIRON 传入，不用 awk -v，也不落临时文件。
# 原因：awk -v 会对反斜杠做转义处理，把正则里的 \. 变成 . ，
# 会静默改变 location 匹配语义（早期版本踩过这个坑）；
# 环境变量则是原样传递，不经过任何转义。
PARK_SNIPPET="$SNIPPET" awk '
  BEGIN { n = split(ENVIRON["PARK_SNIPPET"], L, "\n") }
  !done && /^[[:space:]]*location[[:space:]]/ {
    for (i = 1; i <= n; i++) {
      if (i == 1 && L[1] == "" && NR == 1) continue   # 文件首行即注入点时不留前导空行
      print L[i]
    }
    print ""
    done = 1
  }
  { print }
  END {
    if (!done) {
      for (i = 1; i <= n; i++) print L[i]
      print ""
    }
  }
' "$TARGET" > "$TARGET.new" && mv "$TARGET.new" "$TARGET"
echo "[ OK ] 已写入配置"

# ---------------- 6. 校验，失败自动回滚 ----------------
if [ "$SKIP_NGINX" = "1" ]; then
  echo
  echo "[WARN] 测试模式（PARK_SKIP_NGINX=1），跳过 nginx -t 与 reload。"
  echo
  rule
  echo " 完成（未校验）。"
  rule
  echo
  echo " 回滚命令（如需）：cp $BAK $TARGET"
  exit 0
fi

echo
echo "[步骤] nginx -t 校验"
NG_OUT=$($NGINX_BIN -t 2>&1)
if printf '%s\n' "$NG_OUT" | grep -q "successful"; then
  echo "[ OK ] 配置语法通过"
  if $NGINX_BIN -s reload 2>/dev/null || /etc/init.d/nginx reload >/dev/null 2>&1; then
    echo "[ OK ] Nginx 已重载"
  else
    echo "[WARN] 重载命令返回异常，请手工执行: nginx -s reload"
  fi
  echo
  rule
  echo " 完成。验证方式（每个应只返回一条 cache-control）："
  echo "   curl -sI 'https://YOUR_DOMAIN/admin/js/app.js?v=20260910c' | grep -i cache-control"
  echo "   期望: cache-control: public, max-age=31536000, immutable"
  echo
  echo "   curl -sI https://YOUR_DOMAIN/admin/index.html | grep -i cache-control"
  echo "   期望: cache-control: no-cache, no-store, must-revalidate"
  rule
else
  echo "[FAIL] nginx -t 未通过，正在自动回滚..."
  cp "$BAK" "$TARGET" && echo "[ OK ] 已还原: $TARGET"
  echo
  echo "       校验输出如下，请手工检查站点配置："
  printf '%s\n' "$NG_OUT" | sed 's/^/         /'
  exit 1
fi

echo
echo " 回滚命令（如需）：cp $BAK $TARGET && nginx -s reload"
