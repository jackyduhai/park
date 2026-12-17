// pages/my-reports/my-reports.js
const { Toast } = require('../../utils/toast');
const { get } = require('../../utils/api');
const { formatBeijing } = require('../../utils/format');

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
    inFlight: false, // 请求守卫标志
  },

  onLoad() {
    this.loadList();
  },

  onShow() {
    // 防止 onLoad 已触发 loadList 时 onShow 又发一次请求
    if (this.data.inFlight) return;

    // 从闲置上报返回时刷新列表，查看最新状态
    this.loadList();
  },

  async loadList() {
    if (this.data.inFlight) return;
    this.setData({ inFlight: true, loading: true });
    try {
      // 响应拦截器已解包信封：成功时直接返回 data 数组，失败时 reject
      const res = await get('/api/inspector/leave-requests');
      const list = (Array.isArray(res) ? res : []).map(item => Object.assign({}, item, {
        status_text: STATUS_TEXT[item.status] || item.status || '未知',
        created_at_text: this.formatTime(item.created_at),
        date_range: this.formatDateRange(item.start_date, item.end_date),
      }));
      this.setData({ list });
    } catch (e) {
      console.error('加载上报列表失败', e);
      Toast.fail('加载失败，请重试');
    } finally {
      this.setData({ inFlight: false, loading: false });
    }
  },

  // 格式化日期区间（UTC → 北京时间 YYYY-MM-DD）
  formatDateRange(start, end) {
    const s = formatBeijing(start, 'YYYY-MM-DD');
    const e = formatBeijing(end, 'YYYY-MM-DD');
    return s && e ? `${s} ~ ${e}` : (s || e || '');
  },

  // 格式化创建时间（UTC → 北京时间 YYYY-MM-DD HH:mm）
  formatTime(t) {
    return formatBeijing(t, 'YYYY-MM-DD HH:mm');
  },

  onBack() {
    wx.navigateBack({ delta: 1 });
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.loadList().finally(() => {
      wx.stopPullDownRefresh();
    });
  },
});
