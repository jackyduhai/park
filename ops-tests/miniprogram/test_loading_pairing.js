/**
 * 小程序「加载遮罩」配对与计数 离线回归测试
 *
 * 用法：node ops-tests/miniprogram/test_loading_pairing.js
 *
 * 背景（2026-09-17 线上表现）：用户在「我的租赁」页打开后，屏幕中央「加载中…」
 * 一直转圈不消失，整页被蒙层挡住无法操作。
 *
 * 根因链：
 *   1. wx.showLoading/wx.hideLoading 与 wx.showToast/wx.hideToast 是**两套** API；
 *   2. utils/toast.js 的 Toast.loading 内部走 wx.showLoading，
 *      但 Toast.clear 早期实现调的是 wx.hideToast —— 关不掉 loading 遮罩；
 *   3. 页面把请求改成 { loading: false } 之后，请求层不再调用 wx.hideLoading，
 *      页面那个 Toast.loading 遮罩彻底失去唯一的关闭者 ⇒ 永久卡死。
 *
 * 本测试锁定的契约：
 *   A. Toast.loading → Toast.clear 必须真正调用 wx.hideLoading（核心回归）
 *   B. Toast.clear 不得调用 wx.hideToast（否则会把刚弹出的成功/失败提示一起收掉）
 *   C. 请求层与页面层共用同一个计数器：并发只显示一次，全部结束才关闭
 *   D. 未配对的 clear 不会把计数带成负数（否则后续遮罩再也不显示）
 *   E. reset() 可强制收掉（退出登录等兜底场景）
 */

const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');

// ---------------- 桩件 ----------------
let calls = { show: 0, hide: 0, showToast: 0, hideToast: 0, lastTitle: null };
const store = new Map();
let pendingRequests = [];

global.wx = {
  setStorageSync: (k, v) => { store.set(k, v); },
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
  removeStorageSync: (k) => { store.delete(k); },
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  showLoading: (o) => { calls.show += 1; calls.lastTitle = o && o.title; },
  hideLoading: () => { calls.hide += 1; },
  showToast: () => { calls.showToast += 1; },
  hideToast: () => { calls.hideToast += 1; },
  // 手动控制完成时机，用于验证并发计数
  request: (o) => { pendingRequests.push(o); },
};
global.window = global;

function resetCalls() {
  calls = { show: 0, hide: 0, showToast: 0, hideToast: 0, lastTitle: null };
  pendingRequests = [];
}

/** 清掉模块缓存，拿到「计数器归零」的全新实例 */
function fresh() {
  for (const rel of ['utils/loading.js', 'utils/toast.js', 'utils/api.js', 'utils/storage.js']) {
    const full = path.join(ROOT, rel);
    delete require.cache[require.resolve(full)];
  }
  return {
    loading: require(path.join(ROOT, 'utils/loading.js')),
    toast: require(path.join(ROOT, 'utils/toast.js')).Toast,
    api: require(path.join(ROOT, 'utils/api.js')),
  };
}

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
  // ---------- A. 核心回归：Toast.loading 必须被 Toast.clear 关掉 ----------
  await test('A. Toast.loading → Toast.clear 真正调用 wx.hideLoading', () => {
    resetCalls();
    const { toast } = fresh();

    toast.loading('加载中...');
    assert.strictEqual(calls.show, 1, 'Toast.loading 应调用一次 wx.showLoading');
    assert.strictEqual(calls.hide, 0, '此时不应关闭');

    toast.clear();
    assert.strictEqual(
      calls.hide, 1,
      '回归失败：Toast.clear 没有调用 wx.hideLoading —— 遮罩会永久留在屏幕上'
    );
    assert.strictEqual(calls.show, 1, '不应重复显示');
  });

  // ---------- B. Toast.clear 不得踩踏结果提示 ----------
  await test('B. Toast.clear 不调用 wx.hideToast（避免收掉刚弹出的成功提示）', () => {
    resetCalls();
    const { toast } = fresh();

    // 模拟 setData 后弹成功提示、finally 再 clear 的写法
    toast.loading('提交中...');
    toast.clear();
    assert.strictEqual(
      calls.hideToast, 0,
      '回归失败：Toast.clear 调了 wx.hideToast，会把成功/失败提示一起收掉'
    );
  });

  // ---------- C. 并发计数：只显示一次，全部结束才关闭 ----------
  await test('C. 两个并发请求只显示一次遮罩，全部结束才关闭', () => {
    resetCalls();
    const { api } = fresh();

    api.get('/api/a');
    api.get('/api/b');
    assert.strictEqual(calls.show, 1, '并发请求应只显示一次遮罩');
    assert.strictEqual(pendingRequests.length, 2, '应发出两个请求');

    pendingRequests[0].complete();
    assert.strictEqual(calls.hide, 0, '还有请求在飞，不应提前关闭遮罩');

    pendingRequests[1].complete();
    assert.strictEqual(calls.hide, 1, '全部结束才关闭一次');
  });

  // ---------- C2. 页面层与请求层共用计数 ----------
  await test('C2. 页面 Toast.loading + 请求层默认遮罩 只显示一次', () => {
    resetCalls();
    const { toast, api } = fresh();

    toast.loading('页面自己的加载');
    api.get('/api/c'); // 默认 loading，请求层也要显示
    assert.strictEqual(calls.show, 1, '两层叠加也只能显示一个遮罩');
    assert.strictEqual(calls.lastTitle, '页面自己的加载', '标题取第一个发起者的');

    pendingRequests[0].complete();
    assert.strictEqual(calls.hide, 0, '页面层还没收尾，不应关闭');

    toast.clear();
    assert.strictEqual(calls.hide, 1, '两边都结束才关闭');
  });

  // ---------- C3. loading:false 不参与计数 ----------
  await test('C3. 传 loading:false 的请求不显示也不关闭遮罩', () => {
    resetCalls();
    const { api } = fresh();

    api.get('/api/d', {}, { loading: false });
    assert.strictEqual(calls.show, 0, 'loading:false 不应显示遮罩');

    pendingRequests[0].complete();
    assert.strictEqual(calls.hide, 0, 'loading:false 不应关闭遮罩（否则会误关别人的）');
  });

  // ---------- D. 未配对 clear 不能把计数带成负数 ----------
  await test('D. 多调一次 clear 后，后续请求仍能正常显示遮罩', () => {
    resetCalls();
    const { toast, api } = fresh();

    toast.clear(); // 没有配对的 loading
    toast.clear(); // 再来一次
    assert.strictEqual(calls.hide, 0, '没有显示过就不应调用关闭');

    api.get('/api/e');
    assert.strictEqual(calls.show, 1, '回归失败：计数被带成负数后，遮罩再也不显示');
    pendingRequests[0].complete();
    assert.strictEqual(calls.hide, 1, '正常关闭');
  });

  // ---------- E. reset 强制收掉 ----------
  await test('E. reset() 强制收掉遮罩并可重新开始计数', () => {
    resetCalls();
    const { loading, toast } = fresh();

    toast.loading('加载中...');
    toast.loading('再来一层');
    assert.strictEqual(calls.show, 1, '只显示一次');
    assert.strictEqual(loading.count(), 2, '计数应为 2');

    loading.reset();
    assert.strictEqual(calls.hide, 1, 'reset 应收掉遮罩');
    assert.strictEqual(loading.count(), 0, '计数归零');
    assert.strictEqual(loading.isShowing(), false, '状态为未显示');

    toast.loading('重新开始');
    assert.strictEqual(calls.show, 2, 'reset 后应能重新显示');
  });

  // ---------------- 输出 ----------------
  const failed = results.filter(r => !r.ok);
  console.log('小程序加载遮罩回归测试');
  console.log('='.repeat(64));
  for (const r of results) {
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
    if (!r.ok) {
      console.log('        ' + (r.err && r.err.message));
    }
  }
  console.log('-'.repeat(64));
  console.log(`合计 ${results.length} 项：通过 ${results.length - failed.length}，失败 ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
})();
