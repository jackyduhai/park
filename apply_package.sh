#!/bin/bash
# PARK 服务端部署脚本（通用）
#
# 与本地 deploy_tool.py 配套使用：
#   本地  python deploy_tool.py pack --files ...   -> 生成 <包>.zip 与 <包>.zip.md5 清单
#   服务端 bash apply_package.sh                    -> 自动定位、备份、解压、清缓存、逐文件核对
#
# 用法:
#   bash apply_package.sh                  # 自动定位最新的 PARK_*.zip
#   bash apply_package.sh <zip路径>         # 显式指定包
#   bash apply_package.sh <zip> --no-backup # 跳过前端备份（不推荐）
#
# 设计要点（每一条都对应一次真实事故）:
#   1. 不假设包存放位置。历史部署文档曾写死 /tmp，而包实际在应用根目录，
#      导致 unzip 报 cannot find or open，后续命令全部空转。
#   2. 解压前先备份 public/admin。第七轮一次性拉齐多轮前端修复时
#      没有服务器端备份，回滚只能依赖本地副本。
#   3. 解压后才清缓存。顺序颠倒则配置改动不生效。
#   4. 逐文件 MD5 核对。曾出现「解压看起来成功但文件没换」的情况。
#   5. 检查 storage 属主。用 root 跑 artisan 会让 www 写不进日志与缓存，
#      Laravel 会静默吞掉异常。
set -u

APP="/www/wwwroot/218.25.54.60_888"
SEARCH_DIRS="/tmp $APP /www/wwwroot /root $HOME"

RULE="------------------------------------------------------------"
ok=0
fail=0
warn=0

say()  { printf '%s\n' "$*"; }
rule() { say "$RULE"; }

# ---------------- 参数解析 ----------------
ZIP_ARG=""
DO_BACKUP=1
for a in "$@"; do
  case "$a" in
    --no-backup) DO_BACKUP=0 ;;
    -*)          say "[WARN] 未知参数: $a" ;;
    *)           ZIP_ARG="$a" ;;
  esac
done

rule
say " PARK 服务端部署"
rule

if [ ! -d "$APP" ]; then
  say "[FAIL] 应用目录不存在: $APP"
  exit 1
fi
cd "$APP" || exit 1

# ---------------- 1. 定位部署包 ----------------
if [ -n "$ZIP_ARG" ]; then
  ZIP="$ZIP_ARG"
else
  ZIP=""
  ZIP_T=0
  for d in $SEARCH_DIRS; do
    [ -d "$d" ] || continue
    for f in "$d"/PARK_*.zip; do
      [ -f "$f" ] || continue
      t=$(stat -c %Y "$f" 2>/dev/null || echo 0)
      if [ "$t" -gt "$ZIP_T" ]; then ZIP_T="$t"; ZIP="$f"; fi
    done
  done
fi

if [ -z "$ZIP" ] || [ ! -f "$ZIP" ]; then
  rule
  say "[FAIL] 未找到部署包。"
  say "       搜索位置: $SEARCH_DIRS"
  say ""
  say "       现有候选:"
  found_any=0
  for d in $SEARCH_DIRS; do
    [ -d "$d" ] || continue
    for f in "$d"/PARK_*.zip; do
      [ -f "$f" ] || continue
      found_any=1
      printf '         %s\n           大小=%s  修改时间=%s\n' \
        "$f" "$(stat -c%s "$f")" "$(date -d "@$(stat -c %Y "$f")" '+%Y-%m-%d %H:%M')"
    done
  done
  [ "$found_any" -eq 0 ] && say "         （无）"
  say ""
  say "       请把包上传到 $APP/ 后重跑，或显式指定:"
  say "         bash apply_package.sh /path/to/your.zip"
  rule
  exit 1
fi

say "[ OK ] 部署包: $ZIP"
say "       大小: $(stat -c%s "$ZIP") 字节"
say "       时间: $(date -d "@$(stat -c %Y "$ZIP")" '+%Y-%m-%d %H:%M')（服务器时区）"

# 提取包内文件名：第 1 列为纯数字的行才是条目行，
# 这样可避开 Archive 表头与 --------- 分隔行（早期版本曾因此误报）。
zip_entries() {
  unzip -l "$1" 2>/dev/null | awk 'NF>=4 && $1 ~ /^[0-9]+$/ {print $4}'
}

# 包内结构安全检查
BAD_ENTRIES=$(zip_entries "$ZIP" | grep -E '^/|(^|/)\.\.(/|$)' || true)
if [ -n "$BAD_ENTRIES" ]; then
  rule
  say "[FAIL] 包内存在绝对路径或上跳路径条目，拒绝解压:"
  say "$BAD_ENTRIES" | sed 's/^/         /'
  rule
  exit 1
fi

say ""
say "       包内条目:"
zip_entries "$ZIP" | sed 's/^/         /' | head -40

MANIFEST="${ZIP}.md5"

# ---------------- 2. 备份前端 ----------------
if [ "$DO_BACKUP" -eq 1 ] && zip_entries "$ZIP" | grep -q '^public/admin/'; then
  say ""
  BACKUP="$APP/public/admin.bak-$(date '+%Y%m%d-%H%M%S')"
  if [ -d "$APP/public/admin" ]; then
    cp -r "$APP/public/admin" "$BACKUP" && say "[ OK ] 已备份前端 -> $BACKUP"
  else
    say "[WARN] 前端目录不存在，跳过备份"
    warn=$((warn+1))
  fi
elif [ "$DO_BACKUP" -eq 0 ]; then
  say ""
  say "[WARN] 按参数要求跳过备份"
  warn=$((warn+1))
fi

# ---------------- 3. 解压 ----------------
say ""
say "[步骤] 解压"
if ! unzip -o "$ZIP" -d "$APP" > /tmp/_park_unzip.log 2>&1; then
  rule
  say "[FAIL] 解压失败，请检查包完整性。输出如下:"
  cat /tmp/_park_unzip.log
  rule
  exit 1
fi
say "[ OK ] 解压完成（unzip 已通过 CRC 校验）"

# ---------------- 4. 清缓存（必须在解压之后）----------------
say ""
say "[步骤] 清理缓存"
for c in config:clear cache:clear route:clear; do
  if php artisan "$c" > /tmp/_park_artisan.log 2>&1; then
    say "[ OK ] php artisan $c"
  else
    say "[FAIL] php artisan $c"
    cat /tmp/_park_artisan.log
    fail=$((fail+1))
  fi
done

# ---------------- 5. 逐文件核对 ----------------
say ""
if [ -f "$MANIFEST" ]; then
  rule
  say " 逐文件 MD5 核对（清单: $(basename "$MANIFEST")）"
  rule
  # 清单可能来自 Windows（CRLF 行尾）。若不剥掉 \r，md5sum 会把 \r 当成
  # 文件名的一部分，报 "'app/...php'$'\r': No such file or directory"，
  # 9 个文件全部核对失败，看起来像部署出错，其实文件是好的。
  # 2026-09-10 第八轮真实踩过（deploy_tool.py 用 write_text 写清单所致）。
  MF_SIZE=$(wc -c < "$MANIFEST")
  MF_NO_CR=$(tr -d '\r' < "$MANIFEST" | wc -c)
  if [ "$MF_NO_CR" -lt "$MF_SIZE" ]; then
    say "[WARN] 清单为 CRLF 行尾，已按 LF 处理。建议用 deploy_tool.py 重新生成清单。"
    warn=$((warn+1))
  fi
  while IFS= read -r line; do
    line=${line%$'\r'}
    [ -z "$line" ] && continue
    want=$(printf '%s' "$line" | awk '{print $1}')
    path=$(printf '%s' "$line" | awk '{print $2}')
    [ -z "$path" ] && continue
    got=$(md5sum "$APP/$path" 2>/dev/null | cut -d' ' -f1)
    if [ "$got" = "$want" ]; then
      printf '[ OK ] %s\n' "$path"
      ok=$((ok+1))
    else
      printf '[FAIL] %s\n         期望=%s\n         实际=%s\n' "$path" "$want" "${got:-文件缺失}"
      fail=$((fail+1))
    fi
  done < "$MANIFEST"
else
  rule
  say " [WARN] 未找到清单 $MANIFEST，跳过逐文件核对。"
  say "        建议本地打包时保留 <包名>.md5 并一并上传。"
  rule
  warn=$((warn+1))
fi

# ---------------- 6. 属主检查 ----------------
say ""
STORAGE_OWNER=$(stat -c %U "$APP/storage" 2>/dev/null || echo "unknown")
if [ "$STORAGE_OWNER" != "www" ] && [ "$STORAGE_OWNER" != "unknown" ]; then
  say "[WARN] storage 属主为 $STORAGE_OWNER（期望 www）。"
  say "       www 用户可能写不进日志与缓存，Laravel 会静默吞掉异常。"
  say "       修复: chown -R www:www $APP/storage $APP/bootstrap/cache"
  warn=$((warn+1))
else
  say "[ OK ] storage 属主: $STORAGE_OWNER"
fi

# ---------------- 结果 ----------------
say ""
rule
say " 结果: ok=$ok  fail=$fail  warn=$warn"
if [ "$fail" -eq 0 ]; then
  say " DEPLOY OK"
  say ""
  say " 后续动作:"
  say "   1. 管理后台 Ctrl+F5 强刷"
  case "$ZIP" in
    "$APP"/*) say "   2. 清理留在站点目录的包: rm -f '$ZIP' '$MANIFEST'" ;;
  esac
else
  say " DEPLOY INCOMPLETE，请查看上方 [FAIL] 明细。"
  say " 如需回滚前端: cp -r $APP/public/admin.bak-*/. $APP/public/admin/"
fi
rule

rm -f /tmp/_park_unzip.log /tmp/_park_artisan.log 2>/dev/null
[ "$fail" -eq 0 ] || exit 1
