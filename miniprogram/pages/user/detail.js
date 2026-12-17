const { Toast } = require('../../utils/toast');
const { Dialog } = require('../../utils/dialog');
const { ownerApi, spaceApi } = require('../../utils/api');
const { formatDate, formatPlateNumber } = require('../../utils/format');

/**
 * 租赁详情页
 * 展示车位租赁信息、巡检统计等
 */
Page({
  data: {
    // 页面加载状态
    loading: true,
    // 车位ID
    spaceId: '',
    // 租赁详情数据
    detail: {
      space_id: '',
      area: '',
      status: 'normal',
      remaining_days: 0,
      customer_name: '',
      plate_number: '',
      total_days: 0,
      used_days: 0,
      // 签约时间（原始）
      start_date: '',
      expiry_date: '',
      // 顺延时间（动态计算）
      effective_start_date: '',
      effective_expiry_date: '',
      extended_days: 0,
      monthly_inspections: 0,
      last_inspection_time: '',
      last_inspector: ''
    },
    // 状态配置
    statusConfig: {
      normal: { text: '使用中', color: '#07c160', bgColor: '#e6f7ef' },
      expiring: { text: '即将用完', color: '#ff976a', bgColor: '#fff3e6' },
      expired: { text: '已用完', color: '#ee0a24', bgColor: '#ffe6e8' }
    },
    // 状态栏高度（用于适配自定义导航栏）
    statusBarHeight: 0,
    isRefreshing: false
  },

  /**
   * 页面加载
   * @param {Object} options 页面参数
   */
  onLoad(options) {
    // 获取系统信息，计算状态栏高度
    const systemInfo = wx.getSystemInfoSync();
    const statusBarHeight = systemInfo.statusBarHeight || 0;

    const { spaceId, space_id } = options;
    const id = spaceId || space_id;
    if (id) {
      this.setData({ statusBarHeight: statusBarHeight, spaceId: id });
      this.loadDetail(id);
    } else {
      Toast.fail('参数错误');
      setTimeout(() => {
        wx.navigateBack();
      }, 1500);
    }
  },

  /**
   * 下拉刷新
   */
  onRefresh() {
    this.setData({ isRefreshing: true });
    this.loadDetail(this.data.spaceId).finally(() => {
      this.setData({ isRefreshing: false });
    });
  },

  /**
   * 加载租赁详情
   * @param {string} spaceId 车位ID
   */
  async loadDetail(spaceId) {
    this.setData({ loading: true });
    
    // 显示加载提示
    Toast.loading('加载中...');
    
    try {
      // 调用API获取详情 - 使用车主专用接口 /api/user/spaces/{spaceId}/lease
      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
      const res = await ownerApi.getSpaceDetail(spaceId, { loading: false });
      
      // 处理数据
      const detail = this.processDetailData(res.data || res);
      
      this.setData({
        detail,
        loading: false
      });
    } catch (error) {
      console.error('获取租赁详情失败:', error);
      Toast(error.message || '加载失败，请重试');
      this.setData({ loading: false });
    } finally {
      // 隐藏加载提示
      Toast.clear();
    }
  },

  /**
   * 处理详情数据
   * @param {Object} data 原始数据
   * @returns {Object} 处理后的数据
   */
  processDetailData(data) {
    // 计算状态：后端权威状态优先（terminated=已退租、expired=已过期），
    // 再按剩余可用天数额度细分；不能只看剩余天数（退租的租约剩余天数仍可能 >0）
    let status = 'normal';
    if (data.status === 'terminated' || data.status === 'expired' || data.remaining_days <= 0) {
      status = 'expired';
    } else if (data.remaining_days <= 7) {
      status = 'expiring';
    }

    return {
      space_id: data.space_id || '',
      area: data.area || '',
      status: status,
      remaining_days: data.remaining_days || 0,
      customer_name: data.customer_name || '',
      plate_number: data.plate_number || '',
      plate_number_formatted: formatPlateNumber(data.plate_number),
      total_days: data.total_days || 0,
      used_days: data.used_days || 0,
      // 签约时间（原始）
      start_date: data.start_date || '',
      expiry_date: data.expiry_date || '',
      // 顺延时间（动态计算）
      effective_start_date: data.effective_start_date || data.start_date || '',
      effective_expiry_date: data.effective_expiry_date || data.expiry_date || '',
      extended_days: data.extended_days || 0,
      monthly_inspections: data.monthly_inspections || 0,
      last_inspection_time: data.last_inspection_time || '',
      last_inspector: data.last_inspector || ''
    };
  },

  /**
   * 查看本月巡检记录
   */
  viewMonthlyRecords() {
    const { space_id } = this.data.detail;
    const currentMonth = formatDate(new Date(), 'YYYY-MM');
    
    wx.navigateTo({
      url: `/pages/user/records?space_id=${space_id}&month=${currentMonth}&type=monthly`
    });
  },

  /**
   * 查看历史巡检记录
   */
  viewHistoryRecords() {
    const { space_id } = this.data.detail;
    
    wx.navigateTo({
      url: `/pages/user/records?space_id=${space_id}&type=history`
    });
  },

  /**
   * 联系管理员
   */
  contactAdmin() {
    Dialog.confirm({
      title: '联系管理员',
      message: '是否拨打管理员电话？\n电话：400-888-8888',
      confirmButtonText: '立即拨打',
      cancelButtonText: '取消'
    }).then(() => {
      // 拨打电话
      wx.makePhoneCall({
        phoneNumber: '4008888888',
        success: () => {
        },
        fail: (err) => {
          console.error('拨打电话失败:', err);
        }
      });
    }).catch(() => {
      // 取消
    });
  },

  /**
   * 返回上一页
   */
  goBack() {
    wx.navigateBack();
  }
});
