/**
 * 闲置上报页：日期弹层工具栏 + 快捷按钮 契约测试
 *
 * 用法：node ops-tests/miniprogram/test_idle_report_toolbar.js
 *
 * 背景（2026-09-11 用户真机反馈）：
 *   1. 「快速选择明天、后天按钮不好使」
 *   2. 「没有确认的选项，选择时间后没有按钮确认」
 *
 * 本测试把这两条从「主观感受」变成可判定的契约：
 *   A. 行为层：快捷按钮点击后，字段是否真的被写入、canSubmit 是否刷新、
 *              以及「点了明天再点后天」这种连续点击是否稳定。
 *   B. 静态层：WXML 里 van-datetime-picker 的工具栏相关属性是否显式声明，
 *              app.wxss 里 .date-picker-popup 是否给 .van-picker__toolbar 兜底高度。
 */

const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');
const IDLE = path.join(ROOT, 'pages/idle-report');

// ---------------- 桩件 ----------------
let toasts = [];

global.wx = {
  showToast: (o) => toasts.push({ title: o.title, icon: o.icon }),
  hideToast: () => {},
  showLoading: () => {},
  hideLoading: () => {},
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

function loadPage(rel) {
  const full = path.join(ROOT, rel);
  capturedPage = null;
  delete require.cache[require.resolve(full)];
  require(full);
  assert.ok(capturedPage, 'Page() 未被调用: ' + rel);
  return instantiate(capturedPage);
}

/** 模拟点击某个快捷胶囊：WXML 的 data-* 全会以字符串形式进入 dataset */
function tapChip(page, field, date) {
  return page.onQuickPickDate({ currentTarget: { dataset: { field, date } } });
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

async function main() {
  const D = require(path.join(ROOT, 'utils/date.js'));
  const wxml = fs.readFileSync(path.join(IDLE, 'idle-report.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8');

  console.log('\n[A] 快捷按钮行为（对应反馈 1：明天/后天不好使）');

  await test('点「明天」写入起始日期，标签日期与工具函数一致', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    const chip = p.data.quickStarts.find((c) => c.label.startsWith('明天'));
    assert.ok(chip, '快捷项里必须有「明天」');
    tapChip(p, 'start_date', chip.date);
    assert.strictEqual(p.data.startDate, chip.date, 'startDate 应被写入');
    assert.strictEqual(chip.date, D.tsToYmd(D.todayPlus(1)), '「明天」应等于今天+1');
  });

  await test('点「后天」写入起始日期，且等于今天+2', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    const chip = p.data.quickStarts.find((c) => c.label.startsWith('后天'));
    assert.ok(chip, '快捷项里必须有「后天」');
    tapChip(p, 'start_date', chip.date);
    assert.strictEqual(p.data.startDate, chip.date);
    assert.strictEqual(chip.date, D.tsToYmd(D.todayPlus(2)), '「后天」应等于今天+2');
  });

  await test('连点：明天 → 后天 → 今天，每次都覆盖而不是叠加', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    const pick = (kw) => p.data.quickStarts.find((c) => c.label.startsWith(kw)).date;
    tapChip(p, 'start_date', pick('明天'));
    tapChip(p, 'start_date', pick('后天'));
    tapChip(p, 'start_date', pick('今天'));
    assert.strictEqual(p.data.startDate, D.tsToYmd(D.startOfToday()), '最后一次点击应生效');
  });

  await test('点快捷按钮会刷新 canSubmit（不是只改日期不改按钮态）', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.setData({ spaceId: 'A-001' });
    p.updateCanSubmit();
    assert.strictEqual(p.data.canSubmit, false, '仅有车位时不可提交');
    const chip = p.data.quickStarts.find((c) => c.label.startsWith('明天'));
    tapChip(p, 'start_date', chip.date);
    const endChip = p.data.quickEnds.find((c) => c.label.startsWith('一周后'));
    tapChip(p, 'end_date', endChip.date);
    assert.strictEqual(p.data.canSubmit, true, '日期齐了按钮应可点');
  });

  await test('起始日期变化后，早于它的结束日期被顶到起始日期', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    tapChip(p, 'end_date', D.tsToYmd(D.todayPlus(3)));
    assert.strictEqual(p.data.endDate, D.tsToYmd(D.todayPlus(3)));
    tapChip(p, 'start_date', D.tsToYmd(D.todayPlus(7)));
    assert.strictEqual(p.data.endDate, D.tsToYmd(D.todayPlus(7)), '结束日期不得早于起始');
  });

  await test('选中态比较用的是纯日期串（WXML 的 === 能对上）', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.data.quickStarts.forEach((c) => {
      assert.strictEqual(typeof c.date, 'string', 'chip.date 必须是字符串，否则 === 永远不成立');
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(c.date), 'chip.date 必须是 YYYY-MM-DD：' + c.date);
      assert.strictEqual(typeof c.label, 'string');
    });
  });

  await test('缺 field 或 date 时点击不抛异常、不改数据', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.setData({ startDate: '2026-09-20' });
    toasts = [];
    p.onQuickPickDate({ currentTarget: { dataset: {} } });
    p.onQuickPickDate({ currentTarget: { dataset: { field: 'start_date' } } });
    assert.strictEqual(p.data.startDate, '2026-09-20', '无效点击不应改动数据');
    assert.strictEqual(toasts.length, 0, '无效点击不应弹提示');
  });

  await test('点快捷按钮有可见反馈（否则用户以为没反应）', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    toasts = [];
    const chip = p.data.quickStarts.find((c) => c.label.startsWith('明天'));
    tapChip(p, 'start_date', chip.date);
    assert.ok(toasts.length > 0, '快捷按钮必须给出可见反馈');
    assert.ok(toasts[0].title.includes(chip.date), '提示应包含实际写入的日期：' + JSON.stringify(toasts));
  });

  await test('快捷胶囊带按下态（hover-class）', () => {
    const w = fs.readFileSync(path.join(IDLE, 'idle-report.wxml'), 'utf8');
    const chipTags = w.match(/<view[\s\S]*?quick-chip[\s\S]*?>/g) || [];
    assert.ok(chipTags.length >= 2, '应找到两处胶囊渲染');
    chipTags.forEach((t) => {
      assert.ok(/hover-class="quick-chip--hover"/.test(t), '胶囊缺少 hover-class：' + t.slice(0, 80));
    });
    const wx = fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8');
    assert.ok(/\.quick-chip--hover\s*\{/.test(wx), 'app.wxss 必须定义 .quick-chip--hover');
  });

  console.log('\n[B] 自建工具栏契约（对应反馈 2：没有确认按钮）');

  const PAGES = [
    { name: '闲置上报', dir: 'pages/idle-report', file: 'idle-report.wxml', flag: 'showDatePicker' },
    { name: '巡检记录', dir: 'pages/records', file: 'records.wxml', flag: 'datePickerVisible' },
    { name: '车主端', dir: 'pages/user', file: 'index.wxml', flag: 'showLeaveDatePicker' },
  ];

  for (const pg of PAGES) {
    const w = fs.readFileSync(path.join(ROOT, pg.dir, pg.file), 'utf8');

    await test(`[${pg.name}] 弹层内是页面自建的 .dp-toolbar，不依赖组件内部节点`, () => {
      assert.ok(/class="dp-toolbar"/.test(w), '必须有页面自建工具栏节点');
      assert.ok(/>\s*取消\s*</.test(w), '工具栏必须有「取消」');
      assert.ok(/>\s*确定\s*</.test(w), '工具栏必须有「确定」');
    });

    await test(`[${pg.name}] 用原生 picker-view 自建三列，不再依赖 Vant datetime-picker`, () => {
      assert.ok(/<picker-view/.test(w), '必须用原生 <picker-view> 画日期列');
      assert.ok(
        !/van-datetime-picker/.test(w),
        '不得再使用 van-datetime-picker（依赖构建产物，真机渲染不稳）'
      );
      assert.ok(/bind:change="\w+"/.test(w), '必须有 bind:change 接收滚动值');
    });
  }

  await test('app.wxss 给 .dp-toolbar 确定高度（页面自有样式，必然生效）', () => {
    const m = wxss.match(/\.dp-toolbar\s*\{([^}]*)\}/);
    assert.ok(m, '未找到 .dp-toolbar 规则');
    assert.ok(/height:\s*\d+rpx/.test(m[1]), '必须是确定的 rpx 高度：' + m[1]);
    assert.ok(/display:\s*flex/.test(m[1]), '需要 flex 保证文字垂直居中');
  });

  // —— 车主端「车位闲置申报」弹窗契约（反馈 2/3 的真正主战场） ——
  const userWxml = fs.readFileSync(path.join(ROOT, 'pages/user', 'index.wxml'), 'utf8');
  const userWxss = fs.readFileSync(path.join(ROOT, 'pages/user', 'index.wxss'), 'utf8');

  await test('[车主端] 申报弹窗结构：表单区 scroll-view 滚动，提交按钮常驻滚动区外', () => {
    const m = userWxss.match(/\.leave-popup-content\s*\{([^}]*)\}/);
    assert.ok(m, '未找到 .leave-popup-content 规则');
    assert.ok(/height:\s*\d+vh/.test(m[1]), '内容区应限高：' + m[1]);
    assert.ok(/flex-direction:\s*column/.test(m[1]), '应为纵向 flex 布局');
    assert.ok(/<scroll-view[^>]*scroll-y/.test(userWxml), '表单区必须用 scroll-view 滚动（view 的 overflow-y 真机不稳，按钮会藏进滚动区深处）');
    assert.ok(userWxml.indexOf('leave-popup-footer') > userWxml.indexOf('</scroll-view>'), '底部按钮必须在滚动区外（常驻可见，不再依赖用户想到去滚动）');
  });

  await test('[车主端] 申报弹窗自带头部说明与「提交申报」按钮', () => {
    assert.ok(userWxml.includes('车位闲置申报'), '弹窗标题必须在');
    assert.ok(/提交申报/.test(userWxml), '提交入口必须显式存在');
  });

  await test('[车主端] 快捷胶囊用 bindtap（view 没有 click 事件，bind:click 不触发）', () => {
    assert.ok(userWxml.includes('bindtap="onQuickPickLeaveDate"'), '快捷胶囊必须 bindtap');
    assert.ok(!userWxml.includes('bind:click="onQuickPickLeaveDate"'), 'view 不响应 bind:click，点了就是没反应');
  });

  await test('[车主端] 申报弹窗与日期弹层都锁背后页面（page-lock 双开关）', () => {
    const m = userWxml.match(/class="owner-container[^"]*"/);
    assert.ok(m, '未找到根节点 class');
    assert.ok(m[0].includes('showLeaveDialog'), '申报弹窗打开时也必须锁页面');
    assert.ok(m[0].includes('showLeaveDatePicker'), '日期弹层打开时必须锁页面');
  });

  console.log('\n[C] 确定按钮行为（选完能写回表单）');

  await test('打开弹层时预览串等于聚焦日，三列已构造', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.onPickDate({ currentTarget: { dataset: { field: 'start_date' } } });
    assert.strictEqual(p.data.showDatePicker, true);
    assert.ok(p.data.pickerYears.length > 0, '年列必须已构造');
    assert.ok(p.data.pickerMonths.length > 0, '月列必须已构造');
    assert.ok(p.data.pickerDays.length > 0, '日列必须已构造');
    assert.strictEqual(p.data.pickerPreview, D.tsToYmd(D.startOfToday()), '未选过应聚焦今天');
  });

  await test('滚动/点选只更新预览与选中态，不写表单', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.onPickDate({ currentTarget: { dataset: { field: 'start_date' } } });
    const dayIdx = p.data.pickerDays.length - 1;
    const monthIdx = p.data.pickerMonths.indexOf(p.data.pickerMonth);
    const yearIdx = p.data.pickerYears.indexOf(p.data.pickerYear);
    const newDay = p.data.pickerDays[dayIdx];
    p.onPickerViewChange({ detail: { value: [yearIdx, monthIdx, dayIdx] } });
    assert.strictEqual(p.data.pickerDay, newDay, '选中日应更新');
    assert.ok(p.data.pickerPreview.endsWith('-' + D.pad2(newDay)), '预览应跟着变');
    assert.strictEqual(p.data.startDate, '', '未点确定前不得写表单');
  });

  await test('点确定后写入表单并关闭弹层', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.onPickDate({ currentTarget: { dataset: { field: 'start_date' } } });
    const dayIdx = p.data.pickerDays.length - 1;
    const monthIdx = p.data.pickerMonths.indexOf(p.data.pickerMonth);
    const yearIdx = p.data.pickerYears.indexOf(p.data.pickerYear);
    const finalDay = p.data.pickerDays[dayIdx];
    const finalY = p.data.pickerYear;
    const finalM = p.data.pickerMonth;
    p.onPickerViewChange({ detail: { value: [yearIdx, monthIdx, dayIdx] } });
    p.onPickerConfirm();
    assert.strictEqual(p.data.startDate, `${finalY}-${D.pad2(finalM)}-${D.pad2(finalDay)}`, '确定后应写回表单');
    assert.strictEqual(p.data.showDatePicker, false, '确定后应关闭弹层');
  });

  await test('不滑动直接点确定，用打开时的聚焦日兜底', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.onPickDate({ currentTarget: { dataset: { field: 'end_date' } } });
    // 不调用 onPickerViewChange，pickerYear/Month/Day 仍是聚焦日
    p.onPickerConfirm();
    assert.strictEqual(p.data.endDate, D.tsToYmd(D.startOfToday()), '应退回聚焦日而不是空值');
  });

  await test('点取消关闭弹层且不写表单', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    p.onLoad();
    p.onPickDate({ currentTarget: { dataset: { field: 'start_date' } } });
    const dayIdx = p.data.pickerDays.length - 1;
    const monthIdx = p.data.pickerMonths.indexOf(p.data.pickerMonth);
    const yearIdx = p.data.pickerYears.indexOf(p.data.pickerYear);
    p.onPickerViewChange({ detail: { value: [yearIdx, monthIdx, dayIdx] } });
    p.onCloseDatePicker();
    assert.strictEqual(p.data.showDatePicker, false);
    assert.strictEqual(p.data.startDate, '', '取消不得写表单');
  });

  await test('noop 存在（catch:touchmove 必须有接收方）', () => {
    const p = loadPage('pages/idle-report/idle-report.js');
    assert.strictEqual(typeof p.noop, 'function', '页面必须定义 noop');
    p.noop();
  });

  console.log('\n[D] 滚动穿透（对应反馈 3：弹层打开后背后的页面还在滚）');

  for (const pg of PAGES) {
    const w = fs.readFileSync(path.join(ROOT, pg.dir, pg.file), 'utf8');

    await test(`[${pg.name}] 弹层内容节点拦 touchmove`, () => {
      assert.ok(
        /class="dp-shell"\s+catch:touchmove="noop"/.test(w),
        '必须在弹层内容上 catch:touchmove（Vant 只在 overlay 上拦，弹层与 overlay 是兄弟节点）'
      );
    });

    await test(`[${pg.name}] 根节点在弹层打开时加滚动锁`, () => {
      // 找到含 page-lock 的根节点 class 表达式，确认它由该页弹层开关驱动
      // （车主端是 showLeaveDialog || showLeaveDatePicker 组合条件，不能只认单旗标字面量）
      const m = w.match(/class="[^"]*page-lock[^"]*"/);
      assert.ok(m, '根节点必须含 page-lock 条件类');
      assert.ok(m[0].includes(pg.flag), 'page-lock 必须由 ' + pg.flag + ' 驱动');
    });

    await test(`[${pg.name}] van-popup 显式 lock-scroll`, () => {
      assert.ok(/lock-scroll="\{\{true\}\}"/.test(w), '必须显式 lock-scroll="{{true}}"');
    });
  }

  await test('custom-tab-bar 层级必须低于 Vant 弹层（默认 100），否则弹窗底部按钮被 tabbar 盖住', () => {
    const css = fs.readFileSync(path.join(ROOT, 'custom-tab-bar', 'index.wxss'), 'utf8');
    const m = css.match(/\.custom-tab-bar\s*\{[^}]*?z-index:\s*(\d+)/);
    assert.ok(m, '未找到 .custom-tab-bar 的 z-index');
    const z = Number(m[1]);
    assert.ok(
      z < 100,
      `tabbar z-index=${z} 必须 < 100（Vant popup 默认 100）：` +
      '此前 999 把底部弹窗最后 120rpx（正是「取消/提交申报」的位置）整个盖住，' +
      '且遮罩罩不住它（tabbar 依然高亮），用户眼里就是「没有提交按钮」（2026-09-11 实锤）'
    );
  });

  await test('app.wxss 定义 .page-lock（定高 + 裁剪 + border-box，容器自身 padding 不许撑破视口）', () => {
    const m = wxss.match(/\.page-lock\s*\{([^}]*)\}/);
    assert.ok(m, '未找到 .page-lock 规则');
    assert.ok(/height:\s*100vh/.test(m[1]), '应定高 100vh：' + m[1]);
    assert.ok(/overflow:\s*hidden/.test(m[1]), '应 overflow:hidden：' + m[1]);
    assert.ok(
      /box-sizing:\s*border-box/.test(m[1]),
      '必须 border-box：车主端容器带 padding-bottom:160rpx，content-box 会把页面撑到 100vh+80px，锁了照样能滚 80px（2026-09-11 真机实锤）'
    );
  });

  console.log('\n[E] tabbar 隐藏终极契约（弹窗打开时整个隐藏 tabbar，不依赖 z-index 层级）');

  const tabJs = fs.readFileSync(path.join(ROOT, 'custom-tab-bar', 'index.js'), 'utf8');
  const tabWxml = fs.readFileSync(path.join(ROOT, 'custom-tab-bar', 'index.wxml'), 'utf8');
  const tabWxss = fs.readFileSync(path.join(ROOT, 'custom-tab-bar', 'index.wxss'), 'utf8');
  const userJs = fs.readFileSync(path.join(ROOT, 'pages/user', 'index.js'), 'utf8');

  await test('custom-tab-bar 组件支持 hidden 开关（data 初始位 + class 条件绑定 + display:none）', () => {
    assert.ok(/hidden:\s*false/.test(tabJs), '组件 data 必须有 hidden: false 初始位');
    assert.ok(
      /class="custom-tab-bar\s+\{\{hidden \? 'custom-tab-bar--hidden' : ''\}\}"/.test(tabWxml),
      'wxml 根节点必须条件绑定 custom-tab-bar--hidden 类'
    );
    const m = tabWxss.match(/\.custom-tab-bar--hidden\s*\{([^}]*)\}/);
    assert.ok(m, 'wxss 必须定义 .custom-tab-bar--hidden');
    assert.ok(/display:\s*none/.test(m[1]), '必须是 display:none（真隐藏，不靠层级关系取胜）');
  });

  await test('[车主端] syncLeaveTabBar 行为：弹窗开 → tabbar 隐藏，全关 → 恢复', () => {
    const p = loadPage('pages/user/index.js');
    const fakeBar = { setData(patch) { Object.assign(this.last, patch); }, last: {} };
    p.getTabBar = () => fakeBar;
    assert.strictEqual(typeof p.syncLeaveTabBar, 'function', '页面必须定义 syncLeaveTabBar');
    p.syncLeaveTabBar();
    assert.strictEqual(fakeBar.last.hidden, false, '初始状态（无弹层）tabbar 必须可见');
    p.setData({ showLeaveDialog: true });
    p.syncLeaveTabBar();
    assert.strictEqual(fakeBar.last.hidden, true, '申报弹窗打开时 tabbar 必须隐藏');
    p.setData({ showLeaveDatePicker: true });
    p.syncLeaveTabBar();
    assert.strictEqual(fakeBar.last.hidden, true, '日期弹层打开时也必须隐藏');
    p.setData({ showLeaveDialog: false, showLeaveDatePicker: false });
    p.syncLeaveTabBar();
    assert.strictEqual(fakeBar.last.hidden, false, '全部关闭后 tabbar 必须恢复可见');
  });

  await test('[车主端] 弹层开合全链路自动同步 tabbar（onShowLeave/选日期/关弹层各环节）', () => {
    const p = loadPage('pages/user/index.js');
    const fakeBar = { setData(patch) { Object.assign(this.last, patch); }, last: {} };
    p.getTabBar = () => fakeBar;
    p.setData({ leases: [{ lease_id: 1, space_id: 2, area: 'A区', space_no: '001' }] });
    p.onShowLeave({ currentTarget: { dataset: { index: 0 } } });
    assert.strictEqual(fakeBar.last.hidden, true, '打开申报弹窗应自动隐藏 tabbar');
    p.onPickLeaveDate({ currentTarget: { dataset: { field: 'start_date' } } });
    assert.strictEqual(fakeBar.last.hidden, true, '打开日期弹层应保持隐藏');
    p.onCloseLeaveDatePicker();
    assert.strictEqual(fakeBar.last.hidden, true, '日期弹层关了但主弹窗还开着，tabbar 应保持隐藏');
    p.onCloseLeaveDialog();
    assert.strictEqual(fakeBar.last.hidden, false, '主弹窗关闭后 tabbar 应恢复');
  });

  await test('[车主端] syncLeaveTabBar 调用点齐全（定义 + 至少 6 个弹层开合处）', () => {
    const calls = (userJs.match(/syncLeaveTabBar\(/g) || []).length;
    // 1 处定义 + onShowLeave/onCloseLeaveDialog/onPickLeaveDate/onCloseLeaveDatePicker/onLeavePickerConfirm/onSubmitLeave = 7
    assert.ok(
      calls >= 7,
      `syncLeaveTabBar 应出现至少 7 次（1 定义 + 6 调用），实际 ${calls} 次`
    );
  });

  console.log('\n[F] 页面平铺布局（2026-09-13 用户要求：去说明卡片、去卡片包裹、内容铺满）');

  const idleWxml = fs.readFileSync(path.join(IDLE, 'idle-report.wxml'), 'utf8');
  const idleWxss = fs.readFileSync(path.join(IDLE, 'idle-report.wxss'), 'utf8');
  const pageRule = (sel) => (idleWxss.match(new RegExp(sel.replace(/\./g, '\\.') + '\\s*\\{([^}]*)\\}')) || [])[1] || '';

  await test('「上报说明」卡片已整体移除（模板与样式零残留）', () => {
    assert.ok(!idleWxml.includes('上报说明'), '说明卡片仍在模板里');
    assert.ok(!idleWxml.includes('tip-text'), 'tip-text 仍被引用');
    assert.ok(!/\.tip-text\s*\{/.test(idleWxss), '.tip-text 样式未删除');
    assert.ok(!/\.section-title\s*\{/.test(idleWxss), '.section-title 样式未删除');
  });

  await test('表单区平铺铺满：无卡片圆角 / 投影 / 外边距', () => {
    assert.ok(!/\.card\s*\{/.test(idleWxss), '.card 规则仍存在（页面不应再有卡片包裹）');
    assert.ok(!idleWxml.includes('class="card"'), '模板仍引用 card 类');
    const panel = pageRule('.form-panel');
    assert.ok(panel, '缺少 .form-panel 规则');
    ['border-radius', 'box-shadow', 'margin'].forEach((prop) => {
      assert.ok(!new RegExp(prop + '\\s*:').test(panel), '.form-panel 不应声明 ' + prop);
    });
  });

  await test('背景与首页一致：#f5f5f5，且从页面边缘无缝平铺（无白底带 / 分隔线 / 自有底色）', () => {
    const container = pageRule('.container');
    assert.ok(/background:\s*#f5f5f5/i.test(container), '页面底色应为 #f5f5f5（与首页一致）：' + container.trim());
    const navWrap = pageRule('.nav-fixed-wrap');
    assert.ok(/background:\s*#f5f5f5/i.test(navWrap), '页面级必须覆盖全局导航白底为 #f5f5f5');
    const nav = pageRule('.custom-nav');
    const bb = nav.match(/border-bottom\s*:\s*([^;}]+)/);
    assert.ok(!bb || /none/i.test(bb[1]), '导航底部分隔线应删除' + (bb ? '：' + bb[1] : ''));
    assert.ok(!/background:\s*#fff/i.test(nav), '导航不应自带白底');
    const panel = pageRule('.form-panel');
    assert.ok(/background:\s*transparent/i.test(panel), '表单区应透明（用页面底色平铺，不留白色内块）');
  });

  await test('快捷日期 Toast 单行显示：短标签 + 完整日期，不再折行', () => {
    const js = fs.readFileSync(path.join(IDLE, 'idle-report.js'), 'utf8');
    assert.ok(/已选\$\{label\} \$\{date\}/.test(js), 'Toast 模板应为一行的「已选XX 日期」');
    assert.ok(!/已选\$\{label\}：\$\{date\}/.test(js), '旧的「已选起始日期：…」长文案仍会折行');
    assert.ok(/'起始'\s*:\s*'结束'/.test(js), '标签应使用短词「起始 / 结束」，不应带「日期」后缀');
  });

  await test('输入框圆角统一：5 个输入元素挂 input-round，基准 16rpx（与车主端首页一致）', () => {
    assert.strictEqual((idleWxml.match(/custom-class="input-round"/g) || []).length, 5,
      'input-round 应恰好覆盖 3 个选择器 cell + 2 个文本 field');
    const r = pageRule('.input-round');
    assert.ok(/border-radius:\s*16rpx/.test(r), '圆角应为 16rpx（首页基线）：' + r.trim());
    assert.ok(/overflow:\s*hidden/.test(r), '需要 overflow:hidden 裁掉内部直角');
  });

  await test('空状态图标水平居中：van-empty 宿主节点在 app.wxss 拉满宽度', () => {
    const app = fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8');
    const m = app.match(/van-empty\s*\{([^}]*)\}/);
    assert.ok(m, 'app.wxss 缺少 van-empty 宿主规则');
    assert.ok(/display:\s*block/.test(m[1]) && /width:\s*100%/.test(m[1]),
      '宿主必须 block + width:100%，否则空状态图标整体偏左');
  });

  await test('进入页面即直接展示报告内容（onLoad 自动加载车位，无前置点击）', () => {
    const js = fs.readFileSync(path.join(IDLE, 'idle-report.js'), 'utf8');
    const onLoad = js.slice(js.indexOf('onLoad('), js.indexOf('onLoad(') + 400);
    assert.ok(/loadSpaces\(\)/.test(onLoad), 'onLoad 未自动调用 loadSpaces');
    assert.ok(!/showModal|confirm/.test(onLoad), 'onLoad 不应有前置弹窗/确认');
  });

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
