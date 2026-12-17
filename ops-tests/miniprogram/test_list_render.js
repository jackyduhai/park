/**
 * 列表页「真数据能渲染出来」回归测试（区域列表 / 巡检记录列表）
 *
 * 用法：node ops-tests/miniprogram/test_list_render.js
 *
 * 为什么需要：
 *   `test_pages_bootstrap.js` 只验证「页面不抛异常」，它给所有请求返回空数据，
 *   所以**列表为空是预期结果**，无法区分「空数据导致的空」和「渲染逻辑坏了导致的空」。
 *   用户报「列表页空白」时，必须有一个测试回答：**给一份真实结构的数据，列表能不能出来。**
 *
 * 本测试的数据结构**照抄后端真实返回**：
 *   · GET /api/areas            → 数组，字段见 AreaController::index
 *   · GET /api/inspections      → { list, pagination }（前端走 pickList）
 *   · GET /api/inspections/statistics → { total, normal_count, mismatch_count }
 *
 * 同时校验这两页 WXML 引用的变量都在 data 里 —— 这类「引用了不存在的变量」
 * 不报错、直接渲染为空，是「页面空白」最隐蔽的成因（本仓曾在 areas.wxml 命中一例）。
 */

const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');

// ==================== 后端真实结构样例 ====================
const AREAS_PAYLOAD = [
  { id: 1, code: 'A区', name: 'A区', total_spaces: 20, leased_spaces: 6, available_spaces: 14, inspected_today: 12, pending_today: 8, created_at: '2026-04-01 09:00:00' },
  { id: 2, code: 'B区', name: 'B区', total_spaces: 18, leased_spaces: 5, available_spaces: 13, inspected_today: 18, pending_today: 0, created_at: '2026-04-02 09:00:00' },
  { id: 3, code: 'C区', name: 'C区', total_spaces: 25, leased_spaces: 0, available_spaces: 25, inspected_today: 0, pending_today: 25, created_at: '2026-04-03 09:00:00' },
];

const INSPECTIONS_PAYLOAD = {
  list: [
    { inspection_id: 9001, space_id: 'A区-001', plate_number: '辽A12345', is_mismatch: 0, is_temporary: 0, inspect_time: '2026-09-17 02:30:00', photo_url: '/storage/inspections/a1.jpg' },
    { inspection_id: 9002, space_id: 'A区-002', plate_number: '辽A88888', is_mismatch: 1, is_temporary: 0, inspect_time: '2026-09-17 03:10:00', photo_url: null },
    { inspection_id: 9003, space_id: 'B区-001', plate_number: '', is_mismatch: 0, is_temporary: 1, inspect_time: '2026-09-17 04:00:00', photo_url: '/storage/inspections/b1.jpg' },
  ],
  pagination: { total: 3, page: 1, pageSize: 10, totalPages: 1 },
};

const STATS_PAYLOAD = { total: 60, normal_count: 55, mismatch_count: 5 };

// ==================== 桩件 ====================
let capturedPage = null;
let requests = [];

function makeWx() {
  const store = new Map();
  return {
    setStorageSync: (k, v) => { store.set(k, v); },
    getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
    removeStorageSync: (k) => { store.delete(k); },
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
    getSystemInfoSync: () => ({ platform: 'ios', windowWidth: 375, statusBarHeight: 44 }),
    getSystemInfo: (o) => { if (o && o.success) o.success({}); },
    getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 375 }),
    getNetworkType: (o) => { if (o && o.success) o.success({ networkType: 'wifi' }); },
    onNetworkStatusChange: () => {},
    offNetworkStatusChange: () => {},
    showToast: () => {}, hideToast: () => {}, showLoading: () => {}, hideLoading: () => {},
    showModal: (o) => { if (o && o.success) o.success({ confirm: false }); },
    setNavigationBarTitle: () => {}, stopPullDownRefresh: () => {},
    navigateTo: () => {}, reLaunch: () => {}, navigateBack: () => {}, switchTab: () => {},
    previewImage: () => {},
    setTabBarBadge: () => {}, removeTabBarBadge: () => {},
    request: (o) => {
      const url = o.url || '';
      let data = null;
      if (url.includes('/api/areas')) {
        // 注意顺序：先判具体的 /spaces，再判 /api/areas
        data = url.includes('/spaces') ? [] : AREAS_PAYLOAD;
      } else if (url.includes('/api/inspections/statistics')) {
        data = STATS_PAYLOAD;
      } else if (url.includes('/api/inspections')) {
        data = INSPECTIONS_PAYLOAD;
      } else {
        data = [];
      }
      requests.push(url.replace(/^https?:\/\/[^/]+/, ''));
      if (o.success) setImmediate(() => o.success({ statusCode: 200, data: { code: 0, data } }));
      if (o.complete) setImmediate(() => o.complete());
    },
    uploadFile: (o) => { if (o && o.fail) setImmediate(() => o.fail({ errMsg: 'stub' })); return {}; },
  };
}

function installGlobals() {
  global.wx = makeWx();
  global.App = () => {};
  global.Page = (opts) => { capturedPage = opts; };
  global.Component = (opts) => { capturedPage = opts; };
  global.getApp = () => ({ globalData: { isOnline: true, userType: 'inspector', userInfo: { name: '测试巡检员' } } });
  global.getCurrentPages = () => [{ route: 'pages/areas/areas' }];
  global.window = global;
}

function loadPage(rel) {
  const full = path.join(ROOT, rel);
  capturedPage = null;
  delete require.cache[require.resolve(full)];
  require(full);
  assert.ok(capturedPage, 'Page() 未被调用: ' + rel);

  // 可用的 setData（支持 'a[0].b' 路径写法）
  const data = JSON.parse(JSON.stringify(capturedPage.data || {}));
  const inst = Object.assign({}, capturedPage);
  inst.data = data;
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach((key) => {
      const m = key.match(/^([A-Za-z_$][\w$]*)\.(\d+)\.(.+)$/);
      const m2 = key.match(/^([A-Za-z_$][\w$]*)\[(\d+)\]\.(.+)$/);
      if (m && data[m[1]] && data[m[1]][Number(m[2])]) data[m[1]][Number(m[2])][m[3]] = patch[key];
      else if (m2 && Array.isArray(data[m2[1]]) && data[m2[1]][Number(m2[2])]) data[m2[1]][Number(m2[2])][m2[3]] = patch[key];
      else data[key] = patch[key];
    });
    if (typeof cb === 'function') cb();
  };
  inst.getTabBar = () => null;
  inst.selectComponent = () => null;
  return inst;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = [];
async function test(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, err: e }); }
}

/** 取 wxml 里引用的根变量（用于「引用了不存在的变量」检查） */
function wxmlRootVars(wxmlRel) {
  let txt = fs.readFileSync(path.join(ROOT, wxmlRel), 'utf8');
  // 先剥离 HTML 注释：注释里出现的 {{...}} 不会被渲染，但会被朴素扫描误当成表达式
  txt = txt.replace(/<!--[\s\S]*?-->/g, ' ');
  const out = new Set();
  const BUILTIN = new Set(['true', 'false', 'null', 'undefined', 'item', 'index']);
  for (const m of txt.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
    let expr = m[1].replace(/'(\\.|[^'\\])*'/g, "''").replace(/"(?:\\.|[^"\\])*"/g, '""');
    for (const idm of expr.matchAll(/(?<![\w.$])([A-Za-z_$][\w$]*)/g)) {
      const at = idm.index;
      if (expr[at + idm[1].length] === ':') continue;
      if (at > 0 && expr[at - 1] === '.') continue;
      out.add(idm[1]);
    }
  }
  for (const m of txt.matchAll(/wx:for-(?:item|index)\s*=\s*"([^"]+)"/g)) out.delete(m[1].trim());
  for (const b of BUILTIN) out.delete(b);
  return out;
}

(async () => {
  installGlobals();

  // ---------- 区域列表页 ----------
  await test('A. 区域列表页：给真实 /api/areas 数据后 areas 有 3 条', async () => {
    const page = loadPage('pages/areas/areas.js');
    await page.onLoad({});
    await sleep(30);
    assert.strictEqual(page.data.areas.length, 3, '区域列表为空 —— 渲染路径没把数据接出来');
    assert.ok(requests.some(u => u.includes('/api/areas')), '没有发出 /api/areas 请求');
  });

  await test('B. 区域列表页：每条含 WXML 需要的全部字段', async () => {
    const page = loadPage('pages/areas/areas.js');
    await page.onLoad({});
    await sleep(30);
    for (const a of page.data.areas) {
      // areas.wxml 用到：item.name / item.total_spaces / item.inspected_count / item.pending_count
      assert.ok(a.name, '缺少 name，卡片标题会空');
      assert.strictEqual(typeof a.total_spaces, 'number', 'total_spaces 不是数字');
      assert.strictEqual(typeof a.inspected_count, 'number', 'inspected_count 不是数字');
      assert.strictEqual(typeof a.pending_count, 'number', 'pending_count 不是数字');
    }
    const a区 = page.data.areas.find(a => a.name === 'A区');
    assert.ok(a区, '未找到 A区');
    assert.strictEqual(a区.total_spaces, 20, 'total_spaces 未正确映射');
    assert.strictEqual(a区.inspected_count, 12, 'inspected_today 未映射到 inspected_count');
    assert.strictEqual(a区.pending_count, 8, 'pending_today 未映射到 pending_count');
    assert.strictEqual(a区.progress, 60, 'progress 计算错误');
  });

  await test('C. 区域列表页 WXML 变量都在 data 里（防「引用不存在变量→静默空白」）', () => {
    const page = loadPage('pages/areas/areas.js');
    const vars = wxmlRootVars('pages/areas/areas.wxml');
    const missing = [...vars].filter(v => !(v in page.data));
    assert.deepStrictEqual(missing, [], 'wxml 引用了 data 中不存在的变量: ' + missing.join(', '));
    assert.ok('isLoading' in page.data, 'data 缺少 isLoading（加载态判据）');
  });

  // ---------- 巡检记录列表页 ----------
  await test('D. 巡检记录页：给真实 /api/inspections 数据后 recordList 有 3 条', async () => {
    const page = loadPage('pages/records/records.js');
    await page.onLoad({});
    await sleep(40);
    assert.strictEqual(page.data.recordList.length, 3, '记录列表为空 —— 渲染路径没把数据接出来');
  });

  await test('E. 巡检记录页：每条含 WXML 需要的全部字段', async () => {
    const page = loadPage('pages/records/records.js');
    await page.onLoad({});
    await sleep(40);
    for (const r of page.data.recordList) {
      // records.wxml 用到：formattedTime / is_mismatch / space_name|space_id / formattedPlate / photo_url
      assert.ok(r.formattedTime !== undefined, '缺少 formattedTime，时间会空');
      assert.ok(r.space_id, '缺少 space_id');
      assert.ok(r.formattedPlate !== undefined, '缺少 formattedPlate');
      assert.ok('is_mismatch' in r, '缺少 is_mismatch，状态标签会判错');
    }
    const first = page.data.recordList[0];
    assert.ok(first.formattedPlate, 'formattedPlate 为空（车牌应格式化后展示）');
    assert.ok(first.formattedTime, 'formattedTime 为空（时间应格式化后展示）');
  });

  await test('F. 巡检记录页：统计卡片数值被填上', async () => {
    const page = loadPage('pages/records/records.js');
    await page.onLoad({});
    await sleep(40);
    assert.strictEqual(page.data.stats.total, 60);
    assert.strictEqual(page.data.stats.normal, 55);
    assert.strictEqual(page.data.stats.mismatch, 5);
  });

  await test('G. 巡检记录页 WXML 变量都在 data 里', () => {
    const page = loadPage('pages/records/records.js');
    const vars = wxmlRootVars('pages/records/records.wxml');
    const missing = [...vars].filter(v => !(v in page.data));
    assert.deepStrictEqual(missing, [], 'wxml 引用了 data 中不存在的变量: ' + missing.join(', '));
  });

  // ---------- 输出 ----------
  const failed = results.filter(r => !r.ok);
  console.log('列表页真数据渲染回归测试');
  console.log('='.repeat(70));
  for (const r of results) {
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
    if (!r.ok) console.log('        ' + (r.err && r.err.message));
  }
  console.log('-'.repeat(70));
  console.log(`合计 ${results.length} 项：通过 ${results.length - failed.length}，失败 ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
})();
