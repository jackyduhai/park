const { getStorage, setStorage } = require('./utils/storage');
const { messageApi } = require('./utils/api');
const { OfflineManager } = require('./utils/offline');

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
      this.globalData.messageSettings = Object.assign({}, this.globalData.messageSettings, messageSettings);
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

  // 检查并同步待提交记录（统一委托给 OfflineManager，避免双队列各存各的）
  async checkAndSyncPendingRecords() {
    if (!this.globalData.isOnline) return;

    await OfflineManager.autoSyncPendingData();
    this.updatePendingSyncCount();
  },

  // 更新待同步数量（与 OfflineManager 使用同一数据源）
  updatePendingSyncCount() {
    this.globalData.pendingSyncCount = OfflineManager.getPendingInspections().length;
  },

  /*
   * 【已移除「离线缓存车位/区域」整条链，2026-09-17】
   *
   * 删掉的内容：cacheSpacesForOffline() / cacheAreasForOffline()（本文件）
   *           及 OfflineManager.cacheSpaces/getCachedSpaces/cacheAreas/getCachedAreas
   *           （utils/offline.js）与 getStats() 里的 hasCachedSpaces / hasCachedAreas 两个标志位。
   *
   * 判定依据（三层证据，不是「看着没人用」）：
   *   1. 唯一触发点 app.login() 本身是死代码：页面登录时自己 setStorage + 写 globalData，
   *      全仓库 `getApp().login(` / `app.login(` 均为 0 处 ⇒ 缓存写入从未执行过；
   *   2. 唯一消费方无人读：hasCachedSpaces / hasCachedAreas 在全仓库 0 处被读取，
   *      页面只用 getStats() 的 isOnline 与 pendingCount；
   *   3. 调用图可达性分析（根 = 生命周期钩子 + 页面直接调用的方法）判定二者不可达。
   *
   * 另：这条链内部还叠着一次键名不一致 —— app.js 经 storage.setCache 写 parking_cachedSpaces
   *   （还被包成 {value, expire}），读取方却读裸键 cached_spaces，两个键从不相交。
   *   也就是说，即便当初被调用，缓存也读不出来。
   *
   * 若将来要做「离线查看车位/区域」，正确做法是重新设计而不是照搬回来：
   *   ① 触发点放在「进页面且在线」时（不是登录时一次性拉全量，那会给登录加一串请求）；
   *   ② 明确 UI 消费方（离线时展示缓存 + 「数据可能过期」提示），否则又是白写；
   *   ③ 读写都走 OfflineManager，键名只有一套。
   * 本轮改动前的原始实现已归档在 _legacy/miniprogram-20260917-优化前原始版/，可直接取回参考。
   */

  // ==================== 用户相关方法 ====================
  // 【已移除 login / logout / updateUserInfo，2026-09-17】
  // 三者均不可达：登录/退出由页面自行处理（pages/login/login.js 直接 setStorage+写 globalData，
  // pages/user/{index,profile}.js 直接清 storage+reLaunch），全仓库 getApp().login/ 等均 0 处。
  // 注意：删除后 app.js 不再负责登录态写入，新增页面请沿用现有页面的做法，
  // 不要指望 app 上有 login/logout 可调。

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

  // 【已移除 requestMismatchSubscription()，2026-09-17】
  // 不可达：全仓库无调用点（注释里写着「在巡检发现错配时调用」，但巡检端并未接）。
  // 若要做「错配提醒」订阅，需先确认微信订阅消息模板已配置（原代码里的
  // MISMATCH_REMINDER_TEMPLATE_ID 是占位符，未替换为真实模板 ID），再在巡检上报成功后调用。
  // 相关联的 reportSubscription() 保留（它仍被到期提醒订阅链路调用）。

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

  /*
   * 【已移除「本地消息通知」整簇，2026-09-17】
   * 删掉：getMessageSettings / updateMessageSettings / isInspectionNotifyEnabled /
   *      sendLocalNotification / handleMessagePush（共 5 个方法，约 80 行）。
   *
   * 判定依据：调用图可达性分析判定不可达，且逐个外部检索 getApp().xxx 均为 0 处。
   *   · handleMessagePush 是这一簇的唯一入口，注释写着「处理消息推送」，
   *     但全仓库没有任何地方调用它 —— 没有推送回调、没有 socket 监听，等于计划了但没接；
   *   · 它内部再调 sendLocalNotification / isInspectionNotifyEnabled / refreshUnreadCount，
   *     因此这一簇整体不可达；
   *   · sendLocalNotification 的「本地通知」实现其实只是弹一个 3 秒 Toast。
   *
   * 与此相关的现状（保留未动）：真正的消息能力走「消息中心」——
   *   后端 /api/messages/*，小程序 pages/message 用 messageApi 拉列表与未读数，
   *   app.refreshUnreadCount() + updateTabBarBadge() 刷新 tabBar 小红点。这条链是活的。
   *
   * 若将来要做「App 内实时提醒」：应先确定推送通道（微信订阅消息 or 轮询），
   *   再从消息中心复用 refreshUnreadCount，不要照搬这簇只弹 Toast 的假通知。
   */

  // ==================== 通用工具方法 ====================
  // 2026-09-17 死代码整治：本节原有 12 个方法全部删除（previewImage / showToast /
  // showLoading / hideLoading / showModal / navigateTo / redirectTo / reLaunch /
  // navigateBack / makePhoneCall / scanCode，以及再往上的 getNetworkStatus /
  // emitSyncComplete）。判据不是「看着没人用」，而是调用图可达性分析：
  //   根 = 生命周期钩子 + 被页面直接调用的方法；遍历 this.x() 内部调用后不可达即判死。
  // 它们全都是 wx.* 的一行转发，而页面一直在直接调 wx.*（grep `getApp().previewImage`
  // 等均为 0 处），属于「包一层但没人走」的壳。
  //
  // 已保留（可达，勿删）：updateUnreadCount（页面直接调用）、refreshUnreadCount、
  // updateTabBarBadge、checkAndSyncPendingRecords、updatePendingSyncCount、
  // cacheSpacesForOffline 相关链路见下方说明。
  //
  // 需要跳转/提示/预览时，页面请直接用 wx.navigateTo / wx.showModal / wx.previewImage，
  // 或按需引入 utils/toast.js、utils/dialog.js —— 不要再在 app.js 里加转发壳。

  // 【已移除 3 个未使用方法，2026-09-17】原「获取地理位置」「选择图片（相机+相册）」「保存到相册」三个包装方法。
  // 原因：三者全仓零调用点（属死代码），但会触发微信《用户隐私保护指引》的接口声明要求：
  //   · 地理位置接口属强隐私项，除声明外还需在管理后台单独申请接口权限，并配置隐私声明清单；
  //   · 仅写入相册接口同样需在隐私指引中声明。
  // 删除后审核扫描不再标记这两项，只需声明实际使用的「摄像头（拍照/识别）」与「相册（从相册选图）」。
  // 将来若确实需要定位或保存到相册：先完成后台接口权限申请，再恢复实现并同步更新隐私指引。
  // 注：本注释刻意不写出被删接口的 API 标识符，避免隐私扫描把注释文本也计入。
});
