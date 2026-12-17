/**
 * 本地存储封装
 *
 * 只负责「带统一前缀的同步读写」这一件事：PREFIX + key。
 *
 * 2026-09-17 大幅收敛（原 27 个导出 → 现 4 个）：
 *   原先这里还并存着一整套「离线模式专用」存储（待同步队列、车位/区域缓存、
 *   失败重试、带过期的 setCache/getCache、批量读写、异步读写），但它们与
 *   utils/offline.js 的 OfflineManager 是**两套并行实现**，且键名互不相同
 *   （本文件走 parking_ 前缀，OfflineManager 走裸键如 pending_inspections），
 *   结果：一处写入、另一处永远读不到，页面表现为「离线记录恒空」「手动同步恒说没有待同步」。
 *
 *   现已统一：**离线相关的读写一律以 utils/offline.js 的 OfflineManager 为唯一入口。**
 *   本文件只保留高频的通用读写，避免再出现「两套离线存储各写一套键」。
 *   若将来要再加离线能力，请扩展 OfflineManager，不要在本文件另起一套。
 *
 * 存储键空间提醒：本文件写出的键都带 parking_ 前缀（如 token → parking_token）。
 * 直接用 wx.setStorageSync 裸键写入的数据，本文件的 getStorage 是读不到的。
 */

const PREFIX = 'parking_';

/**
 * 设置本地存储
 * @param {string} key - 键名（不含前缀）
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
 * @param {string} key - 键名（不含前缀）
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
 * @param {string} key - 键名（不含前缀）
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
 * 清空本地存储（整体清空，含非本模块写入的键）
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

module.exports = {
  setStorage,
  getStorage,
  removeStorage,
  clearStorage
};
