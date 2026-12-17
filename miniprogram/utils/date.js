/**
 * 日期工具（全项目统一入口）
 *
 * 背景：日期选择相关的坑集中在这里，写散在各页就会反复踩。
 *
 * 原生 picker-view 方案（2026-09-11 起定为首选，已弃用 van-datetime-picker）：
 *   - buildDateColumns(minTs, maxTs, focusTs)：为原生 picker-view 构造「年/月/日」
 *     三列数据与初始索引数组，按上下限裁剪月/日列，按值定位日索引（不得用 getDate()-1）。
 *   - buildDays(year, month, min, max)：构造某月可选日列表并按上下限裁剪。
 *   - 两函数纯数据、无 UI 依赖，便于离线测试与多页复用。
 *
 * 保留项（历史兼容，新代码不再依赖 Vant 日期选择器）：
 *   - resolvePickerValue(detail)：旧版 Vant 取值兼容解析，仅用于离线测试断言。
 *   - ymdToTs()：'YYYY-MM-DD' 手动解析为本地零点时间戳，规避 iOS 按 UTC 解析差一天。
 */

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * 'YYYY-MM-DD' -> 当天 00:00 的时间戳（本地时区）
 * 手动解析，避免 iOS 把 date-only 串按 UTC 处理导致差一天。
 * @returns {number} 时间戳；无法解析返回 NaN
 */
function ymdToTs(ymd) {
  if (!ymd) return NaN;
  const parts = String(ymd).split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return NaN;
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

/**
 * 时间戳 -> 'YYYY-MM-DD'
 */
function tsToYmd(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * 时间戳 -> 'M/D'（快捷按钮上显示，便于确认选到哪一天）
 */
function tsToMd(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/**
 * 今天 00:00 的时间戳（设备本地时区）
 */
function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * 以今天零点为基准偏移 n 天，返回时间戳
 */
function todayPlus(n) {
  const d = new Date(startOfToday());
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/**
 * 生成快捷日期选项
 * @param {Array<[string, number]>} defs - [标签, 相对今天的天数]
 * @returns {Array<{label: string, date: string}>} 如 [{ label: '明天 9/12', date: '2026-09-12' }]
 */
function buildQuickOptions(defs) {
  return defs.map((pair) => {
    // 不写形参数组解构（`([label, offset]) =>`）：增强编译会注入 slicedToArray，
    // 而小程序只在 miniprogram_npm 解析 npm 包，运行时缺失会让页面 JS 直接加载失败。
    const label = pair[0];
    const offset = pair[1];
    const ts = todayPlus(offset);
    return { label: `${label} ${tsToMd(ts)}`, date: tsToYmd(ts) };
  });
}

/**
 * 统一解析日期选择器的 confirm 事件值（历史兼容保留）。
 *
 * 早期 van-datetime-picker 实际 emit 裸时间戳，而 van-picker 是 { value, index }，
 * 取值方式不一，故这里三种形态都兼容。新方案已改用原生 picker-view + buildDateColumns，
 * 此函数仅保留供离线测试与历史兼容，新页面不应再依赖 Vant 日期选择器。
 * @param {*} detail - e.detail
 * @returns {{ok: boolean, ts: number}} ok=false 时调用方应提示且不关闭弹层
 */
function resolvePickerValue(detail) {
  let raw = detail;

  if (raw && typeof raw === 'object' && !(raw instanceof Date) && raw.value !== undefined) {
    raw = raw.value;
  }

  let ts = NaN;
  if (raw instanceof Date) {
    ts = raw.getTime();
  } else if (typeof raw === 'number') {
    ts = raw;
  } else if (typeof raw === 'string') {
    // 兼容日期串：'YYYY-MM-DD' 走手动解析（避免 iOS UTC 差一天），其余交给 Date
    ts = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? ymdToTs(raw) : new Date(raw).getTime();
  }

  if (!ts || isNaN(ts)) {
    return { ok: false, ts: NaN };
  }
  return { ok: true, ts };
}

/**
 * 构造某年某月的「可选日」列表，并按上下限裁剪。
 * 当年月等于下限年月时，日从下限日起；等于上限年月时，日到上限日。
 * @returns {number[]} 如 [1,2,...,30]
 */
function buildDays(year, month, min, max) {
  const dim = new Date(year, month, 0).getDate();
  let start = 1;
  let end = dim;
  if (year === min.getFullYear() && month === min.getMonth() + 1) start = min.getDate();
  if (year === max.getFullYear() && month === max.getMonth() + 1) end = max.getDate();
  const days = [];
  for (let d = start; d <= end; d++) days.push(d);
  return days;
}

/**
 * 为原生 picker-view 构造「年/月/日」三列与选项索引。
 * 不依赖任何 UI 组件，纯数据，便于离线测试与多页复用。
 * @param {number} minTs 下限时间戳
 * @param {number} maxTs 上限时间戳
 * @param {number} focusTs 聚焦时间戳（会被夹取到上下限内）
 * @returns {{years:number[],months:number[],days:number[],indexes:number[],focusY:number,focusM:number,focusD:number}}
 */
function buildDateColumns(minTs, maxTs, focusTs) {
  const min = new Date(minTs);
  const max = new Date(maxTs);
  const focus = new Date(Math.min(Math.max(focusTs, minTs), maxTs));

  const years = [];
  for (let y = min.getFullYear(); y <= max.getFullYear(); y++) years.push(y);

  let months;
  if (min.getFullYear() === max.getFullYear()) {
    months = [];
    for (let m = min.getMonth() + 1; m <= max.getMonth() + 1; m++) months.push(m);
  } else {
    months = [];
    for (let m = 1; m <= 12; m++) months.push(m);
  }

  const focusY = focus.getFullYear();
  const focusM = focus.getMonth() + 1;
  const days = buildDays(focusY, focusM, min, max);

  const yIdx = Math.max(0, years.indexOf(focusY));
  let mIdx = months.indexOf(focusM);
  if (mIdx < 0) mIdx = 0;
  // 日列不一定从 1 开始（下限月从下限日起），必须按值定位，不能用 getDate()-1
  const dIdx = Math.max(0, days.indexOf(focus.getDate()));

  return {
    years,
    months,
    days,
    indexes: [yIdx, mIdx, dIdx],
    focusY,
    focusM,
    focusD: focus.getDate(),
  };
}

module.exports = {
  pad2,
  ymdToTs,
  tsToYmd,
  tsToMd,
  startOfToday,
  todayPlus,
  buildQuickOptions,
  resolvePickerValue,
  buildDateColumns,
  buildDays,
};
