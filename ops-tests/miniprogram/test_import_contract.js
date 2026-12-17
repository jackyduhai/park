/**
 * 导入/导出契约运行时校验
 *
 * 静态正则会漏掉嵌套导出（如 `module.exports = { Dialog: { confirm, alert } }`），
 * 所以这里真的 require 一遍各 utils 模块，拿到运行时导出面，
 * 再和页面里 `const { X } = require('...utils/xxx')` 的 X 逐一比对。
 *
 * 这类缺陷在本项目已发生过：早期某页调用 `Toast.show(...)` 但封装未提供该方法，
 * 抛 TypeError 且发生在 try 成功分支里，最终「提交按钮永久卡 loading」。
 * 所以「导入了不存在的名字」必须视为真实缺陷，而不是风格问题。
 *
 * 用法：node ops-tests/miniprogram/test_import_contract.js
 */

const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');
const UTILS = path.join(ROOT, 'utils');

// ---------------- 桩件（够 require 进各 utils 即可） ----------------
global.wx = {
  setStorageSync: () => {}, getStorageSync: () => '', removeStorageSync: () => {},
  showToast: () => {}, hideToast: () => {}, showLoading: () => {}, hideLoading: () => {},
  showModal: () => {}, request: () => {}, uploadFile: () => ({}),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getNetworkType: () => {}, onNetworkStatusChange: () => {},
  getSystemInfoSync: () => ({}), compressImage: () => {},
};
global.window = global;

function collectJs(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'miniprogram_npm') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collectJs(full, out);
    else if (e.name.endsWith('.js')) out.push(full);
  }
  return out;
}

/** 运行时导出面：{ 'toast.js': Set{...}, ... } */
const runtimeExports = {};
for (const f of fs.readdirSync(UTILS)) {
  if (!f.endsWith('.js')) continue;
  const mod = require(path.join(UTILS, f));
  runtimeExports[f] = new Set(Object.keys(mod || {}));
}

const allFiles = collectJs(ROOT);

const problems = [];
const checked = [];

for (const file of allFiles) {
  const txt = fs.readFileSync(file, 'utf8');
  const re = /const\s*\{([^}]+)\}\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(txt))) {
    const rawNames = m[1];
    const reqPath = m[2];
    if (!reqPath.includes('utils/')) continue;
    let mod = reqPath.split('/').pop();
    if (!mod.endsWith('.js')) mod += '.js';
    const avail = runtimeExports[mod];
    if (!avail) continue; // 不是 utils 下的已知模块

    // 支持 `{ a, b: c }` 解构重命名 —— 校验的是「模块侧的名字」b
    const names = rawNames.split(',').map(s => s.trim()).filter(Boolean)
      .map(s => (s.includes(':') ? s.split(':')[0].trim() : s));

    for (const n of names) {
      checked.push(`${path.relative(ROOT, file)} -> ${mod}.${n}`);
      if (!avail.has(n)) {
        problems.push(`${path.relative(ROOT, file)} 导入了 ${mod} 的 \`${n}\`，但该模块运行时未导出`);
      }
    }
  }
}

console.log('小程序 utils 导入契约校验');
console.log('='.repeat(64));
console.log('各模块运行时导出面：');
for (const [k, v] of Object.entries(runtimeExports).sort()) {
  console.log('  ' + k.padEnd(20) + ' ' + [...v].join(', '));
}
console.log('-'.repeat(64));
console.log(`共校验 ${checked.length} 处解构导入`);
if (problems.length) {
  console.log(`发现 ${problems.length} 处「导入了不存在的名字」：`);
  for (const p of problems) console.log('  !! ' + p);
} else {
  console.log('全部导入的名字均可从对应模块取到 ✓');
}
console.log('-'.repeat(64));
console.log(`合计 ${problems.length} 项问题`);
process.exit(problems.length ? 1 : 0);
