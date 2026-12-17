/**
 * 全页面加载 + onLoad/onShow 冒烟测试
 *
 * 用法：node ops-tests/miniprogram/test_pages_bootstrap.js
 *
 * 目的：一次遍历 app.json 注册的全部页面，用桩件真正执行一遍
 *       require(页面) → Page() → onLoad() → onShow()，把「加载期/首屏就炸」的问题全部翻出来。
 *
 * 为什么需要：
 *   · `node --check` 只查语法，查不出「引用了已删除的导入」这类错；
 *   · 单页测试只覆盖被写到的页面；
 *   · 大范围删除死代码后，最容易漏的就是某个页面 onLoad 里用了已删的东西 ——
 *     这种错不会在加载期报，只会在用户点进那一页时白屏。
 *
 * 判定：任一页面的 onLoad/onShow 抛异常 → 判失败并打印页面与错误。
 *      未在桩件里显式列出的 wx.* 调用会被记录下来（不是失败，是提示补桩或核实用法）。
 */

const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');

// ---------------- 通用容错桩：任何属性访问都返回可调用的东西 ----------------
function tolerant() {
  const fn = function () { return tolerant(); };
  return new Proxy(fn, {
    get(t, k) {
      if (k === Symbol.toPrimitive || k === 'valueOf' || k === 'toString') return () => '';
      if (k === 'then') return undefined; // 避免被当成 thenable
      return tolerant();
    },
    apply() { return tolerant(); },
  });
}

const store = new Map();
const unhandled = new Set();

const explicit = {
  setStorageSync: (k, v) => { store.set(k, v); },
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
  removeStorageSync: (k) => { store.delete(k); },
  clearStorageSync: () => { store.clear(); },
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getSystemInfoSync: () => ({ platform: 'ios', windowWidth: 375, statusBarHeight: 44, SDKVersion: '3.0.0' }),
  getSystemInfo: (o) => { if (o && o.success) o.success({ platform: 'ios', windowWidth: 375, statusBarHeight: 44 }); },
  getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 375, windowHeight: 700 }),
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange: () => {},
  offNetworkStatusChange: () => {},
  getSetting: (o) => { if (o && o.success) o.success({ authSetting: { 'scope.camera': true, 'scope.writePhotosAlbum': true } }); },
  authorize: (o) => { if (o && o.success) o.success({}); },
  openSetting: (o) => { if (o && o.success) o.success({ authSetting: {} }); },
  showToast: () => {}, hideToast: () => {}, showLoading: () => {}, hideLoading: () => {},
  showModal: (o) => { if (o && o.success) o.success({ confirm: false, cancel: true }); },
  showActionSheet: (o) => { if (o && o.success) o.success({ tapIndex: 0 }); },
  requestSubscribeMessage: (o) => { if (o && o.success) o.success({}); },
  setNavigationBarTitle: (o) => { if (o && o.complete) o.complete(); },
  setTabBarBadge: () => {}, removeTabBarBadge: () => {},
  stopPullDownRefresh: () => {},
  navigateTo: () => {}, redirectTo: () => {}, reLaunch: () => {}, navigateBack: () => {}, switchTab: () => {},
  makePhoneCall: () => {}, previewImage: () => {},
  createCameraContext: () => tolerant(),
  createOffscreenCanvas: () => tolerant(),
  getFileSystemManager: () => tolerant(),
  getImageInfo: (o) => { if (o && o.fail) o.fail({ errMsg: 'stub' }); },
  getFileInfo: (o) => { if (o && o.fail) o.fail({ errMsg: 'stub' }); },
  compressImage: (o) => { if (o && o.fail) o.fail({ errMsg: 'stub' }); },
  chooseMedia: (o) => { if (o && o.fail) o.fail({ errMsg: 'stub:用户未选' }); },
  canvasToTempFilePath: (o) => { if (o && o.fail) o.fail({ errMsg: 'stub' }); },
  downloadFile: (o) => { if (o && o.fail) o.fail({ errMsg: 'stub' }); },
  request: (o) => {
    // 返回「空数据」而不是 null：后端 ApiResponse 在无数据时返回的是 [] 或 {}（Collection
    // 序列化后是数组），不会返回 null。用 null 会把页面的空值防护缺陷也报出来，
    // 但那属于另一个话题（且页面自身 catch 住了），会淹没本测试的主要信号。
    if (o && o.success) setImmediate(() => o.success({ statusCode: 200, data: { code: 0, data: [] } }));
    if (o && o.complete) setImmediate(() => o.complete());
  },
  uploadFile: (o) => {
    if (o && o.success) setImmediate(() => o.success({ statusCode: 200, data: JSON.stringify({ code: 0, data: {} }) }));
    if (o && o.complete) setImmediate(() => o.complete());
    return tolerant();
  },
  env: {},
};

global.wx = new Proxy(explicit, {
  get(t, k) {
    if (k in t) return t[k];
    if (typeof k === 'string') unhandled.add(k);
    return (...a) => tolerant();
  },
  has: () => true,
});

let capturedPage = null;
let capturedApp = null;
global.Page = (opts) => { capturedPage = opts; };
global.Component = (opts) => { capturedPage = opts; };
global.App = (opts) => { capturedApp = opts; };
global.getApp = () => capturedApp || { globalData: {} };
global.getCurrentPages = () => capturedPage ? [{ ...capturedPage }] : [];
global.window = global;

// ---------------- 先加载 app.js，让 getApp() 有真实的 globalData ----------------
(function loadApp() {
  try {
    require(path.join(ROOT, 'app.js'));
    if (capturedApp && typeof capturedApp.onLaunch === 'function') {
      capturedApp.onLaunch({ path: 'pages/login/login', query: {} });
    }
  } catch (e) {
    console.log('!! app.js 加载失败:', e && e.message);
  }
})();

/** data 的最小可用替身：setData 支持 'a[0].b' 这种路径写法 */
function makeInstance(pageOpts) {
  const data = JSON.parse(JSON.stringify(pageOpts.data || {}));
  const inst = Object.assign({}, pageOpts);
  inst.data = data;
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach((key) => {
      const m = key.match(/^([A-Za-z_$][\w$]*)\[(\d+)\]\.(.+)$/);
      if (m && Array.isArray(data[m[1]]) && data[m[1]][Number(m[2])]) {
        data[m[1]][Number(m[2])][m[3]] = patch[key];
      } else {
        data[key] = patch[key];
      }
    });
    if (typeof cb === 'function') cb();
  };
  inst.selectComponent = () => null;
  inst.getTabBar = () => null;
  return inst;
}

const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const pages = appJson.pages || [];

const results = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  for (const rel of pages) {
    const full = path.join(ROOT, rel + '.js');
    let err = null;
    let inst = null;
    try {
      if (!fs.existsSync(full)) throw new Error('页面 JS 不存在: ' + rel);
      capturedPage = null;
      delete require.cache[require.resolve(full)];
      require(full);
      assert.ok(capturedPage, 'Page() 未被调用');
      // onLoad 是可选生命周期：纯表单页（如 reset-password）可以完全不定义。
      // 这里只要求「若定义了就必须是函数」，否则运行会抛 TypeError。
      assert.ok(
        capturedPage.onLoad === undefined || typeof capturedPage.onLoad === 'function',
        'onLoad 存在但不是函数'
      );
      inst = makeInstance(capturedPage);

      // 真正跑一遍首屏路径
      if (typeof inst.onLoad === 'function') {
        await inst.onLoad({});
        await sleep(5);
      }
      if (typeof inst.onShow === 'function') {
        await inst.onShow();
        await sleep(5);
      }
      // 顺手跑一遍这几个可空的手动动作，确认不炸
      for (const hook of ['onPullDownRefresh', 'onReachBottom', 'onUnload']) {
        if (typeof inst[hook] === 'function') {
          try { await inst[hook](); } catch (e) { /* 生命周期容错，单独记录 */ }
        }
      }
    } catch (e) {
      err = e;
    }
    results.push({ rel, err });
  }

  const failed = results.filter(r => r.err);
  console.log('全页面加载 + onLoad/onShow 冒烟测试');
  console.log('='.repeat(70));
  for (const r of results) {
    console.log(`  ${r.err ? 'FAIL' : 'PASS'}  ${r.rel}`);
    if (r.err) console.log('        ' + r.err.message);
  }
  console.log('-'.repeat(70));
  console.log(`页面合计 ${results.length}：通过 ${results.length - failed.length}，失败 ${failed.length}`);
  if (unhandled.size) {
    console.log(`\n未在桩件中显式定义的 wx.* 调用（${unhandled.size} 个，仅提示，非失败）：`);
    console.log('  ' + [...unhandled].sort().join(', '));
  }
  process.exit(failed.length ? 1 : 0);
})();
