/**
 * 回归测试：小程序源码不得使用会让「增强编译」注入 @babel/runtime helper 的语法
 *
 * 背景（2026-09-17 实踩两次）
 * ------------------------------------------------------------------
 * project.config.json 里 `setting.enhance: true`（增强编译）开启后，开发者工具用 Babel
 * 处理源码，遇到下列构造会注入 `require("@babel/runtime/helpers/xxx")`：
 *
 *   数组展开 [...a]        → toConsumableArray → 依赖 arrayWithoutHoles
 *   数组解构 const [x]=exp → slicedToArray     → 依赖 arrayWithHoles
 *   对象展开 {...a}        → objectSpread2     → 依赖 defineProperty
 *   对象剩余 {...rest}     → objectWithoutProperties
 *   调用展开 f(...args)    → toConsumableArray
 *   形参剩余 (...args)     → 参数收集
 *   计算属性键 { [k]: v }  → toPropertyKey     → 依赖 toPrimitive
 *   for...of               → createForOfIteratorHelper
 *
 * 小程序只从 `miniprogram_npm/` 解析 npm 包，且该路径受 `packNpmManually` /
 * `ignoreDevUnusedFiles` 影响不可控；解析失败时页面 JS 直接加载失败，表现为
 * **整页空白** + `Component is not found in path "wx://not-found"`。
 *
 * 因此本项目一律改用等价原生写法，彻底不依赖构建产物：
 *   [...a, ...b]         → a.concat(b)
 *   [...a, obj]          → a.concat(obj)
 *   const [x, y] = exp   → 取下标
 *   { ...a, k: v }       → Object.assign({}, a, { k: v })
 *   const { a, ...r }=x  → Object.assign({}, x) + delete
 *   f(...args)           → f.apply(null, args)
 *   { [k]: v }           → const p = {}; p[k] = v; 再 this.setData(p)
 *   for (const x of xs)  → 传统 for 循环
 *
 * ⚠ 本文件必须**跨行扫描**。第一版按行写正则（`[{,]\s*\.\.\.`），
 *   而项目里普遍存在「`...item,` 单独占一行」的对象展开排版，
 *   结果 19 处真实站点被静默漏判 —— 守卫形同虚设。
 *   所以这里改成：逐字符扫描 + 括号栈 + 字符串/注释状态机，`...` 单独成行也能命中。
 *
 * 运行：node ops-tests/miniprogram/test_no_helper_syntax.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../miniprogram');
const SKIP_DIRS = new Set(['node_modules', 'miniprogram_npm']);

function collect(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collect(path.join(dir, entry.name), out);
    } else if (/\.(js|wxs)$/.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

/**
 * 逐字符扫描，找出所有 `...`（展开/剩余），并判定它落在哪种括号里；
 * 同时产出一份「把注释与字符串内容替换成空格、保留换行」的掩码文本，
 * 供行级正则使用（否则注释里写的示例、字符串里的 '加载中...' 都会造成误报）。
 *
 * 状态机：code / line-comment / block-comment / single-quote / double-quote / template
 * 模板字面量里的 `${ }` 会切回 code 状态，因此 `${f(...args)}` 这类写法也能覆盖。
 *
 * @returns {{spreads: Array, computedKeys: Array, masked: string}}
 */
function analyze(src) {
  const spreads = [];
  const computedCandidates = [];   // {idx, line}：待用最终掩码做前瞻判定
  const stack = [];
  const buf = src.split('');   // 掩码缓冲：非代码字符替换为空格
  const mask = (idx) => { if (buf[idx] !== '\n') buf[idx] = ' '; };

  let state = 'code';
  let line = 1;
  let i = 0;
  const n = src.length;

  const advance = (ch) => { if (ch === '\n') line += 1; };

  while (i < n) {
    const c = src[i];
    const c2 = i + 1 < n ? src[i + 1] : '';

    if (state === 'code') {
      if (c === '/' && c2 === '/') { state = 'line'; mask(i); mask(i + 1); i += 2; continue; }
      if (c === '/' && c2 === '*') { state = 'block'; mask(i); mask(i + 1); i += 2; continue; }
      if (c === "'") { state = 'single'; mask(i); i += 1; continue; }
      if (c === '"') { state = 'double'; mask(i); i += 1; continue; }
      if (c === '`') { state = 'template'; mask(i); i += 1; continue; }
      if (c === '(' || c === '[' || c === '{') {
        // 计算属性键候选：对象字面量内、处于「属性名位置」的 [
        if (c === '[' && stack.length && stack[stack.length - 1] === '{') {
          let j = i - 1;
          while (j >= 0 && /[ \t\r\n]/.test(src[j])) j -= 1;
          const prev = j >= 0 ? src[j] : '';
          if (prev === '{' || prev === ',') computedCandidates.push({ idx: i, line });
        }
        stack.push(c);
        i += 1; continue;
      }
      if (c === ')' || c === ']' || c === '}') {
        if (stack.length) {
          const top = stack.pop();
          // 模板字面量的 `${ ... }` 结束后必须切回 template 状态。
          // 漏掉这一步会导致后面的模板文本被当作代码、结束反引号又错开一个新模板，
          // 状态机从此错位，注释与字符串全部误判（第一版就踩了这个坑）。
          if (c === '}' && top === '$') state = 'template';
        }
        i += 1; continue;
      }
      if (c === '.' && src.slice(i, i + 3) === '...') {
        let j = i + 3;
        while (j < n && /[ \t\r\n]/.test(src[j])) j += 1;
        let k = j;
        while (k < n && /[\w$]/.test(src[k])) k += 1;
        spreads.push({
          line,
          inner: stack.length ? stack[stack.length - 1] : '?',
          ident: src.slice(j, k),
        });
        i += 3;
        continue;
      }
      advance(c); i += 1; continue;
    }

    if (state === 'line') {
      mask(i);
      if (c === '\n') { state = 'code'; }
      advance(c); i += 1; continue;
    }

    if (state === 'block') {
      mask(i);
      if (c === '*' && c2 === '/') { state = 'code'; mask(i + 1); i += 2; continue; }
      advance(c); i += 1; continue;
    }

    if (state === 'single' || state === 'double') {
      const quote = state === 'single' ? "'" : '"';
      mask(i);
      if (c === '\\') { mask(i + 1); advance(c); advance(c2); i += 2; continue; }
      if (c === quote) { state = 'code'; i += 1; continue; }
      advance(c); i += 1; continue;
    }

    if (state === 'template') {
      mask(i);
      if (c === '\\') { mask(i + 1); advance(c); advance(c2); i += 2; continue; }
      if (c === '`') { state = 'code'; i += 1; continue; }
      if (c === '$' && c2 === '{') {
        mask(i + 1);
        stack.push('$');
        state = 'code';
        i += 2;
        continue;
      }
      advance(c); i += 1; continue;
    }
  }

  // 扫描结束后，用「最终掩码」做前瞻：找到与 [ 配对的 ]，再看它后面是否紧跟 :（键）或 (（方法名）。
  // 此时字符串与模板字面量内容已被掩成空格，所以键里含方括号、反引号都不会干扰配对。
  const masked = buf.join('');
  const computedKeys = [];
  for (const cand of computedCandidates) {
    let depth = 1;
    let k = cand.idx + 1;
    while (k < n && depth) {
      const ch = masked[k];
      if (ch === '[') depth += 1;
      else if (ch === ']') depth -= 1;
      k += 1;
    }
    let m = k;
    while (m < n && /[ \t\r\n]/.test(masked[m])) m += 1;
    const nxt = m < n ? masked[m] : '';
    if (nxt === ':' || nxt === '(') {
      computedKeys.push({
        line: cand.line,
        snippet: src.slice(cand.idx, Math.min(cand.idx + 60, n)).replace(/\s+/g, ' ').trim(),
      });
    }
  }

  return { spreads, computedKeys, masked };
}

const SPREAD_RULES = {
  '[': { kind: '数组展开/剩余', helper: 'toConsumableArray → arrayWithoutHoles', fix: '改用 a.concat(b)' },
  '{': { kind: '对象展开/剩余', helper: 'objectSpread2 → defineProperty', fix: '改用 Object.assign({}, a, {...})' },
  '(': { kind: '调用展开/形参剩余', helper: 'toConsumableArray', fix: '改用 f.apply(null, args)' },
  '?': { kind: '未归类展开', helper: '未知', fix: '人工确认' },
};

/** 行级正则（这些构造不会跨行） */
const LINE_RULES = [
  { name: '数组解构·声明式', rx: /\b(?:const|let|var)\s*\[/, helper: 'slicedToArray → arrayWithHoles', fix: '改用下标取值' },
  { name: '数组解构·赋值式', rx: /^\s*\[[^\]]*\]\s*=(?!=)/, helper: 'slicedToArray → arrayWithHoles', fix: '改用下标取值' },
  // 形参解构必须写成「参数表里出现 [..] 且紧随 ) =>」或「function f([..])」，
  // 不能写成宽松的 `(\s*\[` —— 那会把 `f([1,2])` 这种数组实参、
  // 以及正则字符类 `([京津沪渝])` 全部误判（第一版就踩了，7 处假阳性）。
  { name: '数组解构·形参', rx: /\(\s*\[[^\]]*\]\s*\)\s*=>/, helper: 'slicedToArray → arrayWithHoles', fix: '改为单个形参再取下标' },
  { name: '数组解构·形参', rx: /function\s*[A-Za-z_$]*\s*\(\s*\[[^\]]*\]\s*\)/, helper: 'slicedToArray → arrayWithHoles', fix: '改为单个形参再取下标' },
  { name: 'class 语法', rx: /^\s*(?:export\s+)?class\s+[A-Za-z_$]/, helper: 'classCallCheck / createClass / inherits', fix: '改用普通函数/对象' },
  { name: '生成器 function*', rx: /function\s*\*/, helper: 'regeneratorRuntime', fix: '改用普通函数' },
  { name: 'for...of', rx: /\bfor\s*\(\s*(?:const|let|var)?\s*[A-Za-z_$][\w$]*\s+of\s+/, helper: 'createForOfIteratorHelper', fix: '改用传统 for 循环' },
];

const files = collect(ROOT);
const findings = [];

for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const rel = path.relative(path.resolve(ROOT, '..'), file).replace(/\\/g, '/');
  const lines = src.split('\n');

  const { spreads, computedKeys, masked } = analyze(src);
  const codeLines = masked.split('\n');   // 已屏蔽注释与字符串，保留行号

  for (const site of spreads) {
    const rule = SPREAD_RULES[site.inner] || SPREAD_RULES['?'];
    findings.push({
      file: rel, line: site.line, kind: rule.kind, helper: rule.helper, fix: rule.fix,
      text: (lines[site.line - 1] || '').trim().slice(0, 90),
    });
  }

  for (const ck of computedKeys) {
    findings.push({
      file: rel, line: ck.line,
      kind: '对象字面量计算属性键',
      helper: 'toPropertyKey → toPrimitive',
      fix: '改为先给普通对象下标赋值，再整体 setData',
      text: (lines[ck.line - 1] || '').trim().slice(0, 90),
    });
  }

  codeLines.forEach((line, idx) => {
    for (const r of LINE_RULES) {
      if (r.rx.test(line)) {
        findings.push({
          file: rel, line: idx + 1, kind: r.name, helper: r.helper, fix: r.fix,
          text: (lines[idx] || '').trim().slice(0, 90),
        });
      }
    }
  });
}

findings.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));

let pass = 0;
let fail = 0;
function check(desc, ok) {
  if (ok) { pass += 1; console.log('  PASS  ' + desc); }
  else { fail += 1; console.log('  FAIL  ' + desc); }
}

console.log('=== 小程序：禁用会注入 @babel/runtime helper 的语法（跨行扫描）===');
console.log('扫描文件数（排除 node_modules / miniprogram_npm）：' + files.length);
console.log('');

check('自有源码中不存在触发 helper 注入的构造', findings.length === 0);

if (findings.length) {
  console.log('');
  console.log('  命中明细：');
  for (const f of findings) {
    console.log('    ' + f.file + ':' + f.line + '  [' + f.kind + ']');
    console.log('      注入: ' + f.helper);
    console.log('      改法: ' + f.fix);
    console.log('      原文: ' + f.text);
  }
  console.log('');
  console.log('  为什么必须改：小程序只从 miniprogram_npm 解析 npm 包，解析失败时页面 JS');
  console.log('  直接加载失败，表现为整页空白 + Component is not found in path "wx://not-found"。');
}

console.log('');
console.log('合计: ' + pass + ' 通过, ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
