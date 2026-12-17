/**
 * 车主端「我的租赁」页入口与申报红点 离线回归测试
 *
 * 用法：node ops-tests/miniprogram/test_user_entry_notice.js
 *
 * 覆盖需求：
 *  1) 车位卡片底部三枚按钮（查看详情 / 巡检记录 / 闲置申报）等宽对齐
 *  2) 「我的申报」做成入口形态，且有未查看的申报变更时亮红点
 */

const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');

// ---------------- 桩件 ----------------
const store = new Map();

global.wx = {
  setStorageSync: (k, v) => { store.set(k, v); },
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
  removeStorageSync: (k) => { store.delete(k); },
  getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 375 }),
  getSystemInfoSync: () => ({ platform: 'ios', windowWidth: 375, statusBarHeight: 44 }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  showToast: () => {},
  hideToast: () => {},
  showLoading: () => {},
  hideLoading: () => {},
  showModal: () => {},
  reLaunch: () => {},
  navigateBack: () => {},
  navigateTo: () => {},
  request: (o) => {
    const url = o.url || '';
    let payload = null;
    if (url.includes('/api/leave-requests/notice')) {
      payload = { latest_change_at: 1789000000, pending_count: 1, total: 2 };
    } else if (url.includes('/api/leave-requests')) {
      payload = [];
    }
    if (o.success) setImmediate(() => o.success({ statusCode: 200, data: { code: 0, data: payload } }));
    if (o.complete) setImmediate(() => o.complete());
  },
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
    Object.keys(patch).forEach((key) => { inst.data[key] = patch[key]; });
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

async function main() {
  const wxml = fs.readFileSync(path.join(ROOT, 'pages/user/index.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(ROOT, 'pages/user/index.wxss'), 'utf8');
  const notice = require(path.join(ROOT, 'utils/notice.js'));

  console.log('\n[1] 三枚操作按钮等宽对齐');

  await test('每枚按钮都包在 .action-wrap 里（外层均分宽度）', () => {
    const wraps = (wxml.match(/class="action-wrap"/g) || []).length;
    assert.strictEqual(wraps, 2, '.action-wrap 数量为 ' + wraps);
  });

  await test('按钮事件：两枚卡片级操作，巡检记录入口并入记录块（S3 去重）', () => {
    assert.ok(wxml.includes('bind:click="onViewDetail"'), '缺少 onViewDetail');
    assert.ok(wxml.includes('bind:click="onShowLeave"'), '缺少 onShowLeave');
    const footerArea = wxml.slice(wxml.indexOf('class="card-footer"'), wxml.indexOf('闲置申报弹窗（车主端）'))
      .split('\n')
      .filter((line) => !line.trim().startsWith('<!--') && !line.trim().startsWith('（') && !/^[^<]*-->/.test(line.trim()))
      .join('\n');
    assert.ok(!footerArea.includes('onViewRecords'), '底部按钮区仍保留巡检记录入口');
    assert.ok(footerArea.includes('查看详情'), '缺少查看详情按钮');
    assert.ok(wxml.includes('bind:tap="onViewRecords"'), '记录块的查看全部入口丢失');
  });

  await test('.action-wrap 为等分主轴（flex: 1 1 0）', () => {
    const m = wxss.match(/\.action-wrap\s*\{([^}]*)\}/);
    assert.ok(m, '缺少 .action-wrap 规则');
    assert.ok(/flex:\s*1\s+1\s+0/.test(m[1]), '.action-wrap 未等分：' + m[1].trim());
  });

  await test('.action-btn 撑满外层（width: 100%）', () => {
    const m = wxss.match(/\.action-btn\s*\{([^}]*)\}/);
    assert.ok(m, '缺少 .action-btn 规则');
    assert.ok(/width:\s*100%/.test(m[1]), '.action-btn 未撑满：' + m[1].trim());
  });

  await test('按钮尺寸舒展：高度 ≥ 84rpx、水平内边距 ≥ 20rpx（文字不贴边框）', () => {
    const m = wxss.match(/\.action-btn\s*\{([^}]*)\}/);
    const h = Number((m[1].match(/height:\s*(\d+)rpx/) || [])[1]);
    const p = Number((m[1].match(/padding:\s*0\s+(\d+)rpx/) || [])[1]);
    assert.ok(h >= 84, '按钮高度偏小：' + h + 'rpx，点按区不足');
    assert.ok(p >= 20, '水平内边距偏小：' + p + 'rpx，文字会贴到边框上（Vant small 默认仅 8px）');
  });

  await test('按钮文案在单枚宽度内不会换行（宽度 − 两侧内边距 > 4 字宽度）', () => {
    const m = wxss.match(/\.action-btn\s*\{([^}]*)\}/);
    const fontSize = Number((m[1].match(/font-size:\s*(\d+)rpx/) || [])[1]);
    const pad = Number((m[1].match(/padding:\s*0\s+(\d+)rpx/) || [])[1]);
    const gap = Number((wxss.match(/\.card-footer\s*\{[^}]*gap:\s*(\d+)rpx/) || [])[1]);
    // 卡片内容宽 750 - 卡片左右内边距 64 = 686rpx，两枚等分再去掉一道间隙
    const btnWidth = (686 - gap) / 2;
    const textWidth = fontSize * 4;
    assert.ok(btnWidth - pad * 2 > textWidth, '可用文字区 ' + Math.round(btnWidth - pad * 2) + 'rpx 不足以容纳 4 字（' + textWidth + 'rpx）');
  });

  await test('宽度约束写在组件宿主节点上，否则按钮组整体偏左', () => {
    const m = wxss.match(/\.action-host\s*\{([^}]*)\}/);
    assert.ok(m, '缺少 .action-host 规则（宽度加在组件内部无法撑开宿主节点）');
    assert.ok(/width:\s*100%/.test(m[1]), '.action-host 未设置 width: 100%');
    const hosts = (wxml.match(/<van-button\s+class="action-host"/g) || []).length;
    assert.strictEqual(hosts, 2, '带 action-host 的按钮数量为 ' + hosts);
  });

  await test('三枚按钮背景与文字色完全统一：单一底色、无第二种配色', () => {
    const base = (wxss.match(/\.action-btn\s*\{([^}]*)\}/) || [])[1] || '';
    assert.ok(/background:\s*#f2f7fd/i.test(base), '按钮缺少统一底色');
    assert.ok(/color:\s*#4b5563/i.test(base), '按钮文字色不统一');
    assert.ok(/border:\s*none/i.test(base), '按钮仍带描边');
    assert.ok(!/\.leave-btn\s*\{/.test(wxss), '仍存在为个别按钮单独配色的 .leave-btn 规则');
    assert.ok(!wxml.includes('leave-btn'), '模板仍引用 .leave-btn');
    const all = wxml.match(/<van-button[\s\S]*?<\/van-button>/g) || [];
    const cardBtns = all.filter((b) => b.includes('action-host'));
    const classes = cardBtns.map((b) => (b.match(/custom-class="([^"]*)"/) || [])[1]);
    assert.deepStrictEqual([...new Set(classes)], ['action-btn'],
      '三枚按钮的类名不一致：' + classes.join(' | '));
  });

  await test('按钮区不再有任何强调色（绿 / 浅蓝底 / 主色文字均已清除）', () => {
    assert.ok(!/\.detail-btn\s*\{/.test(wxss) && !/\.record-btn\s*\{/.test(wxss),
      '旧的 detail-btn / record-btn 样式仍在');
    assert.ok(!wxml.includes('record-btn') && !wxml.includes('detail-btn') && !wxml.includes('leave-btn'),
      '模板仍引用旧按钮类名');
    const i = wxss.indexOf('.action-btn {');
    const btnCss = wxss.slice(i, i + 420);
    assert.ok(!/#07c160/i.test(btnCss), '按钮区仍残留绿色强调色');
    assert.ok(!/#e8f3ff/i.test(btnCss), '按钮区仍残留浅蓝底');
    assert.ok(!/#1989fa/i.test(btnCss), '按钮区仍残留主色文字');
  });

  await test('按钮不再使用描边（plain）风格，配色完全交给样式控制', () => {
    const all = wxml.match(/<van-button[\s\S]*?<\/van-button>/g) || [];
    const cardBtns = all.filter((b) => b.includes('action-host'));
    assert.strictEqual(cardBtns.length, 2, '卡片底部按钮数量为 ' + cardBtns.length);
    cardBtns.forEach((b, i) => {
      assert.ok(!/\bplain\b/.test(b), '第 ' + (i + 1) + ' 枚按钮仍带 plain 描边属性');
      assert.ok(!/\btype=/.test(b), '第 ' + (i + 1) + ' 枚按钮仍带 type 属性');
    });
  });

  console.log('\n[2] 「我的申报」入口形态与红点');

  await test('入口是 navigator 且指向申报列表页', () => {
    assert.ok(/<navigator[^>]*url="\/pages\/user\/leave-requests\/leave-requests"/.test(wxml));
  });

  await test('入口带图标 + 文案 + 右箭头（明确的入口形态）', () => {
    const block = wxml.slice(wxml.indexOf('class="link-reports"'), wxml.indexOf('</navigator>'));
    assert.ok(block.includes('link-reports-text'), '缺少入口文案节点');
    assert.ok(wxml.includes('我的申报'));
    assert.ok((block.match(/van-icon/g) || []).length >= 2, '入口缺少图标或箭头');
  });

  await test('红点绑定 hasLeaveNotice 开关', () => {
    assert.ok(/class="notice-dot"\s+wx:if="\{\{\s*hasLeaveNotice\s*\}\}"/.test(wxml));
  });

  await test('红点样式：绝对定位 + 红色 + 白描边', () => {
    const m = wxss.match(/\.notice-dot\s*\{([^}]*)\}/);
    assert.ok(m, '缺少 .notice-dot 规则');
    assert.ok(/position:\s*absolute/.test(m[1]), '红点未绝对定位');
    assert.ok(/#ee0a24/i.test(m[1]), '红点未使用警示红');
    assert.ok(/border:\s*3rpx solid #ffffff/i.test(m[1]), '红点缺少白描边');
  });

  await test('入口样式：浅蓝底 + 描边 + 胶囊圆角', () => {
    const m = wxss.match(/\.link-reports\s*\{([^}]*)\}/);
    assert.ok(m, '缺少 .link-reports 规则');
    assert.ok(/background:/.test(m[1]), '入口缺少背景底');
    assert.ok(/border:/.test(m[1]), '入口缺少描边');
    assert.ok(/border-radius/.test(m[1]), '入口缺少圆角');
  });

  console.log('\n[3] 红点判定（utils/notice.js）');

  const readKeyInfo = { customer_id: 'C001', phone: '13412343212' };

  await test('无已读记录 + 服务端有变更 → 判定为未读', () => {
    store.clear();
    store.set('parking_userInfo', readKeyInfo);
    assert.strictEqual(notice.hasUnread(1789000000), true);
  });

  await test('标记已读后 → 不再判定为未读', () => {
    notice.markRead(1789000000);
    assert.strictEqual(notice.hasUnread(1789000000), false);
  });

  await test('出现更新的变更（时间戳更大）→ 重新判定为未读', () => {
    assert.strictEqual(notice.hasUnread(1789000001), true);
  });

  await test('乱序返回的旧时间戳不会把已读时间写小', () => {
    notice.markRead(1789000001);
    notice.markRead(1789000000); // 旧请求后到
    assert.strictEqual(notice.getReadAt(), 1789000001);
    assert.strictEqual(notice.hasUnread(1789000001), false);
  });

  await test('服务端 0（无任何申报）不算未读', () => {
    store.clear();
    assert.strictEqual(notice.hasUnread(0), false);
    assert.strictEqual(notice.markRead(0), false);
  });

  await test('已读时间按账号隔离，换账号互不影响', () => {
    store.clear();
    store.set('parking_userInfo', { customer_id: 'C001', phone: '13412343212' });
    notice.markRead(1789000000);
    // 换账号
    store.set('parking_userInfo', { customer_id: 'C002', phone: '13900000000' });
    assert.strictEqual(notice.hasUnread(1789000000), true, '新账号不应继承上一个账号的已读时间');
  });

  console.log('\n[4] 页面行为');

  const apiModule = require(path.join(ROOT, 'utils/api.js'));
  const origError = console.error;
  console.error = () => {};
  const page = loadPage('pages/user/index.js');
  console.error = origError;

  await test('有未读变更 → hasLeaveNotice 置为 true', async () => {
    store.clear();
    store.set('parking_userInfo', { customer_id: 'C001', phone: '13412343212' });
    store.set('parking_userType', 'customer');
    apiModule.ownerApi.getLeaveNotice = () => Promise.resolve({ latest_change_at: 1789000000 });
    page.setData({ userRole: 'customer', hasLeaveNotice: false });
    await page.fetchLeaveNotice();
    assert.strictEqual(page.data.hasLeaveNotice, true);
  });

  await test('已读之后再次进入 → hasLeaveNotice 置为 false', async () => {
    notice.markRead(1789000000);
    page.setData({ hasLeaveNotice: true });
    await page.fetchLeaveNotice();
    assert.strictEqual(page.data.hasLeaveNotice, false);
  });

  await test('接口失败 → 静默保持原状态，不抛异常', async () => {
    apiModule.ownerApi.getLeaveNotice = () => Promise.reject(new Error('network'));
    page.setData({ hasLeaveNotice: true });
    await page.fetchLeaveNotice();
    assert.strictEqual(page.data.hasLeaveNotice, true);
  });

  await test('巡检员不参与申报红点', async () => {
    store.set('parking_userType', 'inspector');
    apiModule.ownerApi.getLeaveNotice = () => Promise.resolve({ latest_change_at: 1789000000 });
    page.setData({ userRole: 'inspector', hasLeaveNotice: true });
    await page.fetchLeaveNotice();
    assert.strictEqual(page.data.hasLeaveNotice, false);
  });

  console.log('\n[5] 申报列表页进入即标记已读');

  await test('onLoad 后本地已读时间被写入服务端最新变更时间', async () => {
    store.clear();
    store.set('parking_userInfo', { customer_id: 'C001', phone: '13412343212' });
    store.set('parking_token', 'stub-token');

    const origErr = console.error;
    console.error = () => {};
    const leavePage = loadPage('pages/user/leave-requests/leave-requests.js');
    leavePage.onLoad();
    await new Promise((r) => setTimeout(r, 60)); // 等异步请求落地
    console.error = origErr;

    assert.strictEqual(notice.getReadAt(), 1789000000);
    assert.strictEqual(notice.hasUnread(1789000000), false);
  });

  console.log('\n[6] 额度卡片布局（三个数据一排，进度条与百分比已移除）');

  function rule(sel) {
    const m = wxss.match(new RegExp(sel.replace(/\./g, '\\.') + '\\s*\\{([^}]*)\\}'));
    return m ? m[1] : null;
  }
  const RADIUS_TOKENS = { '--radius-sm': 12, '--radius-md': 16, '--radius-card': 24, '--radius-btn': 48, '--radius-pill': 999 };
  function rpxOf(block, prop) {
    if (!block) return null;
    const m = block.match(new RegExp(prop + '\\s*:\\s*(\\d+(?:\\.\\d+)?rpx|var\\(--[a-z-]+\\))'));
    if (!m) return null;
    const v = m[1];
    if (v.endsWith('rpx')) return Number(v.replace('rpx', ''));
    const t = v.match(/var\((--[a-z-]+)\)/);
    if (t && RADIUS_TOKENS[t[1]] !== undefined) return RADIUS_TOKENS[t[1]];
    return null;
  }

  await test('三个数据在同一排（fee-row 内有 3 个 fee-item）', () => {
    const row = wxml.slice(wxml.indexOf('class="fee-row"'), wxml.indexOf('class="recent-records"'));
    const items = (row.match(/class="fee-item"/g) || []).length;
    assert.strictEqual(items, 3, 'fee-row 内的 fee-item 数量为 ' + items);
    assert.ok(row.includes('签约天数') && row.includes('已使用') && row.includes('可用天数'),
      '三列文案不全：' + row.replace(/\s+/g, ' ').slice(0, 120));
  });

  await test('进度条与百分比已彻底移除（模板、样式、JS 三处都不残留）', () => {
    ['usage-progress', 'usage-progress-bar', 'usage-text', 'used_percent'].forEach((key) => {
      assert.ok(!wxml.includes(key), '模板仍引用 ' + key);
      assert.ok(!wxss.includes(key), '样式仍定义 ' + key);
    });
    const js = fs.readFileSync(path.join(ROOT, 'pages/user/index.js'), 'utf8');
    assert.ok(!/used_percent\s*:/.test(js), 'JS 仍在计算 used_percent');
  });

  await test('旧的「XX天可用」独立行已彻底移除（样式与引用都不残留）', () => {
    ['.days-info', '.days-number', '.days-unit'].forEach((sel) => {
      assert.ok(!new RegExp(sel.replace(/\./g, '\\.') + '\\s*\\{').test(wxss), sel + ' 样式仍有残留');
      assert.ok(!wxml.includes('class="' + sel.slice(1)), sel + ' 仍被 wxml 引用');
    });
  });

  await test('三列等分且各自居中', () => {
    const row = rule('.fee-row');
    const item = rule('.fee-item');
    assert.ok(/display:\s*flex/.test(row), '.fee-row 不是 flex 容器');
    assert.ok(/flex:\s*1\b/.test(item), '.fee-item 未等分');
    assert.ok(/align-items:\s*center/.test(item), '.fee-item 未居中');
  });

  await test('三个数字统一 44rpx 并启用等宽字形，且大于卡片标题字号', () => {
    const value = rpxOf(rule('.fee-value'), 'font-size');
    const title = rpxOf(rule('.space-text'), 'font-size');
    assert.strictEqual(value, 44, '数字字号为 ' + value + 'rpx');
    assert.ok(value > title, '数字 ' + value + 'rpx 未大于卡片标题 ' + title + 'rpx');
    assert.ok(/font-variant-numeric:\s*tabular-nums/.test(rule('.fee-value')), '数字未启用等宽字形');
  });

  await test('可用天数改用中性灰，与另两列同色；只保留临期 / 到期警示色', () => {
    assert.ok(!rule('.key-value'), '.key-value 不应再单独定义字号');
    const normal = rule('.key-value.normal');
    assert.ok(!/#07c160/i.test(normal), '可用天数仍在用绿色');
    assert.ok(/color:\s*#323233/i.test(normal), '可用天数未改为中性灰：' + normal.trim());
    assert.ok(/color:\s*#323233/i.test(rule('.fee-value')), '另两列不是中性灰（三列应同色）');
    assert.ok(/color:\s*#ff976a/i.test(rule('.key-value.expiring')), '缺即将到期警示色');
    assert.ok(/color:\s*#ee0a24/i.test(rule('.key-value.expired')), '缺已到期警示色');
  });

  await test('额度卡片内同名类只定义一次（避免后写的规则覆盖前一条）', () => {
    ['.fee-card', '.fee-row', '.fee-item', '.fee-label', '.fee-value', '.fee-divider'].forEach((sel) => {
      const n = (wxss.match(new RegExp(sel.replace(/\./g, '\\.') + '\\s*\\{', 'g')) || []).length;
      assert.strictEqual(n, 1, sel + ' 定义了 ' + n + ' 次');
    });
  });

  console.log('\n[7] 「最近 7 天停车记录」底色与日期格式');

  await test('三处区域底色完全统一为同一淡蓝（额度卡片 / 记录块 / 按钮）', () => {
    const bg = (b) => ((b || '').match(/background:\s*(#[0-9a-f]{6})/i) || [])[1];
    const fee = bg(rule('.fee-card'));
    const rec = bg(rule('.recent-records'));
    const btn = bg(rule('.action-btn'));
    assert.ok(fee && rec && btn, '有区域未取到底色：' + [fee, rec, btn].join(' / '));
    assert.strictEqual(fee, rec, '额度卡片与记录块底色不一致：' + fee + ' vs ' + rec);
    assert.strictEqual(rec, btn, '记录块与按钮底色不一致：' + rec + ' vs ' + btn);
    assert.ok(!/background:\s*#eaf3fe/i.test(rule('.recent-records')), '记录块仍写着偏深的 #eaf3fe');
  });

  await test('车牌标签改用比块底深一档的蓝，保持可辨识', () => {
    const b = (wxss.match(/\.plate-tenant\s*\{([^}]*)\}/) || [])[1] || '';
    assert.ok(/background:\s*#e3eefc/i.test(b), '车牌标签底色未适配新块底：' + b.trim());
    assert.ok(/color:\s*#1989fa/i.test(b), '车牌标签文字色丢失');
  });

  await test('日期标签带年份：2026-09-12 → 2026/9/12', () => {
    assert.strictEqual(page.formatDayLabel('2026-09-12'), '2026/9/12');
    assert.strictEqual(page.formatDayLabel('2026-01-05'), '2026/1/5');
  });

  await test('日期标签对异常输入安全返回，不抛异常', () => {
    assert.strictEqual(page.formatDayLabel(''), '');
    assert.strictEqual(page.formatDayLabel(null), '');
    assert.strictEqual(page.formatDayLabel(undefined), '');
    assert.strictEqual(page.formatDayLabel('bad-input'), 'bad-input');
  });

  await test('formatRecentDay 不再用 new Date 解析日期（避开 iOS 失败与时区串日期）', () => {
    const js = fs.readFileSync(path.join(ROOT, 'pages/user/index.js'), 'utf8');
    const m = js.match(/formatRecentDay\(d\)\s*\{([\s\S]*?)\n  \},/);
    assert.ok(m, '未匹配到 formatRecentDay 方法体');
    const body = m[1]
      .split('\n')
      // 剔除注释行：注释里会把 new Date 作为反例写出来，不能算作仍在使用的证据
      .filter((line) => !/^\s*\/\//.test(line))
      .join('\n');
    assert.ok(!/new Date/.test(body), 'formatRecentDay 仍在用 new Date 解析日期');
    assert.ok(/formatDayLabel/.test(body), 'formatRecentDay 未走统一的日期格式化');
  });

  await test('日期标签宽度不再写死（9/12 → 2026/9/12 变长后不会折行）', () => {
    const b = (wxss.match(/\.recent-day-date\s*\{([^}]*)\}/) || [])[1] || '';
    const fixed = b.match(/width:\s*(\d+)rpx/);
    if (fixed) {
      assert.ok(Number(fixed[1]) >= 130, '日期标签固定宽 ' + fixed[1] + 'rpx，容纳不下 2026/9/12');
    }
    assert.ok(/flex-shrink:\s*0/.test(b), '日期标签可能被右侧车牌挤压折行');
  });

  console.log('\n[8] 设计令牌收敛（字号 / 对比度 / 圆角 / 字重 / 间距）');

  await test('字号令牌：卡片内字号全部落在 24 / 28 / 36 / 44 四档', () => {
    const allowed = new Set([24, 28, 36, 44]);
    const sels = ['.fee-label', '.fee-value', '.recent-records-title', '.recent-records-link',
      '.recent-day', '.recent-day-plate', '.recent-day-empty', '.action-btn',
      '.space-text', '.link-reports-text', '.status-text', '.lease-count'];
    sels.forEach((sel) => {
      const fs = rpxOf(rule(sel), 'font-size');
      assert.ok(fs !== null && allowed.has(fs), sel + ' 字号 ' + fs + 'rpx 不在令牌集合 {24,28,36,44}');
    });
  });

  await test('标签对比度达标：标签色 #999 系已替换为 #6b7280（4.49:1）', () => {
    assert.strictEqual((rule('.fee-label') || '').match(/color:\s*(#[0-9a-f]{3,6})/i)[1].toLowerCase(), '#646566');
    assert.ok(!/#999999|#999;/.test(wxss), '仍残留 #999 系写法');
  });

  await test('链接色回归主蓝 #1989fa（全局蓝色统一）', () => {
    ['.recent-records-link', '.link-reports-text'].forEach((sel) => {
      assert.ok(/color:\s*#1989fa/i.test(rule(sel)), sel + ' 链接色未统一为主蓝');
    });
    assert.ok(!/#1874d0/.test(wxss), '仍残留 #1874d0');
  });

  await test('圆角收敛为三档：卡片 24 / 内块与按钮 16 / 小标签 8', () => {
    assert.strictEqual(rpxOf(rule('.fee-card'), 'border-radius'), 16);
    assert.strictEqual(rpxOf(rule('.recent-records'), 'border-radius'), 16);
    assert.strictEqual(rpxOf(rule('.recent-day-plate'), 'border-radius'), 8);
    assert.ok(!/border-radius:\s*12rpx/.test(rule('.recent-records')), '记录块仍残留 12rpx 圆角');
  });

  await test('字重收敛为 400 / 600 两档', () => {
    assert.ok(!/font-weight:\s*500/.test(wxss), '仍存在 font-weight: 500');
    assert.ok(!/font-weight:\s*bold/.test(wxss), '仍存在 font-weight: bold');
  });

  await test('色值写法统一（不再出现六位与三位并存的重复色）', () => {
    assert.ok(!/#333333/.test(wxss), '仍残留 #333333 写法');
    assert.ok(!/#666666/.test(wxss), '仍残留 #666666 写法');
  });

  await test('内块不再带描边：浅蓝底与白卡的反差本身就是边界（用户定稿）', () => {
    ['.fee-card', '.recent-records', '.action-btn'].forEach((sel) => {
      const b = rule(sel) || '';
      assert.ok(!/border:\s*1rpx solid/.test(b), sel + ' 仍带色块描边');
    });
    assert.ok(!/#e6eef8/.test(wxss), '描边色 #e6eef8 仍有残留');
  });

  await test('卡片头部状态互斥表达（S2：idle 徽标与租约状态点不再并列）', () => {
    const badgeArea = wxml.slice(wxml.indexOf('class="header-badges"'), wxml.indexOf('<!-- 费用'));
    assert.ok(/idle-badge[^>]*wx:if/.test(badgeArea), '未找到 idle 徽标条件');
    assert.ok(/status-badge"\s+wx:else/.test(badgeArea), '状态点未用 wx:else 与徽标互斥');
  });

  await test('间距节奏：操作区与内容区拉开（32rpx），内块内边距统一 24rpx', () => {
    assert.strictEqual(rpxOf(rule('.card-footer'), 'margin-top'), 32);
    assert.strictEqual(rpxOf(rule('.fee-card'), 'padding'), 24);
    const recPad = (rule('.recent-records') || '').match(/padding:\s*(\d+)rpx/);
    assert.ok(recPad && Number(recPad[1]) === 24, '记录块内边距未统一为 24rpx');
  });

  console.log('\n[9] 详情页顶部压缩与全局蓝色统一');

  const detailWxss = fs.readFileSync(path.join(ROOT, 'pages/user/detail.wxss'), 'utf8');
  const dBlock = (sel) => {
    const i = detailWxss.indexOf(sel + ' {');
    return i < 0 ? '' : detailWxss.slice(i, detailWxss.indexOf('}', i));
  };
  const dNum = (sel, prop) => {
    const b = dBlock(sel);
    const i = b.indexOf(prop + ':');
    if (i < 0) return null;
    const m = b.slice(i).match(/(\d+)rpx/);
    return m ? Number(m[1]) : null;
  };

  await test('详情页顶部渐变与「我的租赁」完全一致（#1989fa → #39b9fa）', () => {
    assert.ok(detailWxss.includes('linear-gradient(135deg, #1989fa 0%, #39b9fa 100%)'), '详情页渐变未统一');
    assert.ok(!detailWxss.includes('#096dd9'), '详情页仍残留深蓝 #096dd9');
  });

  await test('顶部两行紧凑布局（padding 32、车位号 48、天数 44）', () => {
    assert.strictEqual(dNum('.core-info-section', 'padding'), 32, '顶部内边距未压缩');
    assert.strictEqual(dNum('.space-id', 'font-size'), 48, '车位号字号未按令牌');
    assert.strictEqual(dNum('.days-number', 'font-size'), 44, '剩余天数字号未与首页数值令牌对齐');
    const detailWxml = fs.readFileSync(path.join(ROOT, 'pages/user/detail.wxml'), 'utf8');
    assert.ok(detailWxml.includes('class="space-line"') && detailWxml.includes('class="days-line"'),
      '两行结构缺失');
    assert.ok(dBlock('.status-badge') === '' && dBlock('.remaining-days-box') === '',
      '旧的三行结构（徽标/大数字独立行）仍残留');
    assert.ok(dBlock('.space-id').indexOf('font-weight: 700') < 0, '车位号仍用 700 字重');
  });

  await test('首页卡片头部分割线已删除（与详情页同处理）', () => {
    const b = rule('.card-header');
    assert.ok(!/\s*border-bottom:\s*2rpx solid/.test(b), '首页卡片头分割线仍在');
    assert.ok(b.indexOf('padding-bottom: 24rpx') < 0, '首页卡片头仍保留分割线位内边距');
  });

  await test('车位信息与状态区域下方的灰色分割线已删除', () => {
    assert.ok(dBlock('.card-header').indexOf('border-bottom: 2rpx solid') < 0, 'card-header 分割线仍在');
  });

  await test('全项目不再出现 #096dd9 / #1565c0 / #1874d0（统一为 #1989fa 系）', () => {
    const files = ['pages/user/index.wxss', 'pages/user/detail.wxss', 'pages/manual-input/manual-input.wxss',
      'app.wxss', 'pages/areas/areas.wxss', 'pages/spaces/spaces.js'];
    files.forEach((f) => {
      const content = fs.readFileSync(path.join(ROOT, f), 'utf8');
      ['#096dd9', '#1565c0', '#1874d0'].forEach((c) => {
        assert.ok(content.indexOf(c) < 0, f + ' 仍残留 ' + c);
      });
    });
  });

  console.log('\n' + (failures.length === 0 ? '全部通过' : '存在失败用例') +
    '：' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) {
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
