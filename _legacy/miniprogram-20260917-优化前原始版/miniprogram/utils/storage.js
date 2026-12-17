/**
 * 本地存储封装
 * 提供统一的本地存储接口，支持同步和异步操作
 * 包含离线模式专用存储方法
 */

const PREFIX = 'parking_';

/**
 * 设置本地存储
 * @param {string} key - 键名
 * @param {*} value - 值
 */
function setStorage(key, value) {
  try {
    const fullKey = PREFIX + key;
    
    // 对象需要序列化
    let storeValue = value;
    if (typeof value === 'object' && value !== null) {
      storeValue = JSON.stringify(value);
    }
    
    // 性能专项（2026-09-14）：移除逐次 console.log 与写入后的回读校验。
    // 原实现每次写入都要多一次同步 getStorageSync 并打印日志；token 等写入点在高频路径上，
    // 日志与同步 I/O 都是主线程开销。写入失败会抛异常，由下面 catch 统一处理。
    wx.setStorageSync(fullKey, storeValue);
    return true;
  } catch (e) {
    console.error(`setStorage [${key}] - 失败:`, e);
    return false;
  }
}

/**
 * 获取本地存储
 * @param {string} key - 键名
 * @param {*} defaultValue - 默认值
 * @returns {*} 存储的值
 */
function getStorage(key, defaultValue = null) {
  try {
    const fullKey = PREFIX + key;
    const value = wx.getStorageSync(fullKey);
    
    // 小程序 getStorageSync 返回空字符串表示不存在
    if (value === undefined || value === '' || value === null) {
      return defaultValue;
    }
    
    // 性能专项（2026-09-14）：移除读路径上的 console.log。
    // 该函数在每次 API 请求（读 token）时都会被调用，日志是高频主线程开销。
    // 尝试解析 JSON（只有以 { 或 [ 开头的才可能是对象/数组）
    let result = value;
    if (typeof value === 'string' && (value.startsWith('{') || value.startsWith('['))) {
      try {
        result = JSON.parse(value);
      } catch (e) {
        // 不是有效的JSON，保持原样
        result = value;
      }
    }
    
    return result;
  } catch (e) {
    console.error(`getStorage [${key}] - 失败:`, e);
    return defaultValue;
  }
}

/**
 * 移除本地存储
 * @param {string} key - 键名
 */
function removeStorage(key) {
  try {
    wx.removeStorageSync(PREFIX + key);
    return true;
  } catch (e) {
    console.error('移除存储失败:', e);
    return false;
  }
}

/**
 * 清空本地存储
 */
function clearStorage() {
  try {
    wx.clearStorageSync();
    return true;
  } catch (e) {
    console.error('清空存储失败:', e);
    return false;
  }
}

/**
 * 获取存储信息
 */
function getStorageInfo() {
  return new Promise((resolve, reject) => {
    wx.getStorageInfo({
      success: resolve,
      fail: reject
    });
  });
}

/**
 * 异步设置存储
 * @param {string} key - 键名
 * @param {*} value - 值
 */
function setStorageAsync(key, value) {
  return new Promise((resolve, reject) => {
    wx.setStorage({
      key: PREFIX + key,
      data: value,
      success: resolve,
      fail: reject
    });
  });
}

/**
 * 异步获取存储
 * @param {string} key - 键名
 */
function getStorageAsync(key) {
  return new Promise((resolve, reject) => {
    wx.getStorage({
      key: PREFIX + key,
      success: (res) => resolve(res.data),
      fail: reject
    });
  });
}

/**
 * 设置缓存（带过期时间）
 * @param {string} key - 键名
 * @param {*} value - 值
 * @param {number} expire - 过期时间（秒）
 */
function setCache(key, value, expire = 3600) {
  const data = {
    value,
    expire: Date.now() + expire * 1000,
    timestamp: Date.now()
  };
  setStorage(key, data);
}

/**
 * 获取缓存（自动检查过期）
 * @param {string} key - 键名
 * @param {*} defaultValue - 默认值
 * @returns {*} 缓存值
 */
function getCache(key, defaultValue = null) {
  const data = getStorage(key);
  if (!data) return defaultValue;
  
  if (Date.now() > data.expire) {
    removeStorage(key);
    return defaultValue;
  }
  
  return data.value;
}

/**
 * 检查缓存是否有效
 * @param {string} key - 键名
 * @returns {boolean}
 */
function isCacheValid(key) {
  const data = getStorage(key);
  if (!data) return false;
  return Date.now() <= data.expire;
}

/**
 * 批量设置存储
 * @param {Object} data - 键值对对象
 */
function setBatchStorage(data) {
  Object.keys(data).forEach(key => {
    setStorage(key, data[key]);
  });
}

/**
 * 批量获取存储
 * @param {Array<string>} keys - 键名数组
 * @returns {Object} 键值对对象
 */
function getBatchStorage(keys) {
  const result = {};
  keys.forEach(key => {
    result[key] = getStorage(key);
  });
  return result;
}

/**
 * 批量移除存储
 * @param {Array<string>} keys - 键名数组
 */
function removeBatchStorage(keys) {
  keys.forEach(key => {
    removeStorage(key);
  });
}

// ==================== 离线模式专用存储方法 ====================

/**
 * 添加待同步的巡检记录
 * @param {Object} record - 巡检记录
 * @returns {string} 本地记录ID
 */
function addPendingInspection(record) {
  const pendingRecords = getStorage('pendingInspections') || [];
  
  // 生成本地唯一ID
  const localId = `local_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  
  const pendingRecord = {
    ...record,
    localId,
    isPending: true,
    createdAt: new Date().toISOString()
  };
  
  pendingRecords.push(pendingRecord);
  setStorage('pendingInspections', pendingRecords);
  
  return localId;
}

/**
 * 获取待同步的巡检记录
 * @returns {Array} 待同步记录列表
 */
function getPendingInspections() {
  return getStorage('pendingInspections') || [];
}

/**
 * 移除已同步的巡检记录
 * @param {string} localId - 本地记录ID
 */
function removePendingInspection(localId) {
  const pendingRecords = getStorage('pendingInspections') || [];
  const filtered = pendingRecords.filter(r => r.localId !== localId);
  setStorage('pendingInspections', filtered);
  return filtered.length < pendingRecords.length;
}

/**
 * 批量移除已同步的巡检记录
 * @param {Array<string>} localIds - 本地记录ID数组
 */
function removePendingInspections(localIds) {
  const pendingRecords = getStorage('pendingInspections') || [];
  const filtered = pendingRecords.filter(r => !localIds.includes(r.localId));
  setStorage('pendingInspections', filtered);
}

/**
 * 更新待同步记录
 * @param {string} localId - 本地记录ID
 * @param {Object} updates - 更新内容
 */
function updatePendingInspection(localId, updates) {
  const pendingRecords = getStorage('pendingInspections') || [];
  const index = pendingRecords.findIndex(r => r.localId === localId);
  
  if (index !== -1) {
    pendingRecords[index] = { ...pendingRecords[index], ...updates };
    setStorage('pendingInspections', pendingRecords);
    return true;
  }
  return false;
}

/**
 * 获取待同步记录数量
 * @returns {number}
 */
function getPendingInspectionCount() {
  const pendingRecords = getStorage('pendingInspections') || [];
  return pendingRecords.length;
}

/**
 * 保存已同步的巡检记录到本地缓存
 * @param {Array} records - 巡检记录列表
 */
function cacheInspectionRecords(records) {
  // 合并新记录和已有记录
  const existingRecords = getStorage('inspectionRecords') || [];
  
  // 使用 Map 去重，以 inspection_id 为键
  const recordMap = new Map();
  
  [...existingRecords, ...records].forEach(record => {
    const key = record.inspection_id || record.id;
    if (key) {
      recordMap.set(key, record);
    }
  });
  
  // 转回数组，按时间倒序排序
  const mergedRecords = Array.from(recordMap.values())
    .sort((a, b) => new Date(b.inspect_time || b.createdAt) - new Date(a.inspect_time || a.createdAt));
  
  // 限制缓存数量，最多保留最近100条
  const limitedRecords = mergedRecords.slice(0, 100);
  
  setStorage('inspectionRecords', limitedRecords);
  setStorage('inspectionRecordsLastUpdate', Date.now());
}

/**
 * 获取本地缓存的巡检记录
 * @param {number} limit - 限制数量
 * @returns {Array}
 */
function getCachedInspectionRecords(limit = 50) {
  const records = getStorage('inspectionRecords') || [];
  return records.slice(0, limit);
}

/**
 * 缓存车位列表（离线查看）
 * @param {Array} spaces - 车位列表
 */
function cacheSpaces(spaces) {
  setCache('cachedSpaces', spaces, 86400); // 缓存24小时
}

/**
 * 获取缓存的车位列表
 * @returns {Array}
 */
function getCachedSpaces() {
  return getCache('cachedSpaces', []);
}

/**
 * 缓存区域列表（离线查看）
 * @param {Array} areas - 区域列表
 */
function cacheAreas(areas) {
  setCache('cachedAreas', areas, 86400); // 缓存24小时
}

/**
 * 获取缓存的区域列表
 * @returns {Array}
 */
function getCachedAreas() {
  return getCache('cachedAreas', []);
}

/**
 * 保存离线提交失败的记录（用于重试）
 * @param {Object} record - 失败的记录
 * @param {string} error - 错误信息
 */
function saveFailedInspection(record, error) {
  const failedRecords = getStorage('failedInspections') || [];
  
  failedRecords.push({
    ...record,
    error,
    failedAt: new Date().toISOString(),
    retryCount: (record.retryCount || 0) + 1
  });
  
  // 限制失败记录数量
  if (failedRecords.length > 50) {
    failedRecords.shift();
  }
  
  setStorage('failedInspections', failedRecords);
}

/**
 * 获取失败的记录列表
 * @returns {Array}
 */
function getFailedInspections() {
  return getStorage('failedInspections') || [];
}

/**
 * 清除失败的记录
 * @param {string} localId - 本地记录ID
 */
function clearFailedInspection(localId) {
  const failedRecords = getStorage('failedInspections') || [];
  const filtered = failedRecords.filter(r => r.localId !== localId);
  setStorage('failedInspections', filtered);
}

/**
 * 清空所有离线数据
 */
function clearOfflineData() {
  removeStorage('pendingInspections');
  removeStorage('inspectionRecords');
  removeStorage('inspectionRecordsLastUpdate');
  removeStorage('failedInspections');
  removeStorage('cachedSpaces');
  removeStorage('cachedAreas');
}

module.exports = {
  setStorage,
  getStorage,
  removeStorage,
  clearStorage,
  getStorageInfo,
  setStorageAsync,
  getStorageAsync,
  setCache,
  getCache,
  isCacheValid,
  setBatchStorage,
  getBatchStorage,
  removeBatchStorage,
  // 离线模式方法
  addPendingInspection,
  getPendingInspections,
  removePendingInspection,
  removePendingInspections,
  updatePendingInspection,
  getPendingInspectionCount,
  cacheInspectionRecords,
  getCachedInspectionRecords,
  cacheSpaces,
  getCachedSpaces,
  cacheAreas,
  getCachedAreas,
  saveFailedInspection,
  getFailedInspections,
  clearFailedInspection,
  clearOfflineData
};
