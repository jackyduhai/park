#!/bin/bash
# setup_static_cache.sh 本地回归测试
# 在沙箱目录模拟宝塔站点配置，验证脚本各分支行为。不接触真实服务器，不依赖真实 nginx。
#
# 用法:
#   bash ops-tests/static_cache/run_tests.sh        # 全部场景
#   bash ops-tests/static_cache/run_tests.sh 3      # 只跑场景 3（可写 "3 5"）
#
# 本机环境四个坑（写测试时踩过，勿改回去）：
#   1. rm 被沙箱拦截会卡死            -> 全程不删文件，只覆盖
#   2. <(...) 进程替换配 grep -q 会卡死 -> 一律用命令替换捕获结果再比对
#   3. 连续跑几十条命令后随机卡死      -> 支持单场景执行，异常时逐个跑
#   4. awk -v 会处理转义，把 \. 变成 . -> 现成文本走文件或 ENVIRON 传递
set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SB="$(cd "$(dirname "$0")" && pwd)"
VHOST="$SB/vhost"
CONF="$VHOST/218.25.54.60_888.conf"
SCRIPT="$ROOT/setup_static_cache.sh"

export PARK_APP=/www/wwwroot/218.25.54.60_888
export PARK_VHOST_DIR="$VHOST"

# 用系统自带命令模拟 nginx，避免执行新建脚本（沙箱会拦截，表现为卡死）
NG_OK="echo successful"   # -t 输出含 successful 且退出码 0
NG_FAIL="false"           # 无输出且退出码非 0，触发回滚分支

PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "  [PASS] $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  [FAIL] $1"; }
check(){ if [ "$2" = "$3" ]; then ok "$1 ($2)"; else bad "$1 期望=$3 实际=$2"; fi; }

cr_count()        { awk '/\r/{c++} END{print c+0}' "$1"; }
blk_count()       { grep -c "PARK_STATIC_CACHE_V1" "$1"; }
directive_count() { grep -cE '^[[:space:]]*expires' "$1"; }
loc_count()       { grep -cE '^[[:space:]]*location' "$1"; }
bak_count()       { ls "$VHOST"/*.bak-* 2>/dev/null | wc -l | tr -d ' '; }
md5()             { md5sum "$1" | awk '{print $1}'; }

# 一次性输出块位置与周边空行判定，避免多次管道
block_geometry() {
  awk '
    { line[NR] = $0 }
    /# ===== PARK_STATIC_CACHE_V1 =====/ && s == 0 { s = NR }
    /# ===== end PARK_STATIC_CACHE_V1 =====/       { e = NR }
    END {
      printf "块前空行=%d 块后空行=%d 块后为location=%d\n",
        (line[s-1] == ""), (line[e+1] == ""), (line[e+2] ~ /location/)
    }
  ' "$1"
}

FIXTURE_BODY='server {
    listen 443 ssl;
    server_name www.gongfupanda.cn gongfupanda.cn;
    root /www/wwwroot/218.25.54.60_888/public;

    location / {
        proxy_pass http://127.0.0.1:6789;
    }
}
'

# 服务器当前状态：已注入的旧版块（含 expires，会产生双 Cache-Control）
OLD_BLOCK='# ===== PARK_STATIC_CACHE_V1 =====
# PARK 静态资源缓存策略，由 setup_static_cache.sh 注入于 2026-09-10 06:58

location ~* ^/admin/.+\.(?:css|js|svg|png|jpe?g|gif|ico|woff2?|ttf|eot|map)$ {
    root /www/wwwroot/218.25.54.60_888/public;
    expires 1y;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    access_log off;
    try_files $uri =404;
}

location = /admin/index.html {
    root /www/wwwroot/218.25.54.60_888/public;
    add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    add_header Pragma "no-cache" always;
    expires -1;
    try_files $uri =404;
}
# ===== end PARK_STATIC_CACHE_V1 =====
'

reset() { # $1=fresh|withold
  mkdir -p "$VHOST"
  printf '%s' "$FIXTURE_BODY" > "$CONF"
  if [ "$1" = "withold" ]; then
    printf '%s' "$OLD_BLOCK" > /tmp/_oldblock.txt
    awk '
      !ins && /^[[:space:]]*location/ {
        while ((getline l < "/tmp/_oldblock.txt") > 0) print l
        close("/tmp/_oldblock.txt")
        print ""; ins = 1
      }
      { print }
    ' "$CONF" > /tmp/_f && mv /tmp/_f "$CONF"
  fi
}

head1() { echo; echo "============================================================"; echo " 场景 $1"; echo "============================================================"; }

s1() {
  head1 "1：预览模式不得改动文件"
  reset withold
  BEFORE=$(md5 "$CONF")
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" > /tmp/_t1.log 2>&1
  check "退出码" "$?" "0"
  check "文件未被修改" "$(md5 "$CONF")" "$BEFORE"
  grep -q "检测到已注入的旧版本配置" /tmp/_t1.log && ok "识别出旧版本块" || bad "未识别旧版本块"
  grep -q "expires 1y" /tmp/_t1.log && ok "预览中展示了旧配置" || bad "预览未展示旧配置"
}

s2() {
  head1 "2：已有旧块时原地替换（核心修复）"
  reset withold
  BAK0=$(bak_count)
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t2.log 2>&1
  check "退出码" "$?" "0"
  check "标记仍是 2 行(起+止)" "$(blk_count "$CONF")" "2"
  check "expires 指令残留(应为0)" "$(directive_count "$CONF")" "0"
  check "新增 1 个备份文件" "$(( $(bak_count) - BAK0 ))" "1"
  check "location 总数(原1+新2)" "$(loc_count "$CONF")" "3"
  check "CR 字符数(应为0)" "$(cr_count "$CONF")" "0"
  check "块前后空行与后继语句" "$(block_geometry "$CONF")" "块前空行=1 块后空行=1 块后为location=1"
  grep -q "public, max-age=31536000, immutable" "$CONF" && ok "静态资源缓存头存在" || bad "静态资源缓存头缺失"
  grep -q "no-cache, no-store, must-revalidate" "$CONF" && ok "入口 HTML 缓存头存在" || bad "入口 HTML 缓存头缺失"
  grep -q 'Pragma "no-cache"' "$CONF" && ok "Pragma 头保留" || bad "Pragma 头缺失"
  grep -q "location / {" "$CONF" && ok "原有 location 未被破坏" || bad "原有 location 丢失"
  BODY=$(sed -n "/# ===== PARK_STATIC_CACHE_V1 =====/,/# ===== end PARK_STATIC_CACHE_V1 =====/p" "$CONF")
  check "块内 expires 指令数(应为0)" "$(printf '%s\n' "$BODY" | grep -cE '^[[:space:]]*expires')" "0"
  check "块内 add_header 数(应为4)" "$(printf '%s\n' "$BODY" | grep -cE '^[[:space:]]*add_header')" "4"
  check "正则中的 \\. 未被吞掉" "$(printf '%s\n' "$BODY" | grep -c 'admin/.+\\.(?:css|js|svg')" "1"
}

s3() {
  head1 "3：重复执行应幂等（不再改动）"
  BEFORE=$(md5 "$CONF")
  BAK0=$(bak_count)
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t3.log 2>&1
  check "退出码" "$?" "0"
  check "文件未被改动" "$(md5 "$CONF")" "$BEFORE"
  check "未产生新备份" "$(( $(bak_count) - BAK0 ))" "0"
  grep -q "无需操作" /tmp/_t3.log && ok "提示内容一致无需操作" || bad "未提示无需操作"
}

s4() {
  head1 "4：全新配置文件（无旧块）应插入到首个 location 之前"
  reset fresh
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t4.log 2>&1
  check "退出码" "$?" "0"
  check "标记 2 行" "$(blk_count "$CONF")" "2"
  check "location 总数(原1+新2)" "$(loc_count "$CONF")" "3"
  check "CR 字符数" "$(cr_count "$CONF")" "0"
  FIRST_LOC=$(awk '/^[[:space:]]*location/{print NR; exit}' "$CONF")
  MARK_LINE=$(awk '/# ===== PARK_STATIC_CACHE_V1 =====/{print NR; exit}' "$CONF")
  [ "$MARK_LINE" -lt "$FIRST_LOC" ] && ok "配置块在首个 location 之前 ($MARK_LINE < $FIRST_LOC)" || bad "插入位置错误 (块 $MARK_LINE / location $FIRST_LOC)"
  check "块前后空行与后继语句" "$(block_geometry "$CONF")" "块前空行=1 块后空行=1 块后为location=1"
}

s5() {
  head1 "5：nginx -t 失败应自动回滚"
  reset withold
  BEFORE=$(md5 "$CONF")
  PARK_NGINX_BIN="$NG_FAIL" bash "$SCRIPT" --apply > /tmp/_t5.log 2>&1
  RC=$?
  [ "$RC" -ne 0 ] && ok "退出码非 0 ($RC)" || bad "退出码应为非 0"
  check "配置已还原为原始内容" "$(md5 "$CONF")" "$BEFORE"
  grep -q "已还原" /tmp/_t5.log && ok "打印了回滚提示" || bad "未打印回滚提示"
  grep -q "expires 1y" "$CONF" && ok "旧配置原样保留" || bad "旧配置被破坏"
}

s6() {
  head1 "6：注入到宝塔伪静态文件"
  reset fresh
  printf 'location / {\n    proxy_pass http://127.0.0.1:6789;\n}\n' > "$VHOST/rewrite_park.conf"
  printf 'server {\n    listen 80;\n    server_name www.gongfupanda.cn;\n    include %s/rewrite_park.conf;\n}\n' "$VHOST" > "$CONF"
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t6.log 2>&1
  RC=$?
  [ "$RC" -eq 0 ] && ok "退出码 0" || bad "退出码应为 0，实际 $RC"
  check "写入伪静态文件" "$(blk_count "$VHOST/rewrite_park.conf")" "2"
  check "主配置未被改动" "$(blk_count "$CONF")" "0"
}

sel="${1:-all}"
if [ "$sel" = "all" ]; then
  for i in 1 2 3 4 5 6; do "s$i"; done
else
  for i in $sel; do "s$i"; done
fi
echo
echo "============================================================"
printf " 结果: %d PASS / %d FAIL\n" "$PASS" "$FAIL"
echo "============================================================"
[ "$FAIL" -eq 0 ] || exit 1
