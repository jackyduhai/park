// pages/idle-report/idle-report.js
const { Toast } = require('../../utils/toast');
const { get, post } = require('../../utils/api');
const {
  ymdToTs,
  tsToYmd,
  pad2,
  startOfToday,
  todayPlus,
  buildQuickOptions,
  buildDateColumns,
  buildDays,
} = require('../../utils/date');

// 申报可选日期范围上限（今天起一年），显式给 max-date，避免向后无限滑动
const MAX_RANGE_DAYS = 365;

Page({
  data: {
    spaceId: '',
    spaceLabel: '',
    startDate: '',
    endDate: '',
    reason: '',
    evidence: '',
    submitting: false,
    // 表单是否可提交。必须是 data 字段而不是 getter：
    // Page 配置对象里的 get 会被 Object.assign 立即求值成静态值，
    // 而 WXML 只读 data，结果是按钮永久 disabled、点了毫无反应。
    canSubmit: false,
    // 日期选择器（原生 picker-view，自建三列）
    showDatePicker: false,
    pickerField: '',
    pickerMin: 0,
    pickerTitle: '选择日期',
    pickerYears: [],
    pickerMonths: [],
    pickerDays: [],
    pickerIndexes: [0, 0, 0],
    pickerYear: 0,
    pickerMonth: 0,
    pickerDay: 0,
    pickerPreview: '',
    minDate: 0,
    maxDate: 0,
    // 日期快捷选项（今天/明天/后天…）
    quickStarts: [],
    quickEnds: [],
    // 可用车位列表
    spaceList: [],
  },

  onLoad() {
    // 每次进入重算日期边界，避免 App 跨天后快捷项停留在昨天
    this.initDateOptions();
    this.loadSpaces();
  },

  /**
   * 初始化日期边界与快捷选项
   */
  initDateOptions() {
    const minTs = startOfToday();
    this.setData({
      minDate: minTs,
      maxDate: todayPlus(MAX_RANGE_DAYS),
    });
    this.refreshQuickOptions();
  },

  /**
   * 重算快捷选项（放在独立方法里，便于跨天后单独刷新）
   */
  refreshQuickOptions() {
    this.setData({
      quickStarts: buildQuickOptions([
        ['今天', 0],
        ['明天', 1],
        ['后天', 2],
      ]),
      quickEnds: buildQuickOptions([
        ['3天后', 3],
        ['一周后', 7],
        ['半个月后', 15],
        ['一个月后', 30],
      ]),
    });
  },

  /**
   * 重算表单可提交状态（每次表单字段变化后调用）
   */
  updateCanSubmit() {
    const d = this.data;
    const canSubmit = !!(d.spaceId && d.startDate && d.endDate && !d.submitting);
    if (canSubmit !== d.canSubmit) {
      this.setData({ canSubmit });
    }
  },

  // 加载可申报车位列表
  async loadSpaces() {
    try {
      // 响应拦截器已解包信封：成功时直接返回车位数组，失败时 reject
      const res = await get('/api/inspector/leave-requests/spaces');
      this.setData({
        spaceList: Array.isArray(res) ? res : [],
      });
    } catch (e) {
      console.error('加载车位列表失败', e);
    }
  },

  // 选择车位
  onPickSpace() {
    const list = this.data.spaceList;
    if (!list.length) {
      Toast('暂无可申报的车位');
      return;
    }

    // space_id 已含区域前缀（如 B区-001），统一只展示车位号，不重复拼区域
    const items = list.map(s => s.space_id);
    wx.showActionSheet({
      itemList: items,
      success: (res) => {
        const picked = list[res.tapIndex];
        this.setData({
          spaceId: picked.space_id,
          spaceLabel: picked.space_id,
        });
        this.updateCanSubmit();
      },
    });
  },

  // 打开日期选择器（聚焦到已选日期，未选过则聚焦下限）
  onPickDate(e) {
    const field = e.currentTarget.dataset.field;
    const todayTs = this.data.minDate;
    // 选结束日期时，下限抬到起始日期
    const startTs = field === 'end_date' ? ymdToTs(this.data.startDate) : NaN;
    const activeMin = (!isNaN(startTs) && startTs > todayTs) ? startTs : todayTs;

    const current = field === 'start_date' ? this.data.startDate : this.data.endDate;
    const currentTs = current ? ymdToTs(current) : NaN;
    // 未选过就聚焦下限（今天），已选过就聚焦已选那天，并夹取到上下限内
    let focusTs = isNaN(currentTs) ? activeMin : currentTs;
    focusTs = Math.max(focusTs, activeMin);
    focusTs = Math.min(focusTs, this.data.maxDate);

    const cols = buildDateColumns(activeMin, this.data.maxDate, focusTs);
    this.setData({
      pickerField: field,
      pickerMin: activeMin,
      pickerTitle: field === 'start_date' ? '选择起始日期' : '选择结束日期',
      pickerYears: cols.years,
      pickerMonths: cols.months,
      pickerDays: cols.days,
      pickerIndexes: cols.indexes,
      pickerYear: cols.focusY,
      pickerMonth: cols.focusM,
      pickerDay: cols.focusD,
      pickerPreview: `${cols.focusY}-${pad2(cols.focusM)}-${pad2(cols.focusD)}`,
      showDatePicker: true,
    });
  },

  onCloseDatePicker() {
    this.setData({ showDatePicker: false });
  },

  /**
   * 原生 picker-view 滚动/点选都会触发。
   * detail.value 是三列的索引数组 [年, 月, 日]。
   * 年或月变化时「可选日」范围会变（跨月天数、上下限），需要重算日列并夹取日索引。
   */
  onPickerViewChange(e) {
    const pickerValue = e.detail.value;
    const yi = pickerValue[0];
    const mi = pickerValue[1];
    const di = pickerValue[2];
    const year = this.data.pickerYears[yi];
    const month = this.data.pickerMonths[mi];
    const min = new Date(this.data.pickerMin);
    const max = new Date(this.data.maxDate);
    const days = buildDays(year, month, min, max);
    let dIdx = di;
    if (dIdx >= days.length) dIdx = days.length - 1;
    const day = days[dIdx];
    this.setData({
      pickerDays: days,
      pickerYear: year,
      pickerMonth: month,
      pickerDay: day,
      pickerIndexes: [yi, mi, dIdx],
      pickerPreview: `${year}-${pad2(month)}-${pad2(day)}`,
    });
  },

  /**
   * 自建工具栏的「确定」：把当前选中的年月日写回表单。
   * 不滑动直接点确定时，pickerYear/Month/Day 仍是打开时聚焦的那天，不会取到空值。
   */
  onPickerConfirm() {
    const { pickerField, pickerYear, pickerMonth, pickerDay } = this.data;
    this.setData({ showDatePicker: false });
    if (!pickerYear) return;
    this.applyDate(pickerField, `${pickerYear}-${pad2(pickerMonth)}-${pad2(pickerDay)}`);
  },

  /**
   * 空实现，只为让 catch:touchmove 有接收方，用来阻断滚动穿透。
   * WXML 里 catch 必须有绑定目标才生效，不能直接留空。
   */
  noop() {},

  /**
   * 快捷选择（今天/明天/后天…）
   *
   * 加轻提示的原因（2026-09-11 真机反馈「明天后天按钮不好使」）：
   * 快捷按钮是「直接填值」而不是「打开选择器」，点完日期栏文字就变了、弹层不弹，
   * 用户眼睛里没有可确认的变化，就会认为按钮没反应。这里补一条淡提示，
   * 让「已写入哪个日期」这件事可见。
   */
  onQuickPickDate(e) {
    const { field, date } = e.currentTarget.dataset;
    if (!field || !date) return;
    this.applyDate(field, date);
    // Toast 单行宽度有限（约 14 个半角字符），带「日期」全称必然折行成两行；
    // 用短词「起始 / 结束」+ 完整日期，一行内放得下且语义不丢。
    const label = field === 'start_date' ? '起始' : '结束';
    Toast.show(`已选${label} ${date}`, 'info', 1200);
  },

  /**
   * 写入申报日期。
   * 起始日期是锚点：结束日期始终跟随，不得早于起始。
   * 选择器已用起始日期作为下限，这里的校正只兜底快捷按钮与历史数据。
   */
  applyDate(field, date) {
    const patch = {};
    const start = this.data.startDate;
    const end = this.data.endDate;

    if (field === 'start_date') {
      patch.startDate = date;
      if (end && end < date) patch.endDate = date;
    } else {
      patch.endDate = (start && date < start) ? start : date;
    }
    this.setData(patch, () => this.updateCanSubmit());
  },

  onReasonChange(e) {
    this.setData({ reason: e.detail });
  },

  onEvidenceChange(e) {
    this.setData({ evidence: e.detail });
  },

  // 提交申报
  async onSubmit() {
    // 防重入：连点不会重复发请求
    if (this.data.submitting) return;

    const { spaceId, startDate, endDate } = this.data;
    if (!spaceId) {
      Toast('请选择车位');
      return;
    }
    if (!startDate || !endDate) {
      Toast('请选择起始和结束日期');
      return;
    }
    // 后端规则是 start_date after_or_equal:today，先在前端拦一道，避免无谓的请求
    const todayStr = tsToYmd(this.data.minDate);
    if (startDate < todayStr) {
      Toast('起始日期不能早于今天');
      return;
    }
    if (startDate > endDate) {
      Toast('起始日期不能晚于结束日期');
      return;
    }

    this.setData({ submitting: true, canSubmit: false });

    try {
      const payload = {
        space_id: spaceId,
        start_date: startDate,
        end_date: endDate,
        reason: this.data.reason || null,
        evidence: this.data.evidence || null,
      };

      // 响应拦截器已解包信封：能走到这里即提交成功
      await post('/api/inspector/leave-requests', payload);

      Toast.success('申报已提交，可在「我的上报」查看审批进度');
      setTimeout(() => {
        wx.navigateBack({ delta: 1 });
      }, 1500);
    } catch (e) {
      console.error('提交闲置上报失败', e);
      Toast.fail(e.message || '提交失败，请重试');
      this.setData({ submitting: false }, () => this.updateCanSubmit());
    }
  },

  onBack() {
    wx.navigateBack({ delta: 1 });
  },
});
