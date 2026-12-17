// pages/user/leave-requests/leave-requests.js
const { Toast } = require('../../../utils/toast');
// 统一走 ownerApi（2026-09-17 死代码整治）：
// 原先本页直接 get('/api/leave-requests') / post(`/api/leave-requests/${id}/cancel`)，
// 而 utils/api.js 里已有 ownerApi.getLeaveRequests / cancelLeaveRequest / getLeaveNotice。
// 两套写法并存会让人以为存在两个接口；且裸调用无法复用 loading/silent 的既有约定。
const { ownerApi } = require('../../../utils/api');
const { formatBeijing } = require('../../../utils/format');
// 申报通知已读状态与「我的租赁」页入口红点共用同一模块，保证键名与口径一致
const { markRead } = require('../../../utils/notice');

// 状态映射
const STATUS_TEXT = {
  pending: '待审批',
  approved: '已通过',
  rejected: '已驳回',
  cancelled: '已取消'
};

Page({
  data: {
    loading: true,
    list: [],
    inFlight: false,
    // 状态栏高度（自定义导航按机型适配，与占位条高度严格一致）
    statusBarHeight: 0,
    // 筛选相关
    showFilterPopup: false,
    filterYear: null,
    filterMonth: null,
    // 年月选择器列数据，每列自带 defaultIndex 用于打开时定位
    pickerColumns: [
      { values: [], defaultIndex: 0 },
      { values: [], defaultIndex: 0 }
    ],
    hasFilter: false,
    filterText: '全部',
    // 原始数据缓存
    allList: [],
  },

  onLoad() {
    // 状态栏高度按机型读取，供固定导航与占位条共用，
    // 写死高度会让首屏与刷新后出现不同步的顶部留白
    let statusBarHeight = 0;
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      statusBarHeight = info.statusBarHeight || 0;
    } catch (e) {
      statusBarHeight = 0;
    }

    this.setData({
      statusBarHeight,
      pickerColumns: this.buildPickerColumns()
    });
    // 进入本页即视为已知晓申报变更，「我的租赁」页的红点随之消除
    this.markNoticeRead();
    this.loadList();
  },

  /**
   * 标记申报通知已读
   *
   * 把服务端给出的最新变更时间戳写入本地，「我的租赁」页用它判断是否亮红点。
   * 时间戳两端同源（都由服务端计算），因此不受设备时钟／时区影响。
   */
  async markNoticeRead() {
    try {
      const res = await ownerApi.getLeaveNotice();
      markRead(res && res.latest_change_at);
    } catch (e) {
      // 静默：已读标记失败不影响列表展示，下次进入再试
    }
  },

  onShow() {
    if (this.data.inFlight) return;
    this.loadList();
  },

  /**
   * 构建年月选择器的列数据
   *
   * 定位说明：van-picker 的 default-index 属性类型为 Number，仅对单列选择器生效；
   * 多列必须在 columns 的每一项上带 defaultIndex（picker-column 的 observer 依据它定位）。
   * 之前把数组传给 default-index，属性类型不匹配被直接忽略，
   * 所以弹窗每次打开都停在第一项（2024年 / 1月）。
   *
   * @param {number} [year] 目标年份，缺省取当前年
   * @param {number} [month] 目标月份（1-12），缺省取当前月
   * @returns {Array} columns 数据，每列含 values 与 defaultIndex
   */
  buildPickerColumns(year, month) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const targetYear = year || currentYear;
    const targetMonth = month || (now.getMonth() + 1);

    // 年份范围默认「当前年前两年 ~ 当前年后一年」，并保证已选年份一定落在范围内
    const minYear = Math.min(currentYear - 2, targetYear);
    const maxYear = Math.max(currentYear + 1, targetYear);

    const years = [];
    for (let y = minYear; y <= maxYear; y++) {
      years.push({ text: `${y}年`, value: y });
    }
    const months = [];
    for (let m = 1; m <= 12; m++) {
      months.push({ text: `${m}月`, value: m });
    }

    const yearIndex = Math.max(0, years.findIndex(item => item.value === targetYear));
    const monthIndex = Math.min(11, Math.max(0, targetMonth - 1));

    return [
      { values: years, defaultIndex: yearIndex },
      { values: months, defaultIndex: monthIndex }
    ];
  },

  /**
   * 加载列表
   */
  async loadList() {
    if (this.data.inFlight) return;
    this.setData({ inFlight: true, loading: true });
    try {
      // 本页自管 loading（data.loading 驱动骨架），请求层不再叠全屏遮罩
      const res = await ownerApi.getLeaveRequests({ loading: false });
      const list = (Array.isArray(res) ? res : []).map(item => {
        const start = formatBeijing(item.start_date, 'YYYY-MM-DD');
        const end = formatBeijing(item.end_date, 'YYYY-MM-DD');
        const startDate = new Date(start);
        const endDate = new Date(end);
        const days = start && end ? Math.max(1, Math.round((endDate - startDate) / (1000 * 60 * 60 * 24))) : 0;

        return Object.assign({}, item, {
          status_text: STATUS_TEXT[item.status] || item.status || '未知',
          created_at_text: this.formatTime(item.created_at),
          date_range: start && end ? `${start} ~ ${end}` : (start || end || ''),
          days: days,
        });
      });
      this.setData({
        allList: list,
      });
      this.applyFilter();
    } catch (e) {
      console.error('加载闲置申报列表失败', e);
      Toast.fail('加载失败，请重试');
    } finally {
      this.setData({ inFlight: false, loading: false });
    }
  },

  /**
   * 应用年月筛选
   */
  applyFilter() {
    const { allList, filterYear, filterMonth } = this.data;
    if (!filterYear || !filterMonth) {
      this.setData({ list: allList });
      return;
    }
    const filtered = allList.filter(item => {
      const start = formatBeijing(item.start_date, 'YYYY-MM-DD');
      if (!start) return false;
      const d = new Date(start);
      return d.getFullYear() === filterYear && (d.getMonth() + 1) === filterMonth;
    });
    this.setData({ list: filtered });
  },

  /**
   * 显示筛选弹窗
   */
  onShowFilter() {
    // 每次打开都重建列并写入默认定位（已选筛选值优先，其次当前年月），
    // 与 showFilterPopup 同批 setData，保证弹窗创建时即可聚焦到目标年月
    this.setData({
      pickerColumns: this.buildPickerColumns(this.data.filterYear, this.data.filterMonth),
      showFilterPopup: true
    });
  },

  /**
   * 关闭筛选弹窗
   */
  onCloseFilter() {
    this.setData({ showFilterPopup: false });
  },

  /**
   * 筛选确认
   */
  onFilterConfirm(e) {
    const values = e.detail.value;
    const year = values[0];
    const month = values[1];
    this.setData({
      filterYear: year,
      filterMonth: month,
      filterText: `${year}年${month}月`,
      hasFilter: true,
      showFilterPopup: false,
    });
    this.applyFilter();
  },

  /**
   * 重置筛选
   */
  onResetFilter() {
    this.setData({
      filterYear: null,
      filterMonth: null,
      filterText: '全部',
      hasFilter: false,
    });
    this.applyFilter();
  },

  // 格式化创建时间（UTC → 北京时间 YYYY-MM-DD HH:mm）
  formatTime(t) {
    return formatBeijing(t, 'YYYY-MM-DD HH:mm');
  },

  onBack() {
    wx.navigateBack({ delta: 1 });
  },

  async onCancel(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;

    const res = await wx.showModal({
      title: '取消申报',
      content: '确定要取消这条闲置申报吗？',
      confirmColor: '#ee0a24'
    });

    if (res.confirm) {
      try {
        await ownerApi.cancelLeaveRequest(id);
        Toast.success('已取消');
        // 自己的撤销动作不应在返回首页时亮红点，这里补记一次已读
        this.markNoticeRead();
        this.loadList();
      } catch (e) {
        console.error('取消申报失败', e);
        Toast.fail('取消失败，请重试');
      }
    }
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.loadList().finally(() => {
      wx.stopPullDownRefresh();
    });
  },
});
