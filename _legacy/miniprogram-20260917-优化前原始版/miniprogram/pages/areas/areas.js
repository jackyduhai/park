/**
 * 区域选择页逻辑
 * 巡检员选择负责区域，查看各区域巡检进度
 * 支持下拉刷新、离线提示、区域跳转等功能
 */

const { Toast } = require('../../utils/toast');
const { areaApi } = require('../../utils/api');
const { getStorage } = require('../../utils/storage');

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 用户信息
    userInfo: {
      name: '',
      employeeId: '',
      avatar: ''
    },
    // 当前日期信息
    currentDate: {
      yearMonth: '',
      day: '',
      weekDay: ''
    },
    // 区域列表
    areas: [],
    // 是否加载中
    isLoading: false,
    // 是否离线状态
    isOffline: false
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    // 初始化日期显示
    this.initCurrentDate();
    // 加载用户信息
    this.loadUserInfo();
    // 性能专项（2026-09-14）：首屏由 onLoad 负责加载，标记一下让紧随其后的 onShow 不再重复拉一次
    this._skipNextShowReload = true;
    // 加载区域列表
    this.loadAreas().catch(err => {
      console.error('页面加载区域失败:', err);
    });
  },

  /**
   * 生命周期函数--监听页面初次渲染完成
   */
  onReady() {

  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 性能专项（2026-09-14）：首次进入时 onLoad 已加载，此处不再重复请求（原先首屏双发）。
    // 只有「从子页返回」才刷新；loadAreas 内部有 in-flight 守卫，不会与其它入口并发叠加。
    if (this._skipNextShowReload) {
      this._skipNextShowReload = false;
    } else {
      this.loadAreas();
    }
    
    // 更新 tabBar 配置和选中状态
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      // 调用updateTabBar刷新整个tab列表（解决切换用户类型后tab显示不正确的问题）
      this.getTabBar().updateTabBar();
    }
  },

  /**
   * 生命周期函数--监听页面隐藏
   */
  onHide() {

  },

  /**
   * 生命周期函数--监听页面卸载
   */
  onUnload() {

  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   * 支持下拉刷新区域数据
   */
  onPullDownRefresh() {
    this.loadAreas().then(() => {
      wx.stopPullDownRefresh();
      Toast({
        message: '刷新成功',
        position: 'middle',
        duration: 1500
      });
    }).catch(() => {
      wx.stopPullDownRefresh();
    });
  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom() {

  },

  /**
   * 用户点击右上角分享
   */
  onShareAppMessage() {

  },

  /**
   * 初始化当前日期显示
   * 格式化年月日、星期信息
   */
  initCurrentDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    const weekDays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    const weekDay = weekDays[now.getDay()];

    this.setData({
      currentDate: {
        fullDate: `${year}年${month}月${day}日`,
        weekDay: weekDay
      }
    });
  },

  /**
   * 加载用户信息
   * 从本地存储中获取用户信息
   */
  loadUserInfo() {
    const userInfo = getStorage('userInfo', {});
    this.setData({
      userInfo: {
        name: userInfo.name || userInfo.nickName || '巡检员',
        employeeId: userInfo.employeeId || userInfo.id || '--',
        avatar: userInfo.avatar_url || userInfo.avatar || userInfo.avatarUrl || ''
      }
    });
  },

  /**
   * 加载区域列表（带 in-flight 守卫）
   * 性能专项（2026-09-14）：onLoad / onShow / 下拉刷新三处都会调用同一方法，
   * 加守卫后并发调用只发一次请求，后到的复用同一个 Promise。
   * @returns {Promise} 加载完成的Promise
   */
  loadAreas() {
    if (this._loadingAreas) return this._loadingAreas;
    this._loadingAreas = this._doLoadAreas().finally(() => {
      this._loadingAreas = null;
    });
    return this._loadingAreas;
  },

  async _doLoadAreas() {
    // 设置加载状态
    this.setData({ isLoading: true, isOffline: false });

    // 性能专项：此处原先再叠一层 Toast.loading，与请求层的全屏遮罩重复，已移除（反馈由请求层统一给）
    try {
      // 调用API获取区域列表
      const areas = await areaApi.getList();

      // 处理区域数据，确保每个区域都有进度信息
      const processedAreas = this.processAreaData(areas);

      // 更新数据
      this.setData({
        areas: processedAreas,
        isLoading: false,
        isOffline: false
      });

      return Promise.resolve();

    } catch (error) {
      console.error('加载区域列表失败:', error);

      // 判断是否为网络错误
      const isNetworkError = error.message && (
        error.message.includes('网络') ||
        error.message.includes('请求失败') ||
        error.message.includes('timeout')
      );

      this.setData({
        isLoading: false,
        isOffline: isNetworkError
      });

      // 如果不是网络错误，显示错误提示
      if (!isNetworkError) {
        Toast(error.message || '加载失败，请重试');
      }

      return Promise.reject(error);
    }
  },

  /**
   * 处理区域数据
   * 确保每个区域都有完整的统计数据
   * @param {Array} areas - 原始区域数据
   * @returns {Array} 处理后的区域数据
   */
  processAreaData(areas) {
    if (!Array.isArray(areas)) {
      console.warn('区域数据不是数组:', areas);
      return [];
    }


    // 使用 Map 来去重，key 为区域名称（保持"区"字后缀的标准格式）
    const areaMap = new Map();
    
    areas.forEach((area, index) => {
      // 获取原始名称
      const rawName = area.name || area.area || area.code || '未知区域';
      // 后端已标准化区域名称格式，直接使用，不再添加"区"字
      let areaName = rawName.trim();
      
      // 确保有默认值 - 后端返回的是 inspected_today 和 pending_today
      const totalSpaces = area.total_spaces || area.totalSpaces || area.total || 0;
      const inspectedToday = area.inspected_today || area.inspectedToday || area.inspected || 0;
      const pendingToday = area.pending_today || area.pendingToday || (totalSpaces - inspectedToday) || 0;
      
      
      // 如果已经存在这个区域，合并数据
      if (areaMap.has(areaName)) {
        const existing = areaMap.get(areaName);
        existing.total_spaces += parseInt(totalSpaces) || 0;
        existing.inspected_count += parseInt(inspectedToday) || 0;
        existing.pending_count = existing.total_spaces - existing.inspected_count;
        // 重新计算进度
        if (existing.total_spaces > 0) {
          existing.progress = Math.round((existing.inspected_count / existing.total_spaces) * 100);
        }
      } else {
        // 计算进度百分比
        let progress = 0;
        if (totalSpaces > 0) {
          progress = Math.round((inspectedToday / totalSpaces) * 100);
        }
        
        // 使用第一个区域的id，如果没有则使用区域名
        const areaId = area.id || area.code || areaName;
        
        areaMap.set(areaName, {
          id: areaId,
          name: areaName,
          area: areaName,
          total_spaces: parseInt(totalSpaces) || 0,
          inspected_count: parseInt(inspectedToday) || 0,  // 前端使用 inspected_count
          pending_count: parseInt(pendingToday) || 0,       // 前端使用 pending_count
          progress: progress
        });
      }
    });
    
    const result = Array.from(areaMap.values());
    return result;
  },

  /**
   * 选择区域
   * 点击区域卡片时触发，跳转到车位列表页
   * @param {object} e - 事件对象
   */
  onSelectArea(e) {
    const area = e.currentTarget.dataset.area;

    if (!area || !area.area) {
      Toast({
        message: '区域信息错误',
        position: 'middle',
        duration: 2000
      });
      return;
    }

    // 跳转到车位列表页，传递区域参数
    wx.navigateTo({
      url: `/pages/spaces/spaces?area=${encodeURIComponent(area.area)}&areaId=${area.id || ''}`,
      success: () => {
      },
      fail: (err) => {
        console.error('跳转失败:', err);
        Toast({
          message: '页面跳转失败',
          position: 'middle',
          duration: 2000
        });
      }
    });
  },

  /**
   * 重试加载
   * 点击离线提示的重试按钮时触发
   */
  onRetry() {
    Toast({
      message: '正在重试...',
      position: 'middle',
      duration: 1000
    });

    this.loadAreas();
  },

  /**
   * 获取区域状态标签
   * 根据巡检进度返回对应的状态
   * @param {number} progress - 进度百分比
   * @returns {string} 状态标签
   */
  getAreaStatus(progress) {
    if (progress === 100) {
      return 'completed';
    } else if (progress > 0) {
      return 'inprogress';
    } else {
      return 'pending';
    }
  },

  /**
   * 获取区域状态文本
   * @param {number} progress - 进度百分比
   * @returns {string} 状态文本
   */
  getAreaStatusText(progress) {
    if (progress === 100) {
      return '已完成';
    } else if (progress > 0) {
      return '进行中';
    } else {
      return '未开始';
    }
  },

  // 跳转到闲置上报页面
  onIdleReport() {
    wx.navigateTo({
      url: '/pages/idle-report/idle-report',
    });
  },

  // 跳转到我的上报列表页面
  onMyReports() {
    wx.navigateTo({
      url: '/pages/my-reports/my-reports',
    });
  },
});
