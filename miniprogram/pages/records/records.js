const { Toast } = require('../../utils/toast');
const { inspectApi, pickList, pickTotal } = require('../../utils/api');
const { formatPlateNumber, formatBeijing } = require('../../utils/format');
const { OfflineManager } = require('../../utils/offline');
const {
  startOfToday,
  todayPlus,
  tsToYmd,
  pad2,
  buildDateColumns,
  buildDays,
} = require('../../utils/date');

const app = getApp();

// 日期筛选下限：今天往前一年（查历史巡检记录足够，避免年份列停在组件默认的十年前）
const HISTORY_DAYS = 365;

Page({
  data: {
    // 日期筛选区间。null = 不限日期（全部）
    dateRange: null,
    // 筛选条上显示的文案
    dateRangeLabel: '全部日期',
    // 当前选中的快捷项：all | today | yesterday | last7 | custom
    activeRange: 'all',
    // 快捷筛选项
    quickRanges: [
      { type: 'all', label: '全部' },
      { type: 'today', label: '今天' },
      { type: 'yesterday', label: '昨天' },
      { type: 'last7', label: '近7天' },
    ],

    // 日期选择器（原生 picker-view，自建三列）
    datePickerVisible: false,
    datePickerYears: [],
    datePickerMonths: [],
    datePickerDays: [],
    datePickerIndexes: [0, 0, 0],
    datePickerYear: 0,
    datePickerMonth: 0,
    datePickerDay: 0,
    datePickerPreview: '',
    minDate: 0,
    maxDate: 0,

    // 统计
    stats: {
      total: 0,
      normal: 0,
      mismatch: 0
    },
    
    // 记录列表
    recordList: [],
    loading: false,
    page: 1,
    pageSize: 10,
    hasMore: true,
    totalCount: 0,
    
    // 详情弹窗
    showDetailPopup: false,
    selectedRecord: null,
    
    // 离线模式
    isOnline: true,
    isSyncing: false,
    syncProgress: '',
    pendingSyncCount: 0
  },

  onLoad() {
    const todayTs = startOfToday();
    this.setData({
      maxDate: todayTs,
      minDate: todayPlus(-HISTORY_DAYS),
    }, () => {
      // 确保日期设置完成后再加载统计数据
      if (this.data.isOnline) {
        this.loadStats();
      }
    });
    
    // 检查网络状态
    this.checkNetworkStatus();
    
    // 加载数据
    this.loadRecordList();
    
    // 监听网络状态变化
    this.startNetworkListener();
  },

  onShow() {
    // 刷新待同步数量
    this.updatePendingSyncCount();
    
    // 检查是否需要同步（只在有数据时同步）
    if (this.data.isOnline) {
      this.checkAndSyncPendingRecords();
    }
    
    // 更新 tabBar 配置和选中状态
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      // 调用updateTabBar刷新整个tab列表（解决切换用户类型后tab显示不正确的问题）
      this.getTabBar().updateTabBar();
    }
  },

  onUnload() {
    // 停止网络监听
    this.stopNetworkListener();
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.setData({
      page: 1,
      hasMore: true,
      recordList: []
    });
    this.loadStats();
    this.loadRecordList().finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  // 上拉加载更多
  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      this.loadRecordList();
    }
  },

  // 检查网络状态
  checkNetworkStatus() {
    wx.getNetworkType({
      success: (res) => {
        const isOnline = res.networkType !== 'none';
        this.setData({ isOnline });
        
        if (isOnline) {
          this.loadStats();
        }
      }
    });
  },

  // 开始监听网络状态
  startNetworkListener() {
    // 保存 handler 引用：wx.offNetworkStatusChange 不传参会移除 app 级所有监听器
    this.networkChangeHandler = (res) => {
      this.setData({ isOnline: res.isConnected });

      if (res.isConnected) {
        // 网络恢复，加载数据并同步
        Toast.success('网络已恢复');
        this.loadStats();
        this.checkAndSyncPendingRecords();
      } else {
        // 网络断开
        Toast.fail('网络已断开，进入离线模式');
      }
    };
    wx.onNetworkStatusChange(this.networkChangeHandler);
  },

  // 停止网络监听（只移除本页注册的监听器）
  stopNetworkListener() {
    if (this.networkChangeHandler) {
      wx.offNetworkStatusChange(this.networkChangeHandler);
      this.networkChangeHandler = null;
    }
  },

  // 更新待同步数量（与 OfflineManager 同一数据源）
  updatePendingSyncCount() {
    const { OfflineManager } = require('../../utils/offline');
    this.setData({
      pendingSyncCount: OfflineManager.getPendingInspections().length
    });
  },

  // 检查并同步待提交记录（统一委托给 OfflineManager，与 app.js 一致）
  async checkAndSyncPendingRecords() {
    const { OfflineManager } = require('../../utils/offline');
    if (this.data.isSyncing) return;

    this.setData({ isSyncing: true });

    try {
      const result = await OfflineManager.autoSyncPendingData();

      this.updatePendingSyncCount();

      if (result.synced > 0) {
        Toast.success(`成功同步 ${result.synced} 条记录`);
        // 刷新列表
        this.setData({
          page: 1,
          hasMore: true,
          recordList: []
        });
        this.loadRecordList();
      }

      if (result.failed > 0) {
        Toast.fail(`${result.failed} 条记录同步失败，将自动重试`);
      }
    } finally {
      this.setData({ isSyncing: false });
    }
  },

  /**
   * 把当前日期区间转成请求参数（空区间 = 不传参 = 全部）
   */
  buildDateParams() {
    const range = this.data.dateRange;
    if (!range) return {};
    return { start_date: range.start, end_date: range.end };
  },

  async loadStats() {
    if (!this.data.isOnline) return;
    
    Toast.loading('加载统计...');
    
    try {
      // 调用统计接口，传递当前选择的日期区间
      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，请求层不再叠一层全屏遮罩
      const res = await inspectApi.getStats(this.buildDateParams(), { loading: false });

      this.setData({
        stats: {
          total: res.total || 0,
          normal: res.normal_count || res.normal || 0,
          mismatch: res.mismatch_count || res.mismatch || 0
        }
      });
    } catch (error) {
      console.error('加载统计失败:', error);
    } finally {
      Toast.clear();
    }
  },

  // 加载记录列表
  async loadRecordList() {
    if (this.data.loading) return;

    this.setData({ loading: true });

    // 显示加载提示
    Toast.loading('加载记录...');

    try {
      let list = [];

      if (this.data.isOnline) {
        // 在线模式：从服务器获取
        const params = Object.assign({
          page: this.data.page,
          pageSize: this.data.pageSize,
        }, this.buildDateParams());

        const res = await inspectApi.getList(params, { loading: false });

        // 统一走 pickList（后端分页结构已统一为 { list, pagination }）
        list = pickList(res);
      } else {
        // 离线模式：从本地缓存获取
        list = this.getLocalRecords();
      }


      // 格式化记录
      const formattedList = this.formatRecords(list);

      this.setData({
        recordList: this.data.page === 1 ? formattedList : (this.data.recordList || []).concat(formattedList),
        page: this.data.page + 1,
        hasMore: list.length >= this.data.pageSize,
        totalCount: list.length
      });
    } catch (error) {
      console.error('records页面 - 获取记录失败:', error);
      Toast.fail(error.message || '加载失败');
    } finally {
      this.setData({ loading: false });
      // 隐藏加载提示
      Toast.clear();
    }
  },

  // 从本地获取记录（离线模式）
  //
  // 2026-09-17 修复「读错存储键」缺陷：
  //   原实现读 getStorage('pendingInspections') → 实际键是 parking_pendingInspections，
  //   而写入方 OfflineManager 用的是 pending_inspections（无前缀）。两个键从不相交，
  //   所以离线时本列表恒为空 —— 用户看到「没有记录」，其实队列里躺着待同步的巡检。
  //   现在统一以 OfflineManager 的队列为唯一来源。
  // 同时删掉「已同步记录」那半段读取：对应的 storage.js::cacheInspectionRecords
  //   全仓库零调用，那个键从来没有写入方，读出来必然是空数组。
  getLocalRecords() {
    const pendingRecords = OfflineManager.getPendingInspections().map(item => {
      const data = item.data || {};
      return Object.assign({}, data, {
        isPending: true,
        // 队列项把业务字段放在 data 里；没有巡检时间就退到入队时间，
        // 都没有则留空（formatInspectTime 对空值返回空串，不会显示出错误时间）
        inspect_time: data.inspect_time
          || (item.timestamp ? new Date(item.timestamp).toISOString() : '')
      });
    });

    // 按时间倒序；缺时间的排到最后，避免 new Date('') 产生 NaN 打乱顺序
    pendingRecords.sort((a, b) => {
      const ta = a.inspect_time ? new Date(a.inspect_time).getTime() : 0;
      const tb = b.inspect_time ? new Date(b.inspect_time).getTime() : 0;
      return tb - ta;
    });

    // 分页返回
    const start = (this.data.page - 1) * this.data.pageSize;
    return pendingRecords.slice(start, start + this.data.pageSize);
  },

  // 格式化记录数据
  formatRecords(records) {
    // 使用 api.js 中的 BASE_URL
    const api = require('../../utils/api');
    const baseUrl = api.BASE_URL;
    
    return records.map(item => {
      const inspectTime = item.inspect_time || item.createTime;
      
      // 处理图片URL
      let photoUrl = item.photo_url;
      if (photoUrl && typeof photoUrl === 'string') {
        // 如果是相对路径（以 / 开头但不是 http），拼接完整URL
        if (photoUrl.startsWith('/') && !photoUrl.startsWith('//')) {
          photoUrl = baseUrl + photoUrl;
        }
        // 如果后端返回的是 localhost，替换为实际的 baseUrl
        else if (photoUrl.startsWith('http://localhost') || photoUrl.startsWith('https://localhost')) {
          const path = photoUrl.replace(/^https?:\/\/localhost(:\d+)?/, '');
          photoUrl = baseUrl + path;
        }
        
        // 转换为代理URL - 解决小程序HTTPS限制问题
        if (photoUrl && photoUrl.includes('/storage/inspections/')) {
          const filename = photoUrl.split('/storage/inspections/').pop();
          if (filename) {
            photoUrl = `${baseUrl}/api/inspections/photos/${filename}`;
          }
        }
      }
      
      return Object.assign({}, item, {
        photo_url: photoUrl,
        formattedTime: this.formatInspectTime(inspectTime),
        formattedPlate: item.plate_number ? formatPlateNumber(item.plate_number) : ''
      });
    });
  },

  // 格式化巡检时间（UTC → 北京时间显示）
  // fullFormat: 是否显示完整格式（年-月-日 时:分）
  formatInspectTime(timeStr, fullFormat = false) {
    if (!timeStr) return '';
    const formatted = formatBeijing(timeStr, fullFormat ? 'YYYY年M月D日 HH:mm' : 'MM-DD HH:mm');
    // 解析失败时原样返回，便于排查后端返回的异常格式
    return formatted || timeStr;
  },

  // 打开日期选择器（焦点落在已选日期或今天）
  openDatePicker() {
    const range = this.data.dateRange;
    let focusTs = this.data.maxDate;
    if (range && range.start) {
      const parts = range.start.split('-').map(Number);
      if (parts.length === 3 && !parts.some(isNaN)) {
        focusTs = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
      }
    }
    const cols = buildDateColumns(this.data.minDate, this.data.maxDate, focusTs);
    this.setData({
      datePickerYears: cols.years,
      datePickerMonths: cols.months,
      datePickerDays: cols.days,
      datePickerIndexes: cols.indexes,
      datePickerYear: cols.focusY,
      datePickerMonth: cols.focusM,
      datePickerDay: cols.focusD,
      datePickerPreview: `${cols.focusY}-${pad2(cols.focusM)}-${pad2(cols.focusD)}`,
      datePickerVisible: true,
    });
  },

  // 关闭日期选择器
  onDatePickerClose() {
    this.setData({ datePickerVisible: false });
  },

  /**
   * 原生 picker-view 滚动/点选触发，detail.value 是 [年,月,日] 索引数组。
   * 年或月变化时重算可选日列并夹取日索引。
   */
  onDatePickerViewChange(e) {
    const picked = e.detail.value;
    const yi = picked[0];
    const mi = picked[1];
    const di = picked[2];
    const year = this.data.datePickerYears[yi];
    const month = this.data.datePickerMonths[mi];
    const min = new Date(this.data.minDate);
    const max = new Date(this.data.maxDate);
    const days = buildDays(year, month, min, max);
    let dIdx = di;
    if (dIdx >= days.length) dIdx = days.length - 1;
    const day = days[dIdx];
    this.setData({
      datePickerDays: days,
      datePickerYear: year,
      datePickerMonth: month,
      datePickerDay: day,
      datePickerIndexes: [yi, mi, dIdx],
      datePickerPreview: `${year}-${pad2(month)}-${pad2(day)}`,
    });
  },

  /** 自建工具栏的「确定」：把选中的年月日作为单日筛选条件 */
  onDatePickerConfirm() {
    const { datePickerYear, datePickerMonth, datePickerDay } = this.data;
    this.setData({ datePickerVisible: false });
    if (!datePickerYear) return;
    const date = `${datePickerYear}-${pad2(datePickerMonth)}-${pad2(datePickerDay)}`;
    this.applyDateRange({ start: date, end: date }, 'custom', date);
  },

  /** 空实现，只为让 catch:touchmove 有接收方，阻断滚动穿透 */
  noop() {},

  // 快捷筛选（全部 / 今天 / 昨天 / 近7天）
  onQuickRange(e) {
    const type = e.currentTarget.dataset.type;
    const today = tsToYmd(startOfToday());

    let range = null;
    let label = '全部日期';

    if (type === 'today') {
      range = { start: today, end: today };
      label = `今天 ${today}`;
    } else if (type === 'yesterday') {
      const y = tsToYmd(todayPlus(-1));
      range = { start: y, end: y };
      label = `昨天 ${y}`;
    } else if (type === 'last7') {
      range = { start: tsToYmd(todayPlus(-6)), end: today };
      label = '近7天';
    }

    this.applyDateRange(range, type, label);
  },

  /**
   * 应用日期筛选并刷新列表与统计
   * @param {Object|null} range - { start, end }；null 表示全部
   * @param {string} activeRange - 快捷项标识
   * @param {string} label - 筛选条显示文案
   */
  applyDateRange(range, activeRange, label) {
    this.setData({
      dateRange: range,
      activeRange: activeRange || 'custom',
      dateRangeLabel: label || '全部日期',
      page: 1,
      hasMore: true,
      recordList: []
    });
    this.loadRecordList();
    this.loadStats();
  },

  // 点击记录卡片
  onRecordTap(e) {
    const record = e.currentTarget.dataset.record;
    // 格式化巡检时间用于详情显示（使用完整格式）
    const formattedRecord = Object.assign({}, record, {
      inspect_time_formatted: this.formatInspectTime(record.inspect_time, true)
    });
    this.setData({
      selectedRecord: formattedRecord,
      showDetailPopup: true
    });
  },

  // 关闭详情弹窗
  onDetailPopupClose() {
    this.setData({
      showDetailPopup: false,
      selectedRecord: null
    });
  },

  // 点击照片预览
  onPhotoTap(e) {
    // 阻止事件冒泡
    e.stopPropagation();
    
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    
    // 使用微信预览图片API
    wx.previewImage({
      urls: [url],
      current: url,
      fail: () => {
        Toast.fail('图片预览失败');
      }
    });
  },

  // 图片加载成功处理
  onPhotoLoad(e) {
    // 展示层回调，无需处理
  },

  // 图片加载失败处理 - 尝试使用downloadFile作为备用方案
  onPhotoError(e) {
    const index = e.currentTarget.dataset.index;
    const record = this.data.recordList[index];
    const key = `recordList[${index}].photoLoadError`;
    // 同上：不用计算属性键，改下标赋值（三处调用共用）
    const markLoadError = () => {
      const patch = {};
      patch[key] = true;
      this.setData(patch);
    };
    
    console.warn('图片加载失败，尝试备用加载方案:', {
      index: index,
      photoUrl: record ? record.photo_url : 'unknown',
      error: e.detail || e
    });
    
    // 尝试使用 downloadFile 下载图片
    if (record && record.photo_url) {
      wx.downloadFile({
        url: record.photo_url,
        success: (res) => {
          if (res.statusCode === 200) {
            // 使用本地临时文件路径更新图片
            const tempPath = res.tempFilePath;
            const patch = {};
            patch[`recordList[${index}].photo_url`] = tempPath;
            patch[`recordList[${index}].photoLoadError`] = false;
            this.setData(patch);
          } else {
            console.error('[备用方案] downloadFile返回非200状态码:', res.statusCode);
            markLoadError();
          }
        },
        fail: (err) => {
          console.error('[备用方案] downloadFile失败:', err);
          markLoadError();
        }
      });
    } else {
      markLoadError();
    }
  },

  // 手动同步（供用户手动触发）
  async manualSync() {
    if (!this.data.isOnline) {
      Toast.fail('当前无网络，无法同步');
      return;
    }
    
    // 与离线补传队列同源（2026-09-17 修复：原先读的是另一个从未被写入的键，
    // 导致队列里明明有待同步记录，点「手动同步」却恒提示「没有待同步的记录」）
    const pendingRecords = OfflineManager.getPendingInspections();
    if (pendingRecords.length === 0) {
      Toast.success('没有待同步的记录');
      return;
    }
    
    await this.checkAndSyncPendingRecords();
  }
});
