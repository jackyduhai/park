#!/bin/bash
# setup_static_cache.sh 鏈湴鍥炲綊娴嬭瘯
# 鍦ㄦ矙绠辩洰褰曟ā鎷熷疂濉旂珯鐐归厤缃紝楠岃瘉鑴氭湰鍚勫垎鏀涓恒€備笉鎺ヨЕ鐪熷疄鏈嶅姟鍣紝涓嶄緷璧栫湡瀹?nginx銆?#
# 鐢ㄦ硶:
#   bash ops-tests/static_cache/run_tests.sh        # 鍏ㄩ儴鍦烘櫙
#   bash ops-tests/static_cache/run_tests.sh 3      # 鍙窇鍦烘櫙 3锛堝彲鍐?"3 5"锛?#
# 鏈満鐜鍥涗釜鍧戯紙鍐欐祴璇曟椂韪╄繃锛屽嬁鏀瑰洖鍘伙級锛?#   1. rm 琚矙绠辨嫤鎴細鍗℃            -> 鍏ㄧ▼涓嶅垹鏂囦欢锛屽彧瑕嗙洊
#   2. <(...) 杩涚▼鏇挎崲閰?grep -q 浼氬崱姝?-> 涓€寰嬬敤鍛戒护鏇挎崲鎹曡幏缁撴灉鍐嶆瘮瀵?#   3. 杩炵画璺戝嚑鍗佹潯鍛戒护鍚庨殢鏈哄崱姝?     -> 鏀寔鍗曞満鏅墽琛岋紝寮傚父鏃堕€愪釜璺?#   4. awk -v 浼氬鐞嗚浆涔夛紝鎶?\. 鍙樻垚 . -> 鐜版垚鏂囨湰璧版枃浠舵垨 ENVIRON 浼犻€?set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SB="$(cd "$(dirname "$0")" && pwd)"
VHOST="$SB/vhost"
CONF="$VHOST/park_site.conf"
SCRIPT="$ROOT/setup_static_cache.sh"

export PARK_APP=/www/wwwroot/park_site
export PARK_VHOST_DIR="$VHOST"

# 鐢ㄧ郴缁熻嚜甯﹀懡浠ゆā鎷?nginx锛岄伩鍏嶆墽琛屾柊寤鸿剼鏈紙娌欑浼氭嫤鎴紝琛ㄧ幇涓哄崱姝伙級
NG_OK="echo successful"   # -t 杈撳嚭鍚?successful 涓旈€€鍑虹爜 0
NG_FAIL="false"           # 鏃犺緭鍑轰笖閫€鍑虹爜闈?0锛岃Е鍙戝洖婊氬垎鏀?
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "  [PASS] $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  [FAIL] $1"; }
check(){ if [ "$2" = "$3" ]; then ok "$1 ($2)"; else bad "$1 鏈熸湜=$3 瀹為檯=$2"; fi; }

cr_count()        { awk '/\r/{c++} END{print c+0}' "$1"; }
blk_count()       { grep -c "PARK_STATIC_CACHE_V1" "$1"; }
directive_count() { grep -cE '^[[:space:]]*expires' "$1"; }
loc_count()       { grep -cE '^[[:space:]]*location' "$1"; }
bak_count()       { ls "$VHOST"/*.bak-* 2>/dev/null | wc -l | tr -d ' '; }
md5()             { md5sum "$1" | awk '{print $1}'; }

# 涓€娆℃€ц緭鍑哄潡浣嶇疆涓庡懆杈圭┖琛屽垽瀹氾紝閬垮厤澶氭绠￠亾
block_geometry() {
  awk '
    { line[NR] = $0 }
    /# ===== PARK_STATIC_CACHE_V1 =====/ && s == 0 { s = NR }
    /# ===== end PARK_STATIC_CACHE_V1 =====/       { e = NR }
    END {
      printf "鍧楀墠绌鸿=%d 鍧楀悗绌鸿=%d 鍧楀悗涓簂ocation=%d\n",
        (line[s-1] == ""), (line[e+1] == ""), (line[e+2] ~ /location/)
    }
  ' "$1"
}

FIXTURE_BODY='server {
    listen 443 ssl;
    server_name www.example.com example.com;
    root /www/wwwroot/park_site/public;

    location / {
        proxy_pass http://127.0.0.1:6789;
    }
}
'

# 鏈嶅姟鍣ㄥ綋鍓嶇姸鎬侊細宸叉敞鍏ョ殑鏃х増鍧楋紙鍚?expires锛屼細浜х敓鍙?Cache-Control锛?OLD_BLOCK='# ===== PARK_STATIC_CACHE_V1 =====
# PARK 闈欐€佽祫婧愮紦瀛樼瓥鐣ワ紝鐢?setup_static_cache.sh 娉ㄥ叆浜?2026-09-10 06:58

location ~* ^/admin/.+\.(?:css|js|svg|png|jpe?g|gif|ico|woff2?|ttf|eot|map)$ {
    root /www/wwwroot/park_site/public;
    expires 1y;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    access_log off;
    try_files $uri =404;
}

location = /admin/index.html {
    root /www/wwwroot/park_site/public;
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

head1() { echo; echo "============================================================"; echo " 鍦烘櫙 $1"; echo "============================================================"; }

s1() {
  head1 "1锛氶瑙堟ā寮忎笉寰楁敼鍔ㄦ枃浠?
  reset withold
  BEFORE=$(md5 "$CONF")
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" > /tmp/_t1.log 2>&1
  check "閫€鍑虹爜" "$?" "0"
  check "鏂囦欢鏈淇敼" "$(md5 "$CONF")" "$BEFORE"
  grep -q "妫€娴嬪埌宸叉敞鍏ョ殑鏃х増鏈厤缃? /tmp/_t1.log && ok "璇嗗埆鍑烘棫鐗堟湰鍧? || bad "鏈瘑鍒棫鐗堟湰鍧?
  grep -q "expires 1y" /tmp/_t1.log && ok "棰勮涓睍绀轰簡鏃ч厤缃? || bad "棰勮鏈睍绀烘棫閰嶇疆"
}

s2() {
  head1 "2锛氬凡鏈夋棫鍧楁椂鍘熷湴鏇挎崲锛堟牳蹇冧慨澶嶏級"
  reset withold
  BAK0=$(bak_count)
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t2.log 2>&1
  check "閫€鍑虹爜" "$?" "0"
  check "鏍囪浠嶆槸 2 琛?璧?姝?" "$(blk_count "$CONF")" "2"
  check "expires 鎸囦护娈嬬暀(搴斾负0)" "$(directive_count "$CONF")" "0"
  check "鏂板 1 涓浠芥枃浠? "$(( $(bak_count) - BAK0 ))" "1"
  check "location 鎬绘暟(鍘?+鏂?)" "$(loc_count "$CONF")" "3"
  check "CR 瀛楃鏁?搴斾负0)" "$(cr_count "$CONF")" "0"
  check "鍧楀墠鍚庣┖琛屼笌鍚庣户璇彞" "$(block_geometry "$CONF")" "鍧楀墠绌鸿=1 鍧楀悗绌鸿=1 鍧楀悗涓簂ocation=1"
  grep -q "public, max-age=31536000, immutable" "$CONF" && ok "闈欐€佽祫婧愮紦瀛樺ご瀛樺湪" || bad "闈欐€佽祫婧愮紦瀛樺ご缂哄け"
  grep -q "no-cache, no-store, must-revalidate" "$CONF" && ok "鍏ュ彛 HTML 缂撳瓨澶村瓨鍦? || bad "鍏ュ彛 HTML 缂撳瓨澶寸己澶?
  grep -q 'Pragma "no-cache"' "$CONF" && ok "Pragma 澶翠繚鐣? || bad "Pragma 澶寸己澶?
  grep -q "location / {" "$CONF" && ok "鍘熸湁 location 鏈鐮村潖" || bad "鍘熸湁 location 涓㈠け"
  BODY=$(sed -n "/# ===== PARK_STATIC_CACHE_V1 =====/,/# ===== end PARK_STATIC_CACHE_V1 =====/p" "$CONF")
  check "鍧楀唴 expires 鎸囦护鏁?搴斾负0)" "$(printf '%s\n' "$BODY" | grep -cE '^[[:space:]]*expires')" "0"
  check "鍧楀唴 add_header 鏁?搴斾负4)" "$(printf '%s\n' "$BODY" | grep -cE '^[[:space:]]*add_header')" "4"
  check "姝ｅ垯涓殑 \\. 鏈鍚炴帀" "$(printf '%s\n' "$BODY" | grep -c 'admin/.+\\.(?:css|js|svg')" "1"
}

s3() {
  head1 "3锛氶噸澶嶆墽琛屽簲骞傜瓑锛堜笉鍐嶆敼鍔級"
  BEFORE=$(md5 "$CONF")
  BAK0=$(bak_count)
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t3.log 2>&1
  check "閫€鍑虹爜" "$?" "0"
  check "鏂囦欢鏈鏀瑰姩" "$(md5 "$CONF")" "$BEFORE"
  check "鏈骇鐢熸柊澶囦唤" "$(( $(bak_count) - BAK0 ))" "0"
  grep -q "鏃犻渶鎿嶄綔" /tmp/_t3.log && ok "鎻愮ず鍐呭涓€鑷存棤闇€鎿嶄綔" || bad "鏈彁绀烘棤闇€鎿嶄綔"
}

s4() {
  head1 "4锛氬叏鏂伴厤缃枃浠讹紙鏃犳棫鍧楋級搴旀彃鍏ュ埌棣栦釜 location 涔嬪墠"
  reset fresh
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t4.log 2>&1
  check "閫€鍑虹爜" "$?" "0"
  check "鏍囪 2 琛? "$(blk_count "$CONF")" "2"
  check "location 鎬绘暟(鍘?+鏂?)" "$(loc_count "$CONF")" "3"
  check "CR 瀛楃鏁? "$(cr_count "$CONF")" "0"
  FIRST_LOC=$(awk '/^[[:space:]]*location/{print NR; exit}' "$CONF")
  MARK_LINE=$(awk '/# ===== PARK_STATIC_CACHE_V1 =====/{print NR; exit}' "$CONF")
  [ "$MARK_LINE" -lt "$FIRST_LOC" ] && ok "閰嶇疆鍧楀湪棣栦釜 location 涔嬪墠 ($MARK_LINE < $FIRST_LOC)" || bad "鎻掑叆浣嶇疆閿欒 (鍧?$MARK_LINE / location $FIRST_LOC)"
  check "鍧楀墠鍚庣┖琛屼笌鍚庣户璇彞" "$(block_geometry "$CONF")" "鍧楀墠绌鸿=1 鍧楀悗绌鸿=1 鍧楀悗涓簂ocation=1"
}

s5() {
  head1 "5锛歯ginx -t 澶辫触搴旇嚜鍔ㄥ洖婊?
  reset withold
  BEFORE=$(md5 "$CONF")
  PARK_NGINX_BIN="$NG_FAIL" bash "$SCRIPT" --apply > /tmp/_t5.log 2>&1
  RC=$?
  [ "$RC" -ne 0 ] && ok "閫€鍑虹爜闈?0 ($RC)" || bad "閫€鍑虹爜搴斾负闈?0"
  check "閰嶇疆宸茶繕鍘熶负鍘熷鍐呭" "$(md5 "$CONF")" "$BEFORE"
  grep -q "宸茶繕鍘? /tmp/_t5.log && ok "鎵撳嵃浜嗗洖婊氭彁绀? || bad "鏈墦鍗板洖婊氭彁绀?
  grep -q "expires 1y" "$CONF" && ok "鏃ч厤缃師鏍蜂繚鐣? || bad "鏃ч厤缃鐮村潖"
}

s6() {
  head1 "6锛氭敞鍏ュ埌瀹濆浼潤鎬佹枃浠?
  reset fresh
  printf 'location / {\n    proxy_pass http://127.0.0.1:6789;\n}\n' > "$VHOST/rewrite_park.conf"
  printf 'server {\n    listen 80;\n    server_name www.example.com;\n    include %s/rewrite_park.conf;\n}\n' "$VHOST" > "$CONF"
  PARK_NGINX_BIN="$NG_OK" bash "$SCRIPT" --apply > /tmp/_t6.log 2>&1
  RC=$?
  [ "$RC" -eq 0 ] && ok "閫€鍑虹爜 0" || bad "閫€鍑虹爜搴斾负 0锛屽疄闄?$RC"
  check "鍐欏叆浼潤鎬佹枃浠? "$(blk_count "$VHOST/rewrite_park.conf")" "2"
  check "涓婚厤缃湭琚敼鍔? "$(blk_count "$CONF")" "0"
}

sel="${1:-all}"
if [ "$sel" = "all" ]; then
  for i in 1 2 3 4 5 6; do "s$i"; done
else
  for i in $sel; do "s$i"; done
fi
echo
echo "============================================================"
printf " 缁撴灉: %d PASS / %d FAIL\n" "$PASS" "$FAIL"
echo "============================================================"
[ "$FAIL" -eq 0 ] || exit 1
