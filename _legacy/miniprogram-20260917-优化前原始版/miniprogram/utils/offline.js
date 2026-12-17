/**
 * 离线模式工具模块
 * 提供网络状态监听、本地缓存存储/读取、网络恢复自动同步等功能
 */

// 缓存键名常量
const STORAGE_KEYS = {
  NETWORK_STATUS: 'network_status',
  PENDING_INSPECTIONS: 'pending_inspections',
  LAST_SYNC_TIME: 'last_sync_time',
  CACHED_SPACES: 'cached_spaces',
  CACHED_AREAS: 'cached_areas'
};

// 离线模式管理器
const OfflineManager = {
  // 网络状态
  isOnline: true,

  // 同步状态
  isSyncing: false,

  // 网络状态监听器
  networkStatusListener: null,

  // 网络恢复回调队列
  onNetworkResumeCallbacks: [],

  /**
   * 初始化离线模式管理器
   */
  init() {
    // 获取当前网络状态
    this.checkNetworkStatus();

    // 监听网络状态变化
    this.startNetworkStatusListener();

    console.log('[OfflineManager] 初始化完成');
  },

  /**
   * 检查当前网络状态
   */
  checkNetworkStatus() {
    wx.getNetworkType({
      success: (res) => {
        const networkType = res.networkType;
        this.isOnline = networkType !== 'none';
        this.saveNetworkStatus(this.isOnline);
        console.log(`[OfflineManager] 当前网络状态: ${networkType}, 在线: ${this.isOnline}`);
      },
      fail: (err) => {
        console.error('[OfflineManager] 获取网络状态失败:', err);
        // 默认假设在线，让请求失败时再处理
        this.isOnline = true;
      }
    });
  },

  /**
   * 开始监听网络状态变化
   */
  startNetworkStatusListener() {
    // 如果已有监听器，先停止
    if (this.networkStatusListener) {
      this.stopNetworkStatusListener();
    }

    // 设置网络状态监听
    this.networkStatusListener = (res) => {
      const wasOnline = this.isOnline;
      this.isOnline = res.isConnected;
      this.saveNetworkStatus(this.isOnline);

      console.log(`[OfflineManager] 网络状态变化: ${res.networkType}, 在线: ${this.isOnline}`);

      // 如果从离线变为在线，触发自动同步
      if (!wasOnline && this.isOnline) {
        console.log('[OfflineManager] 网络恢复，开始自动同步');
        this.triggerNetworkResumeCallbacks();
        this.autoSyncPendingData();
      }
    };

    wx.onNetworkStatusChange(this.networkStatusListener);
  },

  /**
   * 停止监听网络状态变化
   */
  stopNetworkStatusListener() {
    if (this.networkStatusListener) {
      wx.offNetworkStatusChange(this.networkStatusListener);
      this.networkStatusListener = null;
    }
  },

  /**
   * 保存网络状态到本地缓存
   * @param {boolean} isOnline - 是否在线
   */
  saveNetworkStatus(isOnline) {
    try {
      wx.setStorageSync(STORAGE_KEYS.NETWORK_STATUS, {
        isOnline,
        timestamp: Date.now()
      });
    } catch (e) {
      console.error('[OfflineManager] 保存网络状态失败:', e);
    }
  },

  /**
   * 获取保存的网络状态
   * @returns {Object|null} 网络状态对象
   */
  getSavedNetworkStatus() {
    try {
      return wx.getStorageSync(STORAGE_KEYS.NETWORK_STATUS);
    } catch (e) {
      console.error('[OfflineManager] 获取网络状态失败:', e);
      return null;
    }
  },

  /**
   * 注册网络恢复回调
   * @param {Function} callback - 回调函数
   */
  onNetworkResume(callback) {
    if (typeof callback === 'function') {
      this.onNetworkResumeCallbacks.push(callback);
    }
  },

  /**
   * 移除网络恢复回调
   * @param {Function} callback - 回调函数
   */
  offNetworkResume(callback) {
    const index = this.onNetworkResumeCallbacks.indexOf(callback);
    if (index > -1) {
      this.onNetworkResumeCallbacks.splice(index, 1);
    }
  },

  /**
   * 触发网络恢复回调
   */
  triggerNetworkResumeCallbacks() {
    this.onNetworkResumeCallbacks.forEach(callback => {
      try {
        callback();
      } catch (e) {
        console.error('[OfflineManager] 执行网络恢复回调失败:', e);
      }
    });
  },

  /**
   * 缓存巡检记录到本地
   * @param {Object} inspectionData - 巡检数据
   * @returns {string} 缓存ID
   */
  cacheInspection(inspectionData) {
    try {
      const cacheId = `inspection_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      // 关键：入队时就固定 request_id 并持久化。
      // 后端 POST /api/inspections 依赖 request_id 做幂等去重（唯一索引 + 预检），
      // 离线补传若不带该字段，网络超时后的重试会在服务端重复落库、并重复扣减额度。
      const data = Object.assign({}, inspectionData);
      if (!data.request_id) {
        const spaceId = data.spaceId || data.space_id || 'unknown';
        const plate = data.plateNumber || data.plate_number || 'unknown';
        data.request_id = `offline_${spaceId}_${plate}_${Date.now()}`;
      }

      const cachedData = {
        id: cacheId,
        data,
        timestamp: Date.now(),
        synced: false,
        retryCount: 0
      };

      // 获取已有的待同步数据
      let pendingInspections = this.getPendingInspections();
      pendingInspections.push(cachedData);

      // 保存到本地存储
      wx.setStorageSync(STORAGE_KEYS.PENDING_INSPECTIONS, pendingInspections);

      console.log(`[OfflineManager] 巡检记录已缓存: ${cacheId}`);
      return cacheId;
    } catch (e) {
      console.error('[OfflineManager] 缓存巡检记录失败:', e);
      return null;
    }
  },

  /**
   * 获取待同步的巡检记录
   * @returns {Array} 待同步的巡检记录数组
   */
  getPendingInspections() {
    try {
      return wx.getStorageSync(STORAGE_KEYS.PENDING_INSPECTIONS) || [];
    } catch (e) {
      console.error('[OfflineManager] 获取待同步巡检记录失败:', e);
      return [];
    }
  },

  /**
   * 更新巡检记录同步状态
   * @param {string} cacheId - 缓存ID
   * @param {boolean} synced - 是否已同步
   * @param {Object} serverResponse - 服务器响应
   */
  updateInspectionStatus(cacheId, synced, serverResponse = null) {
    try {
      let pendingInspections = this.getPendingInspections();
      const index = pendingInspections.findIndex(item => item.id === cacheId);

      if (index > -1) {
        if (synced) {
          // 已同步，从待同步列表中移除
          pendingInspections.splice(index, 1);
        } else {
          // 同步失败，增加重试次数
          pendingInspections[index].retryCount++;
          pendingInspections[index].lastError = serverResponse;
        }

        wx.setStorageSync(STORAGE_KEYS.PENDING_INSPECTIONS, pendingInspections);
      }
    } catch (e) {
      console.error('[OfflineManager] 更新巡检记录状态失败:', e);
    }
  },

  /**
   * 移除已同步的巡检记录
   * @param {string} cacheId - 缓存ID
   */
  removeSyncedInspection(cacheId) {
    this.updateInspectionStatus(cacheId, true);
  },

  /**
   * 清空所有待同步的巡检记录
   */
  clearPendingInspections() {
    try {
      wx.removeStorageSync(STORAGE_KEYS.PENDING_INSPECTIONS);
      console.log('[OfflineManager] 已清空所有待同步巡检记录');
    } catch (e) {
      console.error('[OfflineManager] 清空待同步巡检记录失败:', e);
    }
  },

  /**
   * 自动同步待提交的数据
   * @returns {Promise<Object>} 同步结果
   */
  async autoSyncPendingData() {
    if (this.isSyncing) {
      console.log('[OfflineManager] 同步正在进行中，跳过本次同步');
      return { success: false, message: '同步正在进行中' };
    }

    if (!this.isOnline) {
      console.log('[OfflineManager] 当前离线，无法同步');
      return { success: false, message: '当前离线' };
    }

    const pendingInspections = this.getPendingInspections();
    if (pendingInspections.length === 0) {
      console.log('[OfflineManager] 没有待同步的数据');
      return { success: true, message: '没有待同步的数据', synced: 0 };
    }

    this.isSyncing = true;
    console.log(`[OfflineManager] 开始同步 ${pendingInspections.length} 条待提交数据`);

    const results = {
      success: true,
      synced: 0,
      failed: 0,
      errors: []
    };

    // 过滤出未同步且重试次数小于3次的数据
    const syncQueue = pendingInspections.filter(item => !item.synced && item.retryCount < 3);

    for (const item of syncQueue) {
      try {
        // 调用API提交数据（api.js 封装：失败会 reject，resolve 即成功）
        await this.syncInspectionToServer(item.data);

        this.removeSyncedInspection(item.id);
        results.synced++;
        console.log(`[OfflineManager] 同步成功: ${item.id}`);
      } catch (error) {
        this.updateInspectionStatus(item.id, false, { message: error.message });
        results.failed++;
        results.errors.push({ id: item.id, error: error.message });
        console.error(`[OfflineManager] 同步失败: ${item.id}`, error.message);
      }
    }

    // 更新最后同步时间
    wx.setStorageSync(STORAGE_KEYS.LAST_SYNC_TIME, Date.now());

    this.isSyncing = false;

    console.log(`[OfflineManager] 同步完成: 成功 ${results.synced}, 失败 ${results.failed}`);

    // 显示同步结果提示
    if (results.synced > 0) {
      wx.showToast({
        title: `已同步 ${results.synced} 条记录`,
        icon: 'success'
      });
    }

    return results;
  },

  /**
   * 同步单条巡检记录到服务器
   * 统一走 api.js 封装：自动拼接 BASE_URL（历史 bug：误用未定义的 globalData.apiBaseUrl）
   * 并自动携带 Authorization 头（历史 bug：裸 wx.request 不带 token 必然 401）
   * @param {Object} data - 巡检数据
   * @returns {Promise<Object>} 同步结果
   */
  async syncInspectionToServer(data) {
    const { upload, post } = require('./api');

    // 上传本地照片（如果有）
    let photoUrl = data.photoUrl || data.photo_url || '';
    const isLocalTemp = photoUrl.startsWith('wxfile://') || photoUrl.startsWith('http://tmp') || photoUrl.startsWith('file://');
    if (isLocalTemp) {
      const res = await upload('/api/inspections/upload-photo', photoUrl, 'photo');
      photoUrl = res.url || res.path || '';
    }

    // 提交巡检数据（字段名与后端 POST /api/inspections 对齐）
    // request_id 为幂等键：同一条离线记录无论重试多少次，服务端只落一条。
    // 兜底：老版本队列数据可能没带 request_id，用稳定字段现场推导（时间戳来自入队时刻，重试不变）。
    const stableRequestId = data.request_id
      || `offline_${data.spaceId || data.space_id || 'unknown'}_${data.plateNumber || data.plate_number || 'unknown'}_${data.timestamp || 0}`;

    return await post('/api/inspections', {
      space_id: data.spaceId || data.space_id,
      plate_number: data.plateNumber || data.plate_number,
      photo_url: photoUrl,
      remark: data.remark || null,
      request_id: stableRequestId,
      is_offline_sync: true,
      original_timestamp: data.timestamp || Date.now()
    }, { loading: false });
    // 性能专项（2026-09-14）：离线补传多为「页面静默自动同步」（app.js / records.js 的 onShow 触发），
    // 用默认全屏遮罩会在用户没做任何操作时整页被遮住；这里关掉请求层遮罩，
    // 手动同步按钮（inspect.js）自己已有 Toast.loading 作为唯一提示。
  },

  /**
   * 缓存车位数据
   * @param {Array} spaces - 车位数组
   */
  cacheSpaces(spaces) {
    try {
      wx.setStorageSync(STORAGE_KEYS.CACHED_SPACES, {
        data: spaces,
        timestamp: Date.now()
      });
    } catch (e) {
      console.error('[OfflineManager] 缓存车位数据失败:', e);
    }
  },

  /**
   * 获取缓存的车位数据
   * @returns {Array|null} 车位数组
   */
  getCachedSpaces() {
    try {
      const cached = wx.getStorageSync(STORAGE_KEYS.CACHED_SPACES);
      return cached ? cached.data : null;
    } catch (e) {
      console.error('[OfflineManager] 获取缓存车位数据失败:', e);
      return null;
    }
  },

  /**
   * 缓存区域数据
   * @param {Array} areas - 区域数组
   */
  cacheAreas(areas) {
    try {
      wx.setStorageSync(STORAGE_KEYS.CACHED_AREAS, {
        data: areas,
        timestamp: Date.now()
      });
    } catch (e) {
      console.error('[OfflineManager] 缓存区域数据失败:', e);
    }
  },

  /**
   * 获取缓存的区域数据
   * @returns {Array|null} 区域数组
   */
  getCachedAreas() {
    try {
      const cached = wx.getStorageSync(STORAGE_KEYS.CACHED_AREAS);
      return cached ? cached.data : null;
    } catch (e) {
      console.error('[OfflineManager] 获取缓存区域数据失败:', e);
      return null;
    }
  },

  /**
   * 获取最后同步时间
   * @returns {number|null} 时间戳
   */
  getLastSyncTime() {
    try {
      return wx.getStorageSync(STORAGE_KEYS.LAST_SYNC_TIME) || null;
    } catch (e) {
      return null;
    }
  },

  /**
   * 格式化最后同步时间
   * @returns {string} 格式化后的时间字符串
   */
  getLastSyncTimeFormatted() {
    const timestamp = this.getLastSyncTime();
    if (!timestamp) return '从未同步';

    const date = new Date(timestamp);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  },

  /**
   * 获取离线模式统计信息
   * @returns {Object} 统计信息
   */
  getStats() {
    const pendingInspections = this.getPendingInspections();
    return {
      isOnline: this.isOnline,
      pendingCount: pendingInspections.length,
      lastSyncTime: this.getLastSyncTimeFormatted(),
      hasCachedSpaces: !!this.getCachedSpaces(),
      hasCachedAreas: !!this.getCachedAreas()
    };
  },

  /**
   * 清理过期缓存（超过7天的缓存数据）
   */
  cleanupExpiredCache() {
    const EXPIRE_DAYS = 7;
    const now = Date.now();
    const expireTime = EXPIRE_DAYS * 24 * 60 * 60 * 1000;

    try {
      // 清理车位缓存
      const spacesCache = wx.getStorageSync(STORAGE_KEYS.CACHED_SPACES);
      if (spacesCache && (now - spacesCache.timestamp > expireTime)) {
        wx.removeStorageSync(STORAGE_KEYS.CACHED_SPACES);
        console.log('[OfflineManager] 已清理过期车位缓存');
      }

      // 清理区域缓存
      const areasCache = wx.getStorageSync(STORAGE_KEYS.CACHED_AREAS);
      if (areasCache && (now - areasCache.timestamp > expireTime)) {
        wx.removeStorageSync(STORAGE_KEYS.CACHED_AREAS);
        console.log('[OfflineManager] 已清理过期区域缓存');
      }
    } catch (e) {
      console.error('[OfflineManager] 清理过期缓存失败:', e);
    }
  }
};

// 导出模块
module.exports = {
  OfflineManager,
  STORAGE_KEYS
};
