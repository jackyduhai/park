#!/bin/bash
# PARK round-7 deploy helper
#   auto-locate zip -> verify -> backup frontend -> unzip -> clear cache -> md5 verify
# Usage on server:  bash apply_round7.sh
#
# 说明：不假设 zip 存放位置。脚本会在常见目录里扫描 PARK_*.zip，
#       并用 MD5 精确挑出本轮正确的包，避免误用历史轮次的包。
set -u

APP="/www/wwwroot/218.25.54.60_888"
ZIP_MD5="ebea8124a4c324cf13986baaf81be115"
ZIP_SIZE="87306"
BACKUP="$APP/public/admin.bak-20260910"

ok=0
fail=0

rule() { echo "------------------------------------------------------------"; }

rule
echo " PARK ROUND-7 DEPLOY (locate + backup + verify + apply)"
rule

if [ ! -d "$APP" ]; then
  echo "[FAIL] app dir not found: $APP"
  exit 1
fi
cd "$APP" || exit 1

# ---------- 1. locate the zip (no assumption about where it was uploaded) ----------
SEARCH_DIRS="/tmp $APP /www/wwwroot /root $HOME /www/wwwroot/GEO"
FOUND=""
ALL=""
for d in $SEARCH_DIRS; do
  [ -d "$d" ] || continue
  for f in "$d"/PARK_*.zip; do
    [ -f "$f" ] || continue
    ALL="$ALL$f
"
    m=$(md5sum "$f" 2>/dev/null | cut -d' ' -f1)
    if [ "$m" = "$ZIP_MD5" ]; then
      FOUND="$f"
    fi
  done
done

if [ -z "$FOUND" ]; then
  rule
  echo "[FAIL] round-7 zip not found (or md5 mismatch)."
  echo "       expected md5 : $ZIP_MD5"
  echo "       expected size: $ZIP_SIZE bytes"
  rule
  if [ -n "$ALL" ]; then
    echo "Candidate PARK_*.zip files found:"
    echo "$ALL" | while IFS= read -r f; do
      [ -z "$f" ] && continue
      printf "  %s\n    size=%s md5=%s\n" \
        "$f" "$(stat -c%s "$f")" "$(md5sum "$f" | cut -d' ' -f1)"
    done
    echo
    echo "None of the above matches. Upload PARK_第七轮E2E验收修复_20260910.zip"
    echo "to $APP/ and re-run this script."
  else
    echo "No PARK_*.zip found in: $SEARCH_DIRS"
    echo "Upload PARK_第七轮E2E验收修复_20260910.zip to $APP/ and re-run."
  fi
  rule
  exit 1
fi

ZIP="$FOUND"
echo "[ OK ] zip found : $ZIP"
echo "       size     : $(stat -c%s "$ZIP") (expect $ZIP_SIZE)"
echo "       md5      : $ZIP_MD5 (verified)"

# ---------- 2. backup current frontend ----------
if [ -e "$BACKUP" ]; then
  echo "[WARN] backup already exists, skip: $BACKUP"
else
  cp -r "$APP/public/admin" "$BACKUP" && echo "[ OK ] backup -> $BACKUP"
fi

# ---------- 3. unzip ----------
unzip -o "$ZIP" -d "$APP" | tail -3
echo "[ OK ] unzip done"

# ---------- 4. clear caches ----------
php artisan config:clear
php artisan cache:clear
php artisan route:clear

# ---------- 5. md5 verify ----------
rule
echo " MD5 VERIFY"
rule
while read -r want path; do
  [ -z "$path" ] && continue
  got=$(md5sum "$APP/$path" 2>/dev/null | cut -d' ' -f1)
  if [ "$got" = "$want" ]; then
    printf "[ OK ] %s\n" "$path"
    ok=$((ok+1))
  else
    printf "[FAIL] %s\n         want=%s\n         got =%s\n" "$path" "$want" "${got:-MISSING}"
    fail=$((fail+1))
  fi
done <<'EOF'
d985353f491d3c258787ba1032b79595 config/excel.php
1a902aafe63da68fa3cfdc0e11c7103d app/Imports/CustomerImport.php
3c5902bce9c11739587263ccd10e2a9c app/Imports/SpaceImport.php
c1979c4381603f3c90e8f5e39e34823e app/Exports/CustomerExport.php
e650df84a2d2a0481bd94d8053c0c8c2 app/Exports/SpaceExport.php
66c9d4d91e08e529a06f02c2ade4e4a7 app/Http/Controllers/Api/Admin/CustomerController.php
2673ff350f5ff04cea9ff5db04177198 app/Http/Controllers/Api/Admin/SpaceController.php
83474c6589c25cb949cecdebc735bd5e routes/api.php
52be4413b7b63bc66b3f7ac8c847c499 public/admin/index.html
84dffab8c1a91864e4215f165df7f088 public/admin/js/app.js
d2373333b092825d7da7ca0708c74e79 public/admin/js/import.js
c9d310a8a7d2608c2d81f3002c72ac61 public/admin/js/export.js
EOF

rule
echo " RESULT: ok=$ok  fail=$fail"
if [ "$fail" -eq 0 ]; then
  echo " DEPLOY OK  ->  Next: Ctrl+F5 (hard refresh) in the admin panel."
  # 若包是传在应用根目录里的，部署完建议删除，避免安装包留在站点目录内
  case "$ZIP" in
    "$APP"/*) echo " NOTE: package sits inside the app dir. Remove it with:"
              echo "       rm -f $ZIP" ;;
  esac
else
  echo " DEPLOY INCOMPLETE  ->  review the [FAIL] lines above."
fi
rule

# If the site runs as www and you ran artisan as root, uncomment to fix runtime cache ownership:
# chown -R www:www "$APP/bootstrap/cache" "$APP/storage"
