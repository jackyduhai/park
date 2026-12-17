const { Toast } = require('../../utils/toast');
const { Dialog } = require('../../utils/dialog');
const { ownerApi, inspectApi, pickList, pickTotal } = require('../../utils/api');
const { formatDate, formatPlateNumber, formatBeijing } = require('../../utils/format');

/**
 * 车主巡检记录页
 * 展示车位的巡检记录列表，支持月份筛选
 */
Page({
  data: {
    // 页面加载状态
    loading: true,
    // 车位ID
    spaceId: '',
    // 当前选中的月份（YYYY-MM格式）；空字符串表示「全部记录」（历史模式）
    currentMonth: '',
    // 是否历史模式（从详情页「历史巡检记录」进入，默认查全部，可再按月筛选）
    isHistoryMode: false,
    // 当前选中的月份显示格式（2026年4月；全部记录模式下为「全部记录」）
    currentMonthDisplay: '',
    // 统计卡片文案（随筛选变化）
    statsLabel: '该月巡检次数',
    // 空状态文案
    emptyText: '该月暂无巡检记录',
    // 月份列表（用于筛选器）
    monthList: [],
    // 是否显示月份选择器
    monthPickerVisible: false,
    // 本月巡检次数统计
    monthlyCount: 0,
    // 巡检记录列表
    recordList: [],
    // 分页参数
    page: 1,
    pageSize: 10,
    hasMore: true,
    // 是否正在加载更多
    loadingMore: false,
    // 管理员电话
    adminPhone: '400-888-8888',
    // 状态栏高度（用于适配自定义导航栏）
    statusBarHeight: 0,
    isRefreshing: false
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 更新 tabBar 配置和选中状态
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      // 调用updateTabBar刷新整个tab列表（解决切换用户类型后tab显示不正确的问题）
      this.getTabBar().updateTabBar();
    }
  },

  /**
   * 页面加载
   * @param {Object} options 页面参数
   */
  onLoad(options) {
    // 获取系统信息，计算状态栏高度
    const systemInfo = wx.getSystemInfoSync();
    const statusBarHeight = systemInfo.statusBarHeight || 0;

    const { spaceId, space_id, month, type } = options;
    const id = spaceId || space_id;

    // 「历史巡检记录」入口（type=history）：默认查全部记录，可在月份选择器里再筛选；
    // 「本月巡检记录」入口（type=monthly）：默认锁定当前月。
    const isHistoryMode = type === 'history';
    const currentMonth = month || (isHistoryMode ? '' : formatDate(new Date(), 'YYYY-MM'));

    // 生成月份列表（历史模式在最前面加「全部记录」选项；最近12个月）
    const monthList = this.generateMonthList(isHistoryMode);

    this.setData({
      statusBarHeight,
      currentMonth,
      isHistoryMode,
      currentMonthDisplay: currentMonth ? this.formatMonthDisplay(currentMonth) : '全部记录',
      statsLabel: currentMonth ? '该月巡检次数' : '累计巡检次数',
      emptyText: currentMonth ? '该月暂无巡检记录' : '暂无巡检记录',
      monthList,
      spaceId: id
    });

    // 加载数据
    if (id) {
      this.loadRecords();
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
    this.setData({ isRefreshing: true, page: 1, hasMore: true, recordList: [] });
    this.loadRecords().finally(() => {
      this.setData({ isRefreshing: false });
    });
  },

  /**
   * 上拉加载更多
   */
  onReachBottom() {
    if (this.data.hasMore && !this.data.loadingMore) {
      this.loadMoreRecords();
    }
  },

  /**
   * 生成月份列表（最近12个月；includeAll 时在最前面加「全部记录」选项）
   * @param {boolean} includeAll 是否包含「全部记录」选项
   * @returns {Array} 月份列表
   */
  generateMonthList(includeAll = false) {
    const list = [];
    const now = new Date();

    if (includeAll) {
      list.push({ value: '', label: '全部记录', year: 0, month: '' });
    }

    for (let i = 0; i < 12; i++) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = date.getFullYear();
      const month = date.getMonth() + 1;  // 不需要补零
      const monthPadded = String(month).padStart(2, '0');
      const value = `${year}-${monthPadded}`;
      const label = i === 0 ? '本月' : (i === 1 ? '上月' : `${year}年${month}月`);
      
      list.push({
        value: value,
        label: label,
        year: year,
        month: monthPadded
      });
    }
    
    return list;
  },

  /**
   * 格式化月份显示（2026-04 -> 2026年4月）
   */
  formatMonthDisplay(monthStr) {
    if (!monthStr) return '';
    const parts = monthStr.split('-');
    const year = parts[0];
    const month = parts[1];
    if (year && month) {
      return `${year}年${parseInt(month)}月`;
    }
    return monthStr;
  },

  /**
   * 加载巡检记录
   */
  async loadRecords() {
    this.setData({ loading: true });
    
    // 显示加载提示
    Toast.loading('加载中...');
    
    try {
      const params = {
        space_id: this.data.spaceId,
        page: 1,
        pageSize: this.data.pageSize
      };
      // 月份为空表示查全部（后端 month 参数可空）
      if (this.data.currentMonth) {
        params.month = this.data.currentMonth;
      }

      // 调用车主视角的巡检记录接口
      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
      const res = await ownerApi.getInspectRecords(params, { loading: false });

      // 统一走 pickList / pickTotal：后端分页结构已统一为 { list, pagination }
      //（兼容逻辑集中在这两个函数里，见 utils/api.js 注释）
      const list = pickList(res);

      // 处理记录数据
      const records = this.processRecords(list);

      this.setData({
        recordList: records,
        monthlyCount: pickTotal(res),
        page: 2,
        hasMore: list.length >= this.data.pageSize,
        loading: false
      });
    } catch (error) {
      console.error('获取巡检记录失败:', error);
      Toast(error.message || '加载失败，请重试');
      this.setData({ loading: false });
    } finally {
      // 隐藏加载提示
      Toast.clear();
    }
  },

  /**
   * 加载更多记录
   */
  async loadMoreRecords() {
    if (this.data.loadingMore) return;
    
    this.setData({ loadingMore: true });
    
    // 显示加载提示
    Toast.loading('加载更多...');
    
    try {
      const params = {
        space_id: this.data.spaceId,
        page: this.data.page,
        pageSize: this.data.pageSize
      };
      if (this.data.currentMonth) {
        params.month = this.data.currentMonth;
      }

      // 调用车主视角的巡检记录接口
      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
      const res = await ownerApi.getInspectRecords(params, { loading: false });

      // 统一走 pickList（后端分页结构已统一为 { list, pagination }）
      const list = pickList(res);

      // 处理记录数据
      const records = this.processRecords(list);

      this.setData({
        recordList: (this.data.recordList || []).concat(records),
        page: this.data.page + 1,
        hasMore: list.length >= this.data.pageSize,
        loadingMore: false
      });
    } catch (error) {
      console.error('加载更多记录失败:', error);
      Toast(error.message || '加载失败');
      this.setData({ loadingMore: false });
    } finally {
      // 隐藏加载提示
      Toast.clear();
    }
  },

  /**
   * 处理巡检记录数据
   * @param {Array} list 原始记录列表
   * @returns {Array} 处理后的记录列表
   */
  processRecords(list) {
    // 使用 api.js 中的 BASE_URL 处理图片URL
    const api = require('../../utils/api');
    const baseUrl = api.BASE_URL;
    
    return list.map(item => {
      // 时间展示统一走 utils/format.js 的 formatBeijing（与巡检端记录页同一口径）
      const dateTime = formatBeijing(item.inspect_time, 'YYYY年M月D日 HH:mm');
      
      // 处理图片URL
      let photoUrl = item.photo_url || item.photoUrl || '';
      const originalPhotoUrl = photoUrl;
      if (photoUrl && typeof photoUrl === 'string') {
        // 如果是相对路径，拼接完整URL
        if (photoUrl.startsWith('/') && !photoUrl.startsWith('//')) {
          photoUrl = baseUrl + photoUrl;
        }
        // 如果后端返回的是 localhost，替换为实际的 baseUrl
        else if (photoUrl.startsWith('http://localhost') || photoUrl.startsWith('https://localhost')) {
          const path = photoUrl.replace(/^https?:\/\/localhost(:\d+)?/, '');
          photoUrl = baseUrl + path;
        }
        // 本地文件路径（未上传到服务器），标记为空
        else if (photoUrl.startsWith('http://usr/') || photoUrl.startsWith('file://') || photoUrl.startsWith('wxfile://')) {
          console.warn(`[图片URL处理] 本地路径无法显示: ${photoUrl}`);
          photoUrl = ''; // 本地路径在列表中无法显示
        }
        
        // 转换为代理URL - 解决小程序HTTPS限制问题
        if (photoUrl && photoUrl.includes('/storage/inspections/')) {
          const filename = photoUrl.split('/storage/inspections/').pop();
          if (filename) {
            photoUrl = `${baseUrl}/api/inspections/photos/${filename}`;
          }
        }
      }
      
      // 调试日志
      if (photoUrl) {
      }
      
      // 处理巡检员名称
      // 后端可能返回的字段：inspector.name, inspector_name, inspectorName
      let inspectorName = item.inspector?.name || item.inspector_name || item.inspectorName;
      if (!inspectorName || inspectorName === '未知' || inspectorName.trim() === '') {
        inspectorName = '巡检员工';
      }
      
      return Object.assign({}, item, {
        inspection_id: item.inspection_id || item.id,
        // 格式化日期时间：2026年4月14日 14:30
        dateTime,
        // 格式化车牌号
        plate_number_formatted: formatPlateNumber(item.plate_number),
        // 巡检员姓名
        inspector_name: inspectorName,
        // 照片URL
        photo_url: photoUrl
      });
    });
  },

  /**
   * 显示月份选择器
   */
  openMonthPicker() {
    this.setData({ monthPickerVisible: true });
  },

  /**
   * 关闭月份选择器
   */
  closeMonthPicker() {
    this.setData({ monthPickerVisible: false });
  },

  /**
   * 选择月份
   * @param {Object} e 事件对象
   */
  onMonthSelect(e) {
    const { value } = e.currentTarget.dataset;

    this.setData({
      currentMonth: value,
      currentMonthDisplay: value ? this.formatMonthDisplay(value) : '全部记录',
      statsLabel: value ? '该月巡检次数' : '累计巡检次数',
      emptyText: value ? '该月暂无巡检记录' : '暂无巡检记录',
      monthPickerVisible: false,
      page: 1,
      hasMore: true,
      recordList: []
    });
    
    // 重新加载数据
    this.loadRecords();
  },

  /**
   * 图片加载成功
   * @param {Object} e 事件对象
   */
  onImageLoad(e) {
    const { index } = e.currentTarget.dataset;
    const record = this.data.recordList[index];
  },

  /**
   * 图片加载失败
   * @param {Object} e 事件对象
   */
  onImageError(e) {
    const { index } = e.currentTarget.dataset;
    const record = this.data.recordList[index];
    console.error(`[图片加载失败] 索引: ${index}, URL: ${record?.photo_url}`, e.detail);

    if (!record) return;

    // 性能专项（2026-09-14）：改为「按索引路径」局部更新。
    // 原实现是改 recordList[index] 后 setData({ recordList })——
    // 为翻转一张图的标记，把整份列表（可能上百条、每条含照片 URL）重新传输一次。
    const setPhotoState = (patch) => {
      const data = {};
      Object.keys(patch).forEach((k) => {
        data[`recordList[${index}].${k}`] = patch[k];
      });
      this.setData(data);
    };

    // 尝试使用 downloadFile 作为备用方案
    if (record.photo_url) {
      wx.downloadFile({
        url: record.photo_url,
        success: (res) => {
          if (res.statusCode === 200) {
            // 使用本地临时文件路径更新图片
            setPhotoState({ photo_url: res.tempFilePath, photoLoadError: false });
          } else {
            console.error('[备用方案] downloadFile返回非200状态码:', res.statusCode);
            setPhotoState({ photoLoadError: true });
          }
        },
        fail: (err) => {
          console.error('[备用方案] downloadFile失败:', err);
          setPhotoState({ photoLoadError: true });
        }
      });
    } else {
      setPhotoState({ photoLoadError: true });
    }
  },

  /**
   * 预览照片
   * @param {Object} e 事件对象
   */
  previewImage(e) {
    const { url } = e.currentTarget.dataset;
    
    if (!url) {
      Toast('暂无照片');
      return;
    }
    
    // 收集所有照片URL
    const urls = this.data.recordList
      .filter(item => item.photo_url)
      .map(item => item.photo_url);
    
    wx.previewImage({
      current: url,
      urls: urls.length > 0 ? urls : [url]
    });
  },

  /**
   * 联系管理员
   */
  contactAdmin() {
    Dialog.confirm({
      title: '联系管理员',
      message: `是否拨打管理员电话？\n电话：${this.data.adminPhone}`,
      confirmButtonText: '立即拨打',
      cancelButtonText: '取消'
    }).then(() => {
      // 拨打电话
      wx.makePhoneCall({
        phoneNumber: this.data.adminPhone.replace(/-/g, ''),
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
