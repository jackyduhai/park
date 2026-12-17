/**
 * app.js 启动冒烟测试
 *
 * 用法：node ops-tests/miniprogram/test_app_bootstrap.js
 *
 * 为什么需要它：本轮对 app.js 做了大范围删除（40 个方法 → 16 个）。
 * 删方法最容易翻车的不是被删的那几个，而是**启动路径** ——
 * onLaunch/onShow 里引用了已删方法、或删掉的 import 仍被使用，
 * 都会让小程序一打开就白屏，而 `node --check` 只查语法、查不出这类错。
 *
 * 本测试用桩件真正执行一次 onLaunch 与 onShow，确保启动路径不抛异常，
 * 并锁定「app 上还剩下哪些方法」这一契约（多删/少删都会在这里暴露）。
 */

const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');

// ---------------- 桩件 ----------------
const store = new Map();
let appInstance = null;
let networkListener = null;

global.wx = {
  setStorageSync: (k, v) => { store.set(k, v); },
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
  removeStorageSync: (k) => { store.delete(k); },
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getSystemInfoSync: () => ({ platform: 'ios', windowWidth: 375, statusBarHeight: 44, SDKVersion: '3.0.0' }),
  // app.js::getSystemInfo 用的是异步版 wx.getSystemInfo（不是 Sync），
  // 桩件漏了它会让 onLaunch 直接抛错、后续 initNetworkListener 不注册 —— 冒烟测试就是要抓这个
  getSystemInfo: (o) => { if (o && o.success) o.success({ platform: 'ios', windowWidth: 375, statusBarHeight: 44 }); },
  getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 375 }),
  getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
  onNetworkStatusChange: (cb) => { networkListener = cb; },
  showToast: () => {}, hideToast: () => {}, showLoading: () => {}, hideLoading: () => {},
  showModal: () => {}, reLaunch: () => {}, navigateTo: () => {}, navigateBack: () => {},
  requestSubscribeMessage: (o) => { if (o && o.success) o.success({}); },
  getUpdateManager: () => ({ onCheckForUpdate: () => {}, onUpdateReady: () => {}, applyUpdate: () => {} }),
  request: (o) => {
    // 一律返回成功但空数据，避免启动时打真实网络
    if (o && o.success) setImmediate(() => o.success({ statusCode: 200, data: { code: 0, data: null } }));
    if (o && o.complete) setImmediate(() => o.complete());
  },
};
global.App = (opts) => { appInstance = opts; };
global.getApp = () => appInstance || { globalData: {} };
global.getCurrentPages = () => [];
global.Page = () => {};
global.window = global;
global.setTimeout = setTimeout;

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, err: e });
  }
}

(async () => {
  const appPath = path.join(ROOT, 'app.js');
  delete require.cache[require.resolve(appPath)];

  let loadErr = null;
  try {
    require(appPath);
  } catch (e) {
    loadErr = e;
  }

  await test('A. app.js 可以被加载且调用 App()', () => {
    assert.strictEqual(loadErr, null, 'require(app.js) 抛异常: ' + (loadErr && loadErr.message));
    assert.ok(appInstance, 'App() 未被调用');
  });

  await test('B. 三个生命周期钩子齐备且是函数', () => {
    for (const k of ['onLaunch', 'onShow', 'onHide']) {
      assert.strictEqual(typeof appInstance[k], 'function', `缺少生命周期 ${k}`);
    }
  });

  await test('C. globalData 关键字段齐备', () => {
    const g = appInstance.globalData || {};
    for (const k of ['userInfo', 'token', 'isLogin', 'isOnline']) {
      assert.ok(k in g, `globalData 缺少 ${k}`);
    }
  });

  await test('D. onLaunch 执行不抛异常（启动路径完整性）', async () => {
    await appInstance.onLaunch({ path: 'pages/login/login', query: {} });
    // 让 onLaunch 里发起的异步请求走完
    await new Promise(r => setTimeout(r, 60));
  });

  await test('E. onShow 执行不抛异常', async () => {
    await appInstance.onShow({ path: 'pages/login/login', query: {} });
    await new Promise(r => setTimeout(r, 20));
  });

  await test('F. 网络状态回调可被触发且不抛异常', async () => {
    assert.ok(typeof networkListener === 'function', '未注册 onNetworkStatusChange 回调');
    networkListener({ isConnected: false, networkType: 'none' });
    assert.strictEqual(appInstance.globalData.isOnline, false, '离线状态未写入 globalData');
    networkListener({ isConnected: true, networkType: 'wifi' });
    assert.strictEqual(appInstance.globalData.isOnline, true, '恢复在线状态未写入 globalData');
    await new Promise(r => setTimeout(r, 20));
  });

  await test('G. 保留下来的方法都在（删除后契约）', () => {
    // 本轮删除后仍应存在的能力
    for (const k of ['updateUnreadCount', 'refreshUnreadCount', 'updateTabBarBadge',
                     'checkAndSyncPendingRecords', 'updatePendingSyncCount', 'checkLoginStatus']) {
      assert.strictEqual(typeof appInstance[k], 'function', `意外删除了仍在用的方法 ${k}`);
    }
  });

  await test('H. 已删除的死方法不再出现（避免回填）', () => {
    const removed = ['showToast', 'showLoading', 'hideLoading', 'showModal', 'navigateTo',
                     'redirectTo', 'reLaunch', 'navigateBack', 'makePhoneCall', 'scanCode',
                     'previewImage', 'getNetworkStatus', 'emitSyncComplete', 'login', 'logout',
                     'updateUserInfo', 'handleMessagePush', 'sendLocalNotification',
                     'cacheSpacesForOffline', 'cacheAreasForOffline'];
    const back = removed.filter(k => typeof appInstance[k] === 'function');
    assert.deepStrictEqual(back, [], '这些方法已被判定为死代码并删除，不要恢复：' + back.join(', '));
  });

  // ---------------- 输出 ----------------
  const failed = results.filter(r => !r.ok);
  console.log('app.js 启动冒烟测试');
  console.log('='.repeat(64));
  for (const r of results) {
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
    if (!r.ok) console.log('        ' + (r.err && r.err.message));
  }
  console.log('-'.repeat(64));
  console.log(`合计 ${results.length} 项：通过 ${results.length - failed.length}，失败 ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
})();
