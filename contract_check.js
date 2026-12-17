#!/usr/bin/env node
/**
 * 前后端契约核对脚本
 *
 * 用法:
 *   php artisan route:list --json > /tmp/routes.json
 *   node contract_check.js /tmp/routes.json ./public/admin/js ./miniprogram/utils
 *
 * 参数:
 *   1. routes.json   —— php artisan route:list --json 的输出（必填）
 *   2. ...dirs       —— 前端 JS 目录，默认 ./public/admin/js ./miniprogram/utils
 *
 * 输出:
 *   - 后端路由数 / 前端调用点数 / 命中数 / 断链数
 *   - 断链明细（前端调了但后端不存在的接口）← 重点关注
 *   - 已连通清单
 *
 * 盲区提醒:
 *   本脚本通过正则抓 URL 字面量，抓不到「变量拼接」的端点，例如
 *     fetch(`${apiBaseUrl}${template.apiEndpoint}`)
 *   这类必须人工核对配置对象里的 endpoint 值。
 */

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
if (args.length < 1) {
    console.error('用法: node contract_check.js <routes.json> [前端目录...]');
    process.exit(1);
}

const routesFile = args[0];
const FE_DIRS = args.length > 1
    ? args.slice(1)
    : ['./public/admin/js', './miniprogram/utils'];

// ---------- 1. 解析后端路由 ----------
let rawRoutes;
try {
    rawRoutes = JSON.parse(fs.readFileSync(routesFile, 'utf8'));
} catch (e) {
    console.error(`无法读取路由文件 ${routesFile}: ${e.message}`);
    process.exit(1);
}

const METHODS_SKIP = new Set(['HEAD', 'OPTIONS']);

/** 把路径里的动态段统一成 {p}，并保证有前导斜杠
 *  注意：route:list --json 的 uri 不带前导斜杠（如 "api/admin/areas"），
 *        若不做补斜杠处理，两侧键永远对不上，会误报 100% 断链。
 */
function norm(p) {
    let s = String(p)
        .replace(/\$\{[^}]*\}/g, '{p}')   // ${var}
        .replace(/\{[^}]*\}/g, '{p}')     // {id} / {area}
        .replace(/:\w+/g, '{p}')          // :id
        .replace(/\/+$/, '');             // 去尾部斜杠
    if (!s.startsWith('/')) s = '/' + s;
    return s;
}

const backendNorm = new Set();
for (const r of rawRoutes) {
    const uri = r.uri || r.path || '';
    const methods = String(r.method || r.methods || 'GET').split('|');
    for (const m of methods) {
        const mm = m.trim().toUpperCase();
        if (!mm || METHODS_SKIP.has(mm)) continue;
        // 去掉 api 前缀，与前端调用对齐（前端 baseURL 通常是 /api）
        const cleaned = String(uri).replace(/^\/?api\//, '');
        backendNorm.add(`${mm} ${norm(cleaned)}`);
    }
}

// ---------- 2. 收集前端文件 ----------
function collectJs(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    const stack = [dir];
    while (stack.length) {
        const cur = stack.pop();
        for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
            const full = path.join(cur, entry.name);
            if (entry.isDirectory()) {
                if (['node_modules', '.git', 'miniprogram_npm'].includes(entry.name)) continue;
                stack.push(full);
            } else if (entry.name.endsWith('.js')) {
                out.push(full);
            }
        }
    }
    return out;
}

let files = [];
for (const d of FE_DIRS) files = files.concat(collectJs(d));

// ---------- 3. 扫描前端调用 ----------
const CALL_RE = /\b(?:api|this|request|http|client|wx)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*[`'"]([^`'"]+)[`'"]/g;
const FETCH_RE = /fetch\s*\(\s*[`'"]([^`'"]+)[`'"]/g;
// 小程序常见封装：get('/api/x') / post('/api/x')
const BARE_RE = /(?:^|[^.\w$])(get|post|put|patch|delete)\s*\(\s*[`'"](\/[^`'"]+)[`'"]/g;

const findings = [];
const seen = new Set();

function check(rel, lineNo, method, rawUrl) {
    let url = String(rawUrl);
    url = url.replace(/^https?:\/\/[^/]+/, '');   // 去域名
    url = url.replace(/^\/api\//, '/');
    url = url.replace(/^\/api$/, '/');
    url = url.split('?')[0];                       // 去查询串
    if (!url.startsWith('/') || url === '/') return;

    const key = `${method} ${norm(url)}`;
    const dedup = `${rel}|${key}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);

    findings.push({
        rel, line: lineNo, method, url, key,
        ok: backendNorm.has(key),
    });
}

for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
    const lines = src.split('\n');

    lines.forEach((line, i) => {
        let m;
        CALL_RE.lastIndex = 0;
        while ((m = CALL_RE.exec(line))) check(rel, i + 1, m[1].toUpperCase(), m[2]);

        FETCH_RE.lastIndex = 0;
        while ((m = FETCH_RE.exec(line))) check(rel, i + 1, 'GET', m[1]);

        if (!/\b(api|this|request|http|client|wx)\s*\./.test(line)) {
            BARE_RE.lastIndex = 0;
            while ((m = BARE_RE.exec(line))) check(rel, i + 1, m[1].toUpperCase(), m[2]);
        }
    });
}

// ---------- 4. 输出 ----------
const good = findings.filter(f => f.ok);
const bad = findings.filter(f => !f.ok);

const line = '='.repeat(72);
console.log(line);
console.log('前后端契约核对结果');
console.log(line);
console.log(`后端路由总数      : ${backendNorm.size}`);
console.log(`前端调用点总数    : ${findings.length}`);
console.log(`  命中后端路由    : ${good.length}`);
console.log(`  后端无此路由    : ${bad.length}   <-- 需要逐条定性`);
console.log(line);

if (bad.length) {
    console.log('\n【断链明细】前端调用了后端不存在的接口\n');
    for (const f of bad) {
        console.log(`  ✗ ${f.rel}:${f.line}`);
        console.log(`    ${f.method} ${f.url}`);
        console.log(`    归一化键: ${f.key}`);
        console.log('');
    }
    console.log('定性建议：先确认该调用是否真的被页面引用。');
    console.log('若无人引用 → 死代码，加注释标记即可，不阻塞交付。');
    console.log('若有人引用 → 真断链，必须修（补后端路由 或 改前端端点）。\n');
}

if (good.length && process.env.VERBOSE) {
    console.log('\n【已连通清单】\n');
    for (const f of good) {
        console.log(`  ✓ ${f.method.padEnd(6)} ${f.url.padEnd(42)} ← ${f.rel}:${f.line}`);
    }
}

// 提示人工核对项
console.log('\n【人工核对提醒】以下形态脚本抓不到，请手动检查：');
console.log('  - 变量拼接的 URL，如 fetch(`${base}${config.endpoint}`)');
console.log('  - 配置对象里的 endpoint / url / path 字段');
console.log('  - 通过统一客户端封装后由调用方传入路径的写法');

process.exit(bad.length ? 1 : 0);
