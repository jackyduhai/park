#!/usr/bin/env bash
# 闲置兜底确认链路 —— 本地 E2E 运行器
# 用法：bash ops-tests/qa-e2e/run_idle_e2e.sh
set -u

export PATH="/usr/bin:/bin:/mingw64/bin:/c/Windows/System32:$PATH"
ROOT="/absolute/path/to/PARK"
BE="$ROOT/backend"
DB="$BE/database/testing.sqlite"
PORT=8090
LOG="$BE/storage/logs/_qa_serve.log"

cd "$ROOT" || exit 1

# 无论正常结束还是中途失败，都要收干净：
# 遗留的 php 进程会继续持有已被删除的 sqlite 句柄，导致下一轮「刚登录就 401」。
cleanup() {
  for pid in $(tasklist 2>/dev/null | grep -i "^php.exe" | awk '{print $2}'); do
    MSYS_NO_PATHCONV=1 taskkill /PID "$pid" /F >/dev/null 2>&1
  done
  rm -f "$LOG" "$DB"
}
trap cleanup EXIT

echo "== 0. 清理残留 php 进程 =="
for pid in $(tasklist 2>/dev/null | grep -i "^php.exe" | awk '{print $2}'); do
  MSYS_NO_PATHCONV=1 taskkill /PID "$pid" /F >/dev/null 2>&1 && echo "  killed php pid=$pid"
done

echo "== 1. 重建测试库 =="
rm -f "$DB"
: > "$DB"

export DB_CONNECTION=sqlite
export DB_DATABASE="$DB"
export APP_ENV=testing

cd "$BE" || exit 1
php artisan migrate --force >/dev/null 2>&1 || { echo "migrate 失败"; exit 1; }
echo "  migrate OK"

php "$ROOT/ops-tests/qa-e2e/_qa_seed.php" || { echo "seed 失败"; exit 1; }

echo "== 2. 启动单实例服务 (127.0.0.1:$PORT) =="
( DB_CONNECTION=sqlite DB_DATABASE="$DB" APP_ENV=testing php artisan serve --host=127.0.0.1 --port=$PORT > "$LOG" 2>&1 & )
for i in $(seq 1 30); do
  sleep 1
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PORT/api/auth/admin/login" 2>/dev/null)
  if [ "$code" != "000" ] && [ -n "$code" ]; then echo "  就绪（${i}s, HTTP $code）"; break; fi
done
if [ "$code" = "000" ]; then echo "  服务未就绪"; tail -5 "$LOG"; exit 1; fi

echo "== 3. 运行 E2E =="
cd "$ROOT" || exit 1
QA_BASE="http://127.0.0.1:$PORT/api" node ops-tests/qa-e2e/_qa_idle_e2e.js
RC=$?

echo "== 4. 停止服务并清理临时产物 =="
for pid in $(tasklist 2>/dev/null | grep -i "^php.exe" | awk '{print $2}'); do
  MSYS_NO_PATHCONV=1 taskkill /PID "$pid" /F >/dev/null 2>&1 && echo "  killed php pid=$pid"
done
rm -f "$LOG" "$DB"
exit $RC
