/**
 * 小程序「我的闲置申报」页面顶部结构与年月筛选弹窗离线回归测试
 *
 * 用法：node ops-tests/miniprogram/test_leave_requests_page.js
 *
 * 覆盖的三个线上问题：
 *  1) 首屏顶部多出一条蓝色带（占位条与固定导航不等高、且占位条自带蓝色底）
 *  2) 刷新后顶部样式与首屏不一致（占位条被容器内边距挤压成悬空窄块）
 *  3) 年月弹窗默认停在 2024年1月、且关闭图标压住「确认」按钮
 */

const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');
const PAGE_DIR = path.join(ROOT, 'pages/user/leave-requests');

// ---------------- 桩件 ----------------
let statusBarHeightStub = 44;
let toasts = [];

global.wx = {
  getWindowInfo: () => ({ statusBarHeight: statusBarHeightStub, windowWidth: 375 }),
  getSystemInfoSync: () => ({ platform: 'ios', windowWidth: 375, statusBarHeight: statusBarHeightStub }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  showToast: (o) => toasts.push(o && o.title),
  hideToast: () => {},
  showLoading: () => {},
  hideLoading: () => {},
  request: (o) => { if (o.fail) setImmediate(() => o.fail({ errMsg: 'stub:fail' })); },
  getNetworkType: (o) => o.success && o.success({ networkType: 'wifi' }),
  onNetworkStatusChange: () => {},
  offNetworkStatusChange: () => {},
  setStorageSync: () => {},
  getStorageSync: () => '',
  removeStorageSync: () => {},
  clearStorageSync: () => {},
  reLaunch: () => {},
  navigateBack: () => {},
  stopPullDownRefresh: () => {},
  showModal: () => {},
};

let capturedPage = null;
global.Page = (opts) => { capturedPage = opts; };
global.getApp = () => ({ globalData: {} });
global.window = global;

function loadPage(rel) {
  const full = path.join(ROOT, rel);
  capturedPage = null;
  delete require.cache[require.resolve(full)];
  require(full);
  assert.ok(capturedPage, 'Page() 未被调用: ' + rel);
  return instantiate(capturedPage);
}

function instantiate(opts) {
  const inst = {};
  Object.keys(opts).forEach((k) => { inst[k] = opts[k]; });
  inst.data = JSON.parse(JSON.stringify(opts.data || {}));
  inst.setData = function (patch, cb) {
    Object.keys(patch).forEach((key) => {
      inst.data[key] = patch[key];
    });
    if (typeof cb === 'function') cb();
  };
  return inst;
}

let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failures.push(name + ' → ' + e.message);
    console.log('  ✗ ' + name + ' → ' + e.message);
  }
}

/** 取出 wxss 中某个类名的规则块内容（可能有多处定义，全部合并返回） */
function ruleBlock(css, selector) {
  const m = css.match(new RegExp(escapeRe(selector) + '\\s*\\{([^}]*)\\}', 'g'));
  return m ? m.join('\n') : '';
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function main() {
  const wxml = fs.readFileSync(path.join(PAGE_DIR, 'leave-requests.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(PAGE_DIR, 'leave-requests.wxss'), 'utf8');

  console.log('\n[1] 顶部结构：占位条与固定导航必须等高等宽');

  await test('占位条高度 = 状态栏高度 + 88rpx（由内联样式写入，与固定导航一致）', () => {
    assert.ok(
      /class="nav-spacer"[^>]*style="height:\s*calc\(\{\{\s*statusBarHeight\s*\}\}px \+ 88rpx\)/.test(wxml),
      '未找到 nav-spacer 的内联等高等高表达式'
    );
  });

  await test('状态栏高度按机型内联写入，不再写死 44px', () => {
    assert.ok(
      /class="status-bar"[^>]*style="height:\s*\{\{\s*statusBarHeight\s*\}\}px/.test(wxml),
      '未找到 status-bar 的内联高度'
    );
    assert.ok(!/\.status-bar\s*\{[^}]*height:\s*44px/.test(wxss), 'wxss 中仍写死 44px');
  });

  await test('占位条不承载任何底色（避免露出多余的蓝色带）', () => {
    const block = ruleBlock(wxss, '.nav-spacer');
    assert.ok(block, 'wxss 中缺少 .nav-spacer 规则');
    assert.ok(!/linear-gradient/.test(block), '.nav-spacer 仍带渐变底色');
    assert.ok(!/#1989fa/i.test(block), '.nav-spacer 仍带蓝色底');
  });

  await test('容器清零 padding，不再与占位条重复占位', () => {
    const block = ruleBlock(wxss, '.container');
    assert.ok(/padding:\s*0/.test(block), '.container 未清零 padding');
    assert.ok(!/padding-top:\s*132rpx/.test(block), '.container 仍保留 padding-top: 132rpx（会与占位条重复留白）');
  });

  await test('.filter-bar 规则不重复定义', () => {
    const count = (wxss.match(/\.filter-bar\s*\{/g) || []).length;
    assert.strictEqual(count, 1, '.filter-bar 被定义了 ' + count + ' 次');
  });

  console.log('\n[2] 年月弹窗：默认定位与按钮布局');

  await test('popup 不再使用 closeable（关闭图标会压住「确认」）', () => {
    assert.ok(!/van-popup[^>]*closeable/.test(wxml), 'van-popup 仍带 closeable');
  });

  await test('picker 不再使用失效的 default-index 属性', () => {
    assert.ok(!/default-index="\{\{\s*defaultPickerIndex/.test(wxml), 'picker 仍传数组给 default-index');
  });

  await test('弹窗以 wx:if + show 双控，保证每次打开重建 picker', () => {
    assert.ok(/<van-popup[^>]*wx:if="\{\{\s*showFilterPopup\s*\}\}"[^>]*show="\{\{\s*showFilterPopup\s*\}\}"/.test(wxml));
  });

  console.log('\n[3] 页面逻辑：默认聚焦当前年月');

  const page = loadPage('pages/user/leave-requests/leave-requests.js');
  const origError = console.error;
  console.error = () => {};
  page.onLoad();
  console.error = origError;

  await test('onLoad 写入机型状态栏高度', () => {
    assert.strictEqual(page.data.statusBarHeight, statusBarHeightStub);
  });

  await test('onLoad 后两列均为对象且带 defaultIndex（多列定位的唯一有效方式）', () => {
    const cols = page.data.pickerColumns;
    assert.strictEqual(cols.length, 2);
    cols.forEach((c, i) => {
      assert.ok(Array.isArray(c.values) && c.values.length > 0, '第 ' + i + ' 列无选项');
      assert.ok(typeof c.defaultIndex === 'number', '第 ' + i + ' 列缺少 defaultIndex');
    });
  });

  await test('无筛选值时打开弹窗，定位到当前年份与月份', () => {
    const now = new Date();
    page.onShowFilter();
    assert.strictEqual(page.data.showFilterPopup, true);
    const [yc, mc] = page.data.pickerColumns;
    assert.strictEqual(yc.values[yc.defaultIndex].value, now.getFullYear(), '年份未定位到当前年');
    assert.strictEqual(mc.values[mc.defaultIndex].value, now.getMonth() + 1, '月份未定位到当前月');
  });

  await test('已有筛选值时打开弹窗，定位到已选年月', () => {
    page.setData({ filterYear: 2025, filterMonth: 3 });
    page.onShowFilter();
    const [yc, mc] = page.data.pickerColumns;
    assert.strictEqual(yc.values[yc.defaultIndex].value, 2025);
    assert.strictEqual(mc.values[mc.defaultIndex].value, 3);
  });

  await test('已选年份超出默认区间时，区间自动扩展且定位正确', () => {
    page.setData({ filterYear: 2020, filterMonth: 12 });
    page.onShowFilter();
    const [yc, mc] = page.data.pickerColumns;
    assert.strictEqual(yc.values[yc.defaultIndex].value, 2020);
    assert.strictEqual(mc.values[mc.defaultIndex].value, 12);
  });

  await test('确认筛选写入筛选条件并关闭弹窗', () => {
    page.onFilterConfirm({ detail: { value: [2026, 9] } });
    assert.strictEqual(page.data.filterYear, 2026);
    assert.strictEqual(page.data.filterMonth, 9);
    assert.strictEqual(page.data.filterText, '2026年9月');
    assert.strictEqual(page.data.hasFilter, true);
    assert.strictEqual(page.data.showFilterPopup, false);
  });

  await test('重置筛选回到「全部」', () => {
    page.onResetFilter();
    assert.strictEqual(page.data.filterYear, null);
    assert.strictEqual(page.data.filterMonth, null);
    assert.strictEqual(page.data.filterText, '全部');
    assert.strictEqual(page.data.hasFilter, false);
  });

  console.log('\n' + (failures.length === 0 ? '全部通过' : '存在失败用例') +
    '：' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) {
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
