/**
 * 车位列表页
 * 展示指定区域的车位列表，支持筛选、搜索、分页加载
 */

const { Toast } = require('../../utils/toast');
const { spaceApi, areaApi, pickList } = require('../../utils/api');

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 区域信息
    areaId: '',
    areaName: '',
    
    // 搜索关键词
    searchValue: '',
    
    // 当前筛选状态
    currentFilter: 'all',
    
    // 筛选标签配置
    filterTabs: [
      { key: 'all', label: '全部' },
      { key: 'vacant', label: '未巡检' },
      { key: 'inspected', label: '已巡检' },
      { key: 'mismatch', label: '错配' },
      { key: 'expired', label: '已到期' }
    ],
    
    // 车位列表
    spaceList: [],
    
    // 分页参数
    page: 1,
    pageSize: 30,
    hasMore: true,
    
    // 加载状态
    loading: false,
    
    // 状态颜色映射（统一蓝色系）
    statusColors: {
      vacant: '#999999',      // 未巡检：灰色
      inspected: '#1989fa',   // 已巡检：主蓝色
      mismatch: '#1989fa',    // 错配：深蓝色
      expired: '#666666'      // 已到期：深灰色
    },
    
    // 状态文本映射
    statusText: {
      vacant: '未巡检',
      inspected: '已巡检',
      mismatch: '错配',
      expired: '已到期'
    },
    isRefreshing: false,
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    const { area, areaId } = options;
    
    let areaName = area ? decodeURIComponent(area) : 'A区';
    // 不再强制补"区"：管理员若创建了不含"区"字的名（如 VIP），此处加后缀会导致
    // 前端向后端发 areaName=VIP区，而车位表里 area 是 VIP，匹配 0 行 → 列表恒空。
    // 巡检员辖区配置已规范化，此处原样使用即可。
    
    this.setData({
      areaId: areaId || '',
      areaName: areaName
    });
    
    // 设置导航栏标题
    wx.setNavigationBarTitle({
      title: `${this.data.areaName} - 车位列表`
    });
    
    // 加载车位列表
    this.loadSpaceList();
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 从其他页面返回时刷新数据
    if (this.data.needRefresh) {
      this.refreshList();
      this.setData({ needRefresh: false });
    }
  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onRefresh() {
    this.setData({ isRefreshing: true });
    this.refreshList().finally(() => {
      this.setData({ isRefreshing: false });
    });
  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      this.loadSpaceList();
    }
  },

  /**
   * 刷新列表
   */
  async refreshList() {
    this.setData({
      page: 1,
      hasMore: true,
      spaceList: []
    });
    await this.loadSpaceList();
  },

  /**
   * 加载车位列表
   */
  async loadSpaceList() {
    if (this.data.loading) return;

    this.setData({ loading: true });
    
    // 显示加载提示
    Toast.loading('加载中...');

    try {
      const params = {
        areaId: this.data.areaId,
        areaName: this.data.areaName,  // 添加区域名称参数
        page: this.data.page,
        pageSize: this.data.pageSize,
        keyword: this.data.searchValue
      };

      // 添加筛选条件
      if (this.data.currentFilter !== 'all') {
        params.status = this.data.currentFilter;
      }

      
      // 调用API获取车位列表
      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
      const res = await spaceApi.getList(params, { loading: false });

      // 统一走 pickList：后端分页结构已统一为 { list, pagination }，
      // 兼容逻辑集中在该函数内，页面不再各自判断层级（见 utils/api.js 注释）
      const rawList = pickList(res);

      const list = this.processSpaceData(rawList);

      this.setData({
        spaceList: this.data.page === 1 ? list : [...this.data.spaceList, ...list],
        page: this.data.page + 1,
        hasMore: list.length >= this.data.pageSize
      });
    } catch (error) {
      console.error('spaces页面 - 获取车位列表失败:', error);

      // 生产环境不回退到模拟数据，避免用户对不存在的车位发起巡检/上报
      this.setData({
        spaceList: this.data.page === 1 ? [] : this.data.spaceList,
        hasMore: false
      });
      Toast(error.message || '加载失败，请检查网络');
    } finally {
      this.setData({ loading: false });
      // 隐藏加载提示
      Toast.clear();
    }
  },

  /**
   * 处理车位数据
   * @param {Array} list - 原始车位数据
   * @returns {Array} 处理后的数据
   */
  processSpaceData(list) {
    // 只在开发环境输出一次日志，避免性能问题
    if (list.length > 0 && list[0]) {
    }
    return list.map(item => {
      // 兼容多种字段名
      const space_id = item.space_id || item.spaceId || item.id || item.code || '';
      return {
        ...item,
        space_id: space_id,
        // 确保状态值合法
        status: this.validateStatus(item.status),
        // 格式化时间
        last_inspect_time: item.last_inspect_time || ''
      };
    });
  },

  /**
   * 验证状态值
   * @param {string} status - 状态值
   * @returns {string} 合法的状态值
   */
  validateStatus(status) {
    const validStatuses = ['vacant', 'inspected', 'mismatch', 'expired'];
    return validStatuses.includes(status) ? status : 'vacant';
  },

  /**
   * 搜索输入变化
   * @param {Object} e - 事件对象
   */
  onSearchChange(e) {
    this.setData({ searchValue: e.detail });
  },

  /**
   * 执行搜索
   */
  onSearch() {
    this.refreshList();
  },

  /**
   * 搜索框清空
   */
  onSearchClear() {
    this.setData({ searchValue: '' });
    this.refreshList();
  },

  /**
   * 设置筛选条件
   * @param {Object} e - 事件对象
   */
  setFilter(e) {
    const type = e.currentTarget.dataset.type;
    
    if (this.data.currentFilter === type) return;
    
    this.setData({
      currentFilter: type
    });
    
    this.refreshList();
  },

  /**
   * Tab 切换事件
   * @param {Object} e - 事件对象
   */
  onTabChange(e) {
    const name = e.currentTarget.dataset.name;
    
    if (this.data.currentFilter === name) return;
    
    this.setData({
      currentFilter: name
    });
    
    this.refreshList();
  },

  /**
   * 点击车位
   * @param {Object} e - 事件对象
   */
  onSpaceClick(e) {
    const space = e.currentTarget.dataset.space;

    // 确保参数有值 - processSpaceData 已经处理了字段映射
    const spaceId = space.space_id || '';
    const spaceNumber = spaceId;
    const areaId = this.data.areaId || '';
    const areaName = this.data.areaName || '';


    // 跳转到拍照识别页
    wx.navigateTo({
      url: `/pages/inspect/inspect?space_id=${spaceId}&space_number=${encodeURIComponent(spaceNumber)}&area_id=${areaId}&area_name=${encodeURIComponent(areaName)}`
    });
  },

  /**
   * 获取状态颜色
   * @param {string} status - 状态值
   * @returns {string} 颜色值
   */
  getStatusColor(status) {
    return this.data.statusColors[status] || '#999999';
  },

  /**
   * 获取状态文本
   * @param {string} status - 状态值
   * @returns {string} 状态文本
   */
  getStatusText(status) {
    return this.data.statusText[status] || '未巡检';
  },

  /**
   * 返回上一页
   */
  onBack() {
    wx.navigateBack({
      delta: 1
    });
  }
});
