/**
 * 小程序「时间选择 + 提交」逻辑离线回归测试
 *
 * 用法：node ops-tests/miniprogram/test_date_submit.js
 *
 * 思路：用最小桩件替换 wx / Page / getApp，直接驱动页面 JS 逻辑，
 *       不依赖微信开发者工具，可在 CI / 本地秒级验证。
 */

const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');
const ROOT_ADMIN = path.resolve(__dirname, '../../backend/public/admin');

// ---------------- 桩件 ----------------
let toasts = [];
let loadings = [];
let relaunches = [];

global.wx = {
  showToast: (o) => toasts.push({ title: o.title, icon: o.icon }),
  hideToast: () => {},
  showLoading: (o) => loadings.push(o.title),
  hideLoading: () => {},
  reLaunch: (o) => relaunches.push(o && o.url),
  request: (o) => { if (o.fail) setImmediate(() => o.fail({ errMsg: 'stub:fail' })); },
  getNetworkType: (o) => o.success && o.success({ networkType: 'wifi' }),
  onNetworkStatusChange: () => {},
  offNetworkStatusChange: () => {},
  stopPullDownRefresh: () => {},
  showActionSheet: () => {},
  navigateBack: () => {},
  showModal: () => {},
  previewImage: () => {},
  downloadFile: () => {},
  setStorageSync: () => {},
  getStorageSync: () => '',
  removeStorageSync: () => {},
  clearStorageSync: () => {},
  getStorageInfo: (o) => o.success && o.success({ keys: [], currentSize: 0, limitSize: 10240 }),
  setStorage: (o) => o.success && o.success(),
  getStorage: (o) => o.success && o.success({ data: '' }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getSystemInfoSync: () => ({ platform: 'devtools', windowWidth: 375 }),
  canIUse: () => false,
};

let capturedPage = null;
global.Page = (opts) => { capturedPage = opts; };
global.getApp = () => ({ globalData: {} });
global.window = global;

// ---------------- 工具 ----------------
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
      const parts = key.split('.');
      let cur = inst.data;
      for (let i = 0; i < parts.length - 1; i++) {
        if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {};
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = patch[key];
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

// ---------------- 用例 ----------------
async function main() {
  const D = require(path.join(ROOT, 'utils/date.js'));
  const { Toast } = require(path.join(ROOT, 'utils/toast.js'));
  const F = require(path.join(ROOT, 'utils/format.js'));

  console.log('\n[1] utils/date.js 日期工具');

  await test('ymdToTs 手动解析，不受 iOS UTC 解析影响', () => {
    const d = new Date(D.ymdToTs('2026-09-12'));
    assert.strictEqual(d.getFullYear(), 2026);
    assert.strictEqual(d.getMonth(), 8);
    assert.strictEqual(d.getDate(), 12);
  });

  await test('tsToYmd 与 ymdToTs 互逆', () => {
    assert.strictEqual(D.tsToYmd(D.ymdToTs('2026-01-05')), '2026-01-05');
  });

  await test('startOfToday 为今天零点', () => {
    const d = new Date(D.startOfToday());
    assert.strictEqual(d.getHours(), 0);
    assert.strictEqual(d.getMinutes(), 0);
    assert.strictEqual(d.getDate(), new Date().getDate());
  });

  await test('todayPlus 正向/负向偏移均正确', () => {
    const t = D.tsToYmd(D.startOfToday());
    assert.notStrictEqual(D.tsToYmd(D.todayPlus(1)), t);
    assert.notStrictEqual(D.tsToYmd(D.todayPlus(-1)), t);
    assert.notStrictEqual(D.tsToYmd(D.todayPlus(-1)), D.tsToYmd(D.todayPlus(1)));
  });

  await test('buildQuickOptions 生成带日期的标签', () => {
    const opts = D.buildQuickOptions([['明天', 1], ['后天', 2]]);
    assert.strictEqual(opts.length, 2);
    assert.ok(/^明天 \d+\/\d+$/.test(opts[0].label), '标签应带 M/D：' + opts[0].label);
    assert.strictEqual(opts[0].date, D.tsToYmd(D.todayPlus(1)));
  });

  await test('resolvePickerValue 兼容裸时间戳 / {value} / Date 三态', () => {
    const ts = D.ymdToTs('2026-09-12');
    assert.deepStrictEqual(D.resolvePickerValue(ts), { ok: true, ts });
    assert.deepStrictEqual(D.resolvePickerValue({ value: ts }), { ok: true, ts });
    assert.deepStrictEqual(D.resolvePickerValue(new Date(ts)), { ok: true, ts });
  });

  await test('resolvePickerValue 对非法值返回 ok=false', () => {
    assert.strictEqual(D.resolvePickerValue(undefined).ok, false);
    assert.strictEqual(D.resolvePickerValue(null).ok, false);
    assert.strictEqual(D.resolvePickerValue('abc').ok, false);
    assert.strictEqual(D.resolvePickerValue({ value: null }).ok, false);
  });

  console.log('\n[2] utils/toast.js 提示封装');

  await test('Toast.show 已定义（历史缺陷：调用即抛 TypeError）', () => {
    assert.strictEqual(typeof Toast.show, 'function');
  });

  await test('Toast.show 输出内容与图标映射正确', () => {
    toasts = [];
    Toast.show('提交成功', 'success');
    Toast.show('出错了', 'error');
    Toast.show('注意', 'warning');
    assert.strictEqual(toasts[0].title, '提交成功');
    assert.strictEqual(toasts[0].icon, 'success');
    assert.strictEqual(toasts[1].icon, 'error');
    assert.strictEqual(toasts[2].icon, 'none');
  });

  await test('Toast.loading 走原生 loading 通道（不会中途自动消失）', () => {
    loadings = [];
    Toast.loading('加载中...');
    assert.strictEqual(loadings.length, 1);
    assert.strictEqual(loadings[0], '加载中...');
  });

  console.log('\n[3] utils/format.js 日期与北京时间');

  await test('formatDate 处理 date-only 串不差一天', () => {
    assert.strictEqual(F.formatDate('2026-09-12', 'YYYY-MM-DD'), '2026-09-12');
    assert.strictEqual(F.formatDate('2026-01-01', 'YYYY-MM-DD'), '2026-01-01');
  });

  await test('formatBeijing 把 UTC 折算为北京时间', () => {
    assert.strictEqual(F.formatBeijing('2026-09-12T01:30:00Z', 'YYYY-MM-DD HH:mm'), '2026-09-12 09:30');
    // 跨零点：UTC 前一天 20:00 即北京时间次日 04:00
    assert.strictEqual(F.formatBeijing('2026-09-11T20:00:00Z', 'YYYY-MM-DD HH:mm'), '2026-09-12 04:00');
  });

  await test('formatBeijing 支持不补零的 M/D，并过滤无效输入', () => {
    assert.strictEqual(F.formatBeijing('2026-09-12T01:30:00Z', 'YYYY年M月D日 HH:mm'), '2026年9月12日 09:30');
    assert.strictEqual(F.formatBeijing('', 'YYYY-MM-DD'), '');
    assert.strictEqual(F.formatBeijing('not-a-date', 'YYYY-MM-DD'), '');
  });

  console.log('\n[4] 巡检端闲置上报页（idle-report）');

  const idle = loadPage('pages/idle-report/idle-report.js');

  await test('可提交状态是 data 字段，不再是 getter', () => {
    assert.ok(Object.prototype.hasOwnProperty.call(idle.data, 'canSubmit'), 'data.canSubmit 必须存在');
    assert.strictEqual(capturedPage.get, undefined, 'Page 配置对象不应再出现 getter');
  });

  await test('onLoad 后日期边界、上限与快捷项就绪', () => {
    idle.onLoad();
    assert.strictEqual(idle.data.minDate, D.startOfToday(), '下限应为今天零点');
    assert.ok(idle.data.maxDate > idle.data.minDate, '上限应晚于下限');
    assert.strictEqual(idle.data.quickStarts.length, 3);
    assert.strictEqual(idle.data.quickEnds.length, 4);
    assert.strictEqual(idle.data.canSubmit, false);
  });

  await test('表单填齐后 canSubmit 变 true', () => {
    idle.setData({ spaceId: 'A-001', startDate: '2026-09-12', endDate: '2026-09-15' });
    idle.updateCanSubmit();
    assert.strictEqual(idle.data.canSubmit, true);
  });

  await test('未选车位时提交被拦下并提示', async () => {
    toasts = [];
    idle.setData({ spaceId: '', startDate: D.tsToYmd(D.startOfToday()), endDate: D.tsToYmd(D.startOfToday()) });
    await idle.onSubmit();
    assert.ok(toasts.some((t) => t.title.includes('请选择车位')), '应提示选择车位：' + JSON.stringify(toasts));
  });

  await test('起始日期早于今天被拦下并提示', async () => {
    toasts = [];
    idle.setData({ spaceId: 'A-001', startDate: '2020-01-01', endDate: '2020-01-02' });
    await idle.onSubmit();
    assert.ok(toasts.some((t) => t.title.includes('不能早于今天')), '应提示日期下限：' + JSON.stringify(toasts));
  });

  await test('起始晚于结束被拦下并提示', async () => {
    toasts = [];
    idle.setData({
      spaceId: 'A-001',
      startDate: D.tsToYmd(D.todayPlus(5)),
      endDate: D.tsToYmd(D.todayPlus(1)),
    });
    await idle.onSubmit();
    assert.ok(toasts.some((t) => t.title.includes('不能晚于结束日期')), '应提示日期先后：' + JSON.stringify(toasts));
  });

  await test('提交中连点不会重复发请求（防重入）', async () => {
    toasts = [];
    idle.setData({
      submitting: true,
      spaceId: 'A-001',
      startDate: D.tsToYmd(D.startOfToday()),
      endDate: D.tsToYmd(D.startOfToday()),
    });
    await idle.onSubmit();
    assert.strictEqual(toasts.length, 0, '提交中不应产生任何新提示');
    idle.setData({ submitting: false });
  });

  await test('请求失败时给出失败提示且 submitting 复位（按钮不再永久 loading）', async () => {
    toasts = [];
    idle.setData({
      submitting: false,
      spaceId: 'A-001',
      startDate: D.tsToYmd(D.startOfToday()),
      endDate: D.tsToYmd(D.startOfToday()),
    });
    await idle.onSubmit();
    assert.strictEqual(idle.data.submitting, false, 'submitting 必须复位');
    assert.ok(toasts.length > 0, '应给出失败提示');
  });

  await test('快捷选择写入日期并联动结束日期下限', () => {
    idle.setData({ startDate: '', endDate: '' });
    idle.onQuickPickDate({ currentTarget: { dataset: { field: 'start_date', date: '2026-10-01' } } });
    assert.strictEqual(idle.data.startDate, '2026-10-01');
    idle.onQuickPickDate({ currentTarget: { dataset: { field: 'end_date', date: '2026-09-01' } } });
    assert.strictEqual(idle.data.endDate, '2026-10-01', '结束日期不得早于起始日期');
  });

  await test('日期选择后确定写入表单，弹层未打开（pickerYear=0）时确定不改表单', () => {
    idle.setData({ startDate: '', endDate: '', pickerField: 'start_date', pickerYear: 0, pickerMonth: 0, pickerDay: 0 });
    // 弹层未打开（pickerYear=0）时点确定：相当于旧「非法值」，不应写入
    idle.onPickerConfirm();
    assert.strictEqual(idle.data.startDate, '', '弹层未打开时确定不应改动表单');

    // 打开选择器并模拟选中 2026-11-11，再点确定
    idle.onPickDate({ currentTarget: { dataset: { field: 'start_date' } } });
    idle.setData({ pickerField: 'start_date', pickerYear: 2026, pickerMonth: 11, pickerDay: 11 });
    idle.onPickerConfirm();
    assert.strictEqual(idle.data.startDate, '2026-11-11', '选中日期确定后应写入 start_date');
  });

  console.log('\n[5] 巡检端记录页（records）');

  const rec = loadPage('pages/records/records.js');

  await test('初始为「全部」筛选，请求参数不含日期', () => {
    rec.setData({ dateRange: null });
    assert.deepStrictEqual(rec.buildDateParams(), {});
    assert.strictEqual(rec.data.dateRangeLabel, '全部日期');
  });

  await test('onLoad 后日期选择器下限为上一年、上限为今天', () => {
    rec.onLoad();
    assert.strictEqual(rec.data.maxDate, D.startOfToday(), '上限应为今天零点');
    assert.strictEqual(rec.data.minDate, D.todayPlus(-365), '下限应为一年前（避免年份列停在前十年前）');
  });

  await test('快捷「今天」生成单日区间', () => {
    rec.onQuickRange({ currentTarget: { dataset: { type: 'today' } } });
    const today = D.tsToYmd(D.startOfToday());
    assert.deepStrictEqual(rec.data.dateRange, { start: today, end: today });
    assert.strictEqual(rec.data.activeRange, 'today');
  });

  await test('快捷「近7天」区间为 6 天前到当天', () => {
    rec.onQuickRange({ currentTarget: { dataset: { type: 'last7' } } });
    assert.strictEqual(rec.data.dateRange.start, D.tsToYmd(D.todayPlus(-6)));
    assert.strictEqual(rec.data.dateRange.end, D.tsToYmd(D.startOfToday()));
  });

  await test('快捷「全部」清空区间且参数为空', () => {
    rec.onQuickRange({ currentTarget: { dataset: { type: 'all' } } });
    assert.strictEqual(rec.data.dateRange, null);
    assert.deepStrictEqual(rec.buildDateParams(), {});
  });

  await test('日期选择器 confirm 生成单日区间并标记为自定义', () => {
    rec.openDatePicker();
    // 直接把选中态置为 2026-09-01（模拟用户在列上滑到那天）
    rec.setData({ datePickerYear: 2026, datePickerMonth: 9, datePickerDay: 1 });
    rec.onDatePickerConfirm();
    assert.deepStrictEqual(rec.data.dateRange, { start: '2026-09-01', end: '2026-09-01' });
    assert.strictEqual(rec.data.activeRange, 'custom');
  });

  await test('弹层未打开（pickerYear=0）时点确定不改变筛选条件', () => {
    const before = JSON.stringify(rec.data.dateRange);
    rec.setData({ pickerYear: 0 });
    rec.onDatePickerConfirm();
    assert.strictEqual(JSON.stringify(rec.data.dateRange), before);
  });

  await test('openDatePicker 聚焦到已选日期', () => {
    rec.setData({ dateRange: { start: '2026-09-01', end: '2026-09-01' } });
    rec.openDatePicker();
    assert.strictEqual(rec.data.datePickerVisible, true);
    assert.strictEqual(rec.data.datePickerPreview, '2026-09-01');
  });

  console.log('\n[6] 后台管理端日期工具（date-utils.js）');

  // backend/package.json 声明了 "type": "module"，.js 会被当成 ESM，
  // 无法直接 require；这里以源码求值的方式加载（该文件只做函数声明并挂 window）。
  const fs = require('fs');
  const dateUtilsCode = fs.readFileSync(path.join(ROOT_ADMIN, 'js/date-utils.js'), 'utf8');
  const dateUtils = new Function('window', dateUtilsCode + '\nreturn { getLocalDateStr: window.getLocalDateStr, validateDateRange: window.validateDateRange };')(global);

  await test('getLocalDateStr 返回本地日期串而非 UTC 日', () => {
    const d = new Date();
    const expect = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    assert.strictEqual(dateUtils.getLocalDateStr(), expect);
    assert.strictEqual(dateUtils.getLocalDateStr(0, d), expect);
  });

  await test('getLocalDateStr 支持偏移', () => {
    const d = new Date(2026, 8, 11);
    assert.strictEqual(dateUtils.getLocalDateStr(1, d), '2026-09-12');
    assert.strictEqual(dateUtils.getLocalDateStr(-7, d), '2026-09-04');
  });

  await test('validateDateRange 拦截倒置、缺失与超长区间', () => {
    assert.ok(dateUtils.validateDateRange('2026-09-10', '2026-09-01'), '倒置应报错');
    assert.ok(dateUtils.validateDateRange('', '2026-09-01'), '缺失应报错');
    assert.ok(dateUtils.validateDateRange('2026-01-01', '2026-12-31', 100), '超长应报错');
    assert.strictEqual(dateUtils.validateDateRange('2026-09-01', '2026-09-10'), null);
  });

  console.log('\n[7] 重置密码页 + API 错误透传（2026-09-12 用户反馈）');

  await test('API 4xx 时透传后端 message，不再只报「HTTP错误: 400」', async () => {
    // 后端场景：AuthController::resetPassword 原密码错误 → error('原密码错误', 400)。
    // 此前拦截器兜底分支把响应体丢了，用户只能看到「HTTP错误: 400」无从下手。
    const original = global.wx.request;
    global.wx.request = (o) => setImmediate(() => o.success({
      statusCode: 400,
      data: { code: 400, message: '原密码错误' },
    }));
    try {
      const apiPath = path.join(ROOT, 'utils/api.js');
      delete require.cache[require.resolve(apiPath)];
      const { ownerApi } = require(apiPath);
      await assert.rejects(
        () => ownerApi.resetPassword({ old_password: 'wrong123', new_password: 'abc12345' }),
        (err) => err.message === '原密码错误'
      );
    } finally {
      global.wx.request = original;
    }
  });

  await test('后端无 message（非 JSON 信封）时兜底为「操作失败（状态码）」', async () => {
    const original = global.wx.request;
    global.wx.request = (o) => setImmediate(() => o.success({
      statusCode: 500,
      data: 'Internal Server Error',
    }));
    try {
      const apiPath = path.join(ROOT, 'utils/api.js');
      delete require.cache[require.resolve(apiPath)];
      const { ownerApi } = require(apiPath);
      await assert.rejects(
        () => ownerApi.resetPassword({ old_password: 'x', new_password: 'y' }),
        (err) => /操作失败（500）/.test(err.message)
      );
    } finally {
      global.wx.request = original;
    }
  });

  await test('[重置密码] 三个密码框都有明文切换（眼睛），事件名必须是 click-icon', () => {
    const w = fs.readFileSync(path.join(ROOT, 'pages/reset-password/reset-password.wxml'), 'utf8');
    assert.ok(w.includes('bind:click-icon="onToggleOld"'), '原密码框缺明文切换');
    assert.ok(w.includes('bind:click-icon="onToggleNew"'), '新密码框缺明文切换');
    assert.ok(w.includes('bind:click-icon="onToggleConfirm"'), '确认密码框缺明文切换');
    assert.ok(
      !w.includes('right-icon-click'),
      'Vant Weapp field 没有 right-icon-click 事件（那是 Vue 版 API），点了永远没反应，必须用 click-icon'
    );
    assert.strictEqual((w.match(/closed-eye/g) || []).length, 3, '三个输入框默认应为掩码态');
  });

  await test('[重置密码] 点眼睛在明文/掩码间切换', () => {
    const p = loadPage('pages/reset-password/reset-password.js');
    assert.strictEqual(p.data.showOld, false, '默认掩码');
    p.onToggleOld();
    assert.strictEqual(p.data.showOld, true, '点原密码眼睛应切明文');
    p.onToggleNew();
    assert.strictEqual(p.data.showNew, true);
    p.onToggleConfirm();
    assert.strictEqual(p.data.showConfirm, true);
    p.onToggleOld();
    assert.strictEqual(p.data.showOld, false, '再点应切回掩码');
  });

  await test('全站 van-button 无 type="primary"（Vant Weapp 的 primary 是绿色，蓝色必须 info）', () => {
    const pages = [
      'pages/idle-report/idle-report.wxml',
      'pages/report/report.wxml',
      'pages/reset-password/reset-password.wxml',
      'pages/user/index.wxml',
    ];
    pages.forEach((rel) => {
      const w = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(!w.includes('type="primary"'), rel + ' 残留 type="primary"（绿色），应改 type="info"');
    });
  });

  await test('HTTP 401 清登录态并自动跳转登录页（不再停在半登录状态）', async () => {
    // 场景：重置密码成功后后端已删 token，旧页面继续发请求全部 401。
    // 此前拦截器只报错不跳转，用户卡在半登录界面找不到重新登录入口（2026-09-12 实锤）。
    const original = global.wx.request;
    relaunches = [];
    global.wx.request = (o) => setImmediate(() => o.success({
      statusCode: 401,
      data: { code: 401, message: '未登录或登录已过期' },
    }));
    try {
      const apiPath = path.join(ROOT, 'utils/api.js');
      delete require.cache[require.resolve(apiPath)];
      const { loginApi } = require(apiPath);
      await assert.rejects(
        () => loginApi.getUserInfo(),
        (err) => err.message.includes('登录已过期')
      );
      assert.ok(
        relaunches.includes('/pages/login/login'),
        '401 必须自动 reLaunch 到登录页，实际: ' + JSON.stringify(relaunches)
      );
    } finally {
      global.wx.request = original;
    }
  });

  await test('silent 模式 401 只报错不跳转（登录页自动检查不被劫持）', async () => {
    const original = global.wx.request;
    relaunches = [];
    global.wx.request = (o) => setImmediate(() => o.success({
      statusCode: 401,
      data: { code: 401, message: '未登录或登录已过期' },
    }));
    try {
      const apiPath = path.join(ROOT, 'utils/api.js');
      delete require.cache[require.resolve(apiPath)];
      const { loginApi } = require(apiPath);
      await assert.rejects(() => loginApi.getUserInfo({ silent: true }));
      assert.strictEqual(relaunches.length, 0, 'silent 模式不得触发跳转');
    } finally {
      global.wx.request = original;
    }
  });

  await test('登录接口自身 401（密码错误）不触发跳登录页', async () => {
    const original = global.wx.request;
    relaunches = [];
    global.wx.request = (o) => setImmediate(() => o.success({
      statusCode: 401,
      data: { code: 401, message: '用户名或密码错误' },
    }));
    try {
      const apiPath = path.join(ROOT, 'utils/api.js');
      delete require.cache[require.resolve(apiPath)];
      const { loginApi } = require(apiPath);
      await assert.rejects(
        () => loginApi.customerLogin({ phone: 'x', password: 'y' }),
        (err) => err.message === '用户名或密码错误'
      );
      assert.strictEqual(relaunches.length, 0, '登录页上的密码错误不得再跳登录页');
    } finally {
      global.wx.request = original;
    }
  });

  await test('[重置密码] 成功后 reLaunch 登录页而非 navigateBack', () => {
    const js = fs.readFileSync(path.join(ROOT, 'pages/reset-password/reset-password.js'), 'utf8');
    assert.ok(
      js.includes("wx.reLaunch({ url: '/pages/login/login' })"),
      '重置成功必须 reLaunch 登录页：navigateBack 会回到 token 已失效的旧页面'
    );
    // wx.navigateBack() 只允许出现在 goBack（顶部返回箭头）里，
    // 成功后的跳转必须是 reLaunch
    const goBackIdx = js.indexOf('goBack()');
    assert.ok(goBackIdx > -1, 'goBack 方法必须在');
    const total = (js.match(/wx\.navigateBack\(\)/g) || []).length;
    const inGoBack = js.slice(goBackIdx).split('wx.navigateBack()').length - 1;
    assert.strictEqual(total, inGoBack, 'navigateBack 只允许出现在 goBack 返回箭头里，成功路径必须 reLaunch');
  });

  // ---------------- 汇总 ----------------
  console.log('\n' + '='.repeat(56));
  if (failures.length) {
    console.log(`FAILED: ${failures.length} 项未通过 / 共 ${passed + failures.length} 项`);
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
  console.log(`ALL PASS: ${passed} 项全部通过`);
  process.exit(0);
}

main().catch((e) => {
  console.error('测试运行异常:', e);
  process.exit(1);
});
