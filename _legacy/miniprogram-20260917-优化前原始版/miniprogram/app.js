const { getStorage, setStorage, removeStorage } = require('./utils/storage');
const { messageApi, areaApi, spaceApi, pickList } = require('./utils/api');
const { OfflineManager } = require('./utils/offline');
const { Toast } = require('./utils/toast');

App({
  globalData: {
    userInfo: null,
    token: null,
    userRole: null, // 'inspector' 巡检员, 'owner' 车主
    isLogin: false,
    // 离线模式相关
    isOnline: true,
    isSyncing: false,
    pendingSyncCount: 0,
    // 消息通知相关
    unreadCount: 0,
    messageSettings: {
      inspectionNotify: true // 巡检通知开关
    }
  },

  onLaunch() {
    // 检查登录状态
    this.checkLoginStatus();
    
    // 获取系统信息
    this.getSystemInfo();
    
    // 初始化网络状态监听
    this.initNetworkListener();
    
    // 检查网络状态
    this.checkNetworkStatus();
    
    // 初始化消息通知
    this.initMessageNotification();
  },

  onShow() {
    console.log('App Show');
    // 只有登录后才执行这些操作
    if (this.globalData.isLogin) {
      // 应用显示时检查待同步数据
      if (this.globalData.isOnline) {
        this.checkAndSyncPendingRecords();
      }
      // 刷新未读消息数量
      this.refreshUnreadCount();
    }
  },

  onHide() {
    console.log('App Hide');
  },

  // 检查登录状态
  // 注意：不直接设置 isLogin，由登录流程控制，避免过期token导致的问题
  checkLoginStatus() {
    const messageSettings = getStorage('messageSettings');
    
    // 加载消息设置
    if (messageSettings) {
      this.globalData.messageSettings = { ...this.globalData.messageSettings, ...messageSettings };
    }
  },

  // 获取系统信息
  getSystemInfo() {
    wx.getSystemInfo({
      success: (res) => {
        this.globalData.systemInfo = res;
        console.log('系统信息:', res);
      }
    });
  },

  // ==================== 离线模式相关方法 ====================

  // 初始化网络状态监听
  initNetworkListener() {
    wx.onNetworkStatusChange((res) => {
      const wasOffline = !this.globalData.isOnline;
      this.globalData.isOnline = res.isConnected;
      
      if (res.isConnected) {
        console.log('网络已恢复');
        // 网络恢复时自动同步
        this.checkAndSyncPendingRecords();
      } else {
        console.log('网络已断开，进入离线模式');
      }
    });
  },

  // 检查网络状态
  checkNetworkStatus() {
    wx.getNetworkType({
      success: (res) => {
        const isOnline = res.networkType !== 'none';
        this.globalData.isOnline = isOnline;
        console.log('当前网络状态:', isOnline ? '在线' : '离线');
      }
    });
  },

  // 获取当前网络状态
  getNetworkStatus() {
    return this.globalData.isOnline;
  },

  // 检查并同步待提交记录（统一委托给 OfflineManager，避免双队列各存各的）
  async checkAndSyncPendingRecords() {
    if (!this.globalData.isOnline) return;

    await OfflineManager.autoSyncPendingData();
    this.updatePendingSyncCount();
  },

  // 发送同步完成事件
  emitSyncComplete(successCount, failCount) {
    // 获取当前页面
    const pages = getCurrentPages();
    const currentPage = pages[pages.length - 1];
    
    if (currentPage && currentPage.onSyncComplete) {
      currentPage.onSyncComplete({ successCount, failCount });
    }
  },

  // 缓存车位列表（离线使用）
  // 注意：后端车位接口以区域为路径参数（/api/areas/{area}/spaces），
  // 不传区域时遍历所有区域分别缓存（历史 bug：areaId 为 undefined 会请求 /api/areas/unknown/spaces）
  async cacheSpacesForOffline(areaName) {
    const { cacheSpaces } = require('./utils/storage');

    if (!this.globalData.isOnline) return;

    try {
      if (areaName) {
        const res = await spaceApi.getList({ areaName });
        cacheSpaces(pickList(res));
        console.log('车位列表已缓存');
        return;
      }

      const areasRes = await areaApi.getList();
      const areas = pickList(areasRes);
      const allSpaces = [];
      for (const area of areas) {
        try {
          const name = area.area || area.name || area.area_id;
          if (!name) continue;
          const res = await spaceApi.getList({ areaName: name });
          const list = pickList(res);
          allSpaces.push(...list);
        } catch (e) {
          console.error(`缓存区域 ${area.area || area.name} 车位失败:`, e);
        }
      }
      if (allSpaces.length > 0) {
        cacheSpaces(allSpaces);
        console.log(`车位列表已缓存（共 ${allSpaces.length} 个）`);
      }
    } catch (error) {
      console.error('缓存车位列表失败:', error);
    }
  },

  // 缓存区域列表（离线使用）
  async cacheAreasForOffline() {
    const { cacheAreas } = require('./utils/storage');
    
    if (!this.globalData.isOnline) return;
    
    try {
      const res = await areaApi.getList();
      cacheAreas(pickList(res));
      console.log('区域列表已缓存');
    } catch (error) {
      console.error('缓存区域列表失败:', error);
    }
  },

  // 更新待同步数量（与 OfflineManager 使用同一数据源）
  updatePendingSyncCount() {
    this.globalData.pendingSyncCount = OfflineManager.getPendingInspections().length;
  },

  // ==================== 用户相关方法 ====================

  // 登录
  login(userInfo, token) {
    this.globalData.userInfo = userInfo;
    this.globalData.token = token;
    this.globalData.userRole = userInfo.role;
    this.globalData.isLogin = true;
    
    setStorage('token', token);
    setStorage('userInfo', userInfo);
    
    // 登录成功后缓存离线数据
    this.cacheAreasForOffline();
    this.cacheSpacesForOffline();
    
    // 车主登录时请求订阅到期提醒
    if (userInfo.role === 'owner') {
      this.requestExpirySubscription();
    }
  },

  // 退出登录
  logout() {
    this.globalData.userInfo = null;
    this.globalData.token = null;
    this.globalData.userRole = null;
    this.globalData.isLogin = false;
    this.globalData.unreadCount = 0;
    
    removeStorage('token');
    removeStorage('userInfo');
    
    wx.reLaunch({
      url: '/pages/login/login'
    });
  },

  // 更新用户信息
  updateUserInfo(userInfo) {
    this.globalData.userInfo = { ...this.globalData.userInfo, ...userInfo };
    setStorage('userInfo', this.globalData.userInfo);
  },

  // ==================== 消息通知相关方法 ====================

  /**
   * 初始化消息通知
   */
  initMessageNotification() {
    // 检查是否需要请求订阅权限
    this.checkSubscriptionStatus();
  },

  /**
   * 检查订阅状态
   */
  checkSubscriptionStatus() {
    const hasRequestedExpiry = getStorage('hasRequestedExpirySubscription');
    const hasRequestedMismatch = getStorage('hasRequestedMismatchSubscription');
    
    // 如果已经请求过，不再重复请求
    if (hasRequestedExpiry && hasRequestedMismatch) {
      return;
    }
    
    // 延迟检查，避免应用启动时立即弹窗
    setTimeout(() => {
      if (!hasRequestedExpiry && this.globalData.userRole === 'owner') {
        this.requestExpirySubscription();
      }
    }, 3000);
  },

  /**
   * 请求到期提醒订阅
   * 在车主首次登录时调用
   */
  requestExpirySubscription() {
    const hasRequested = getStorage('hasRequestedExpirySubscription');
    if (hasRequested) return;

    // 使用微信订阅消息（一次性订阅）
    wx.requestSubscribeMessage({
      tmplIds: [
        'EXPIRY_REMINDER_TEMPLATE_ID', // 到期提醒模板ID
        'EXPIRY_TODAY_TEMPLATE_ID'     // 到期当天提醒模板ID
      ],
      success: (res) => {
        console.log('订阅结果:', res);
        // 记录已请求
        setStorage('hasRequestedExpirySubscription', true);
        
        // 上报订阅结果到后端
        this.reportSubscription('expiry', res);
      },
      fail: (err) => {
        console.error('订阅请求失败:', err);
      }
    });
  },

  /**
   * 请求错配提醒订阅
   * 在巡检发现错配时调用
   */
  requestMismatchSubscription() {
    const hasRequested = getStorage('hasRequestedMismatchSubscription');
    if (hasRequested) return;

    wx.requestSubscribeMessage({
      tmplIds: [
        'MISMATCH_REMINDER_TEMPLATE_ID' // 错配提醒模板ID
      ],
      success: (res) => {
        console.log('错配提醒订阅结果:', res);
        setStorage('hasRequestedMismatchSubscription', true);
        
        // 上报订阅结果到后端
        this.reportSubscription('mismatch', res);
      },
      fail: (err) => {
        console.error('订阅请求失败:', err);
      }
    });
  },

  /**
   * 上报订阅结果到后端
   * 后端暂无订阅结果上报接口，先记录到本地，避免调用不存在的方法报错
   */
  async reportSubscription(type, result) {
    try {
      const records = getStorage('subscriptionReports') || [];
      records.push({
        type,
        result,
        timestamp: new Date().toISOString()
      });
      // 只保留最近 50 条
      if (records.length > 50) {
        records.splice(0, records.length - 50);
      }
      setStorage('subscriptionReports', records);
    } catch (error) {
      console.error('记录订阅结果失败:', error);
    }
  },

  /**
   * 刷新未读消息数量
   */
  async refreshUnreadCount() {
    if (!this.globalData.isLogin || !this.globalData.isOnline) return;
    
    try {
      // 性能专项（2026-09-14）：这是 onShow 触发的后台静默刷新（只为点 tabBar 小红点），
      // 用默认全屏遮罩会让用户每次切回小程序都被遮一下；此处关掉请求层遮罩。
      const result = await messageApi.getUnreadCount({ loading: false });
      this.globalData.unreadCount = result.count || 0;
      
      // 设置TabBar未读徽标
      this.updateTabBarBadge(result.count || 0);
    } catch (error) {
      console.error('刷新未读数量失败:', error);
    }
  },

  /**
   * 更新未读数量（供页面调用）
   */
  updateUnreadCount(count) {
    this.globalData.unreadCount = count;
    this.updateTabBarBadge(count);
  },

  /**
   * 更新TabBar徽标
   */
  updateTabBarBadge(count) {
    if (count > 0) {
      wx.setTabBarBadge({
        index: 2, // 消息Tab的索引
        text: String(count > 99 ? 99 : count)
      });
    } else {
      wx.removeTabBarBadge({
        index: 2
      });
    }
  },

  /**
   * 获取消息设置
   */
  getMessageSettings() {
    return this.globalData.messageSettings;
  },

  /**
   * 更新消息设置
   */
  updateMessageSettings(settings) {
    this.globalData.messageSettings = { ...this.globalData.messageSettings, ...settings };
    setStorage('messageSettings', this.globalData.messageSettings);
  },

  /**
   * 检查是否开启巡检通知
   */
  isInspectionNotifyEnabled() {
    return this.globalData.messageSettings.inspectionNotify;
  },

  /**
   * 发送本地通知（用于即时提醒）
   */
  sendLocalNotification(options) {
    const { title, content, type = 'info' } = options;
    
    // 显示Toast提示（统一走 utils/toast.js，避免两套实现时长/图标不一致）
    Toast({ message: title || content, icon: 'none', duration: 3000 });
  },

  /**
   * 处理消息推送
   */
  handleMessagePush(message) {
    // 未登录不处理
    if (!this.globalData.isLogin) return;
    
    // 更新未读数量
    this.refreshUnreadCount();
    
    // 根据消息类型处理
    switch (message.type) {
      case 'expiry':
        // 到期提醒 - 不可关闭
        this.sendLocalNotification({
          title: '到期提醒',
          content: message.title,
          type: 'warning'
        });
        break;
      case 'mismatch':
        // 错配提醒 - 不可关闭
        this.sendLocalNotification({
          title: '错配提醒',
          content: message.title,
          type: 'error'
        });
        break;
      case 'inspection':
        // 巡检通知 - 可关闭
        if (this.isInspectionNotifyEnabled()) {
          this.sendLocalNotification({
            title: '巡检通知',
            content: message.title,
            type: 'info'
          });
        }
        break;
      case 'renewal':
        // 续费成功通知 - 不可关闭
        this.sendLocalNotification({
          title: '续费成功',
          content: message.title,
          type: 'success'
        });
        break;
    }
  },

  // ==================== 通用工具方法 ====================

  // 获取当前位置
  getLocation() {
    return new Promise((resolve, reject) => {
      wx.getLocation({
        type: 'gcj02',
        success: resolve,
        fail: reject
      });
    });
  },

  // 选择图片
  chooseImage(options = {}) {
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: options.count || 1,
        mediaType: ['image'],
        sourceType: options.sourceType || ['camera', 'album'],
        success: resolve,
        fail: reject
      });
    });
  },

  // 预览图片
  previewImage(urls, current) {
    wx.previewImage({
      urls: urls,
      current: current || urls[0]
    });
  },

  // 显示提示（统一委托 utils/toast.js）
  showToast(title, icon = 'none', duration = 2000) {
    Toast({ message: title, icon, duration });
  },

  // 显示加载
  showLoading(title = '加载中...') {
    Toast.loading(title);
  },

  // 隐藏加载
  hideLoading() {
    Toast.clear();
  },

  // 显示确认框
  showModal(title, content) {
    return new Promise((resolve) => {
      wx.showModal({
        title,
        content,
        success: (res) => {
          resolve(res.confirm);
        }
      });
    });
  },

  // 页面跳转
  navigateTo(url) {
    wx.navigateTo({ url });
  },

  redirectTo(url) {
    wx.redirectTo({ url });
  },

  reLaunch(url) {
    wx.reLaunch({ url });
  },

  navigateBack(delta = 1) {
    wx.navigateBack({ delta });
  },

  // 拨打电话
  makePhoneCall(phoneNumber) {
    wx.makePhoneCall({ phoneNumber });
  },

  // 保存图片到相册
  saveImageToPhotosAlbum(filePath) {
    return new Promise((resolve, reject) => {
      wx.saveImageToPhotosAlbum({
        filePath,
        success: resolve,
        fail: reject
      });
    });
  },

  // 扫码
  scanCode(onlyFromCamera = false) {
    return new Promise((resolve, reject) => {
      wx.scanCode({
        onlyFromCamera,
        success: resolve,
        fail: reject
      });
    });
  }
});
