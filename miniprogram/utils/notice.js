/**
 * 申报通知已读状态（本地）
 *
 * 用途：「我的租赁」页的「我的申报」入口红点。
 * 口径：服务端返回该租户申报的最大变更时间戳（覆盖车主自助提交、巡检员现场代报、
 * 管理员审批通过/驳回与手动设置），与本地记录的「已查看时间」比较，有更新即亮红点。
 *
 * 为什么已读状态放本地而不建表：
 * 红点是「提示有新变化」，进申报列表页即视为已知晓，属于弱状态；
 * 时间戳两端同源（都由服务端计算），因此不受设备时钟／时区影响。
 * 存储键按账号隔离，同一台设备换账号登录不会互相干扰。
 */

const { getStorage, setStorage, removeStorage } = require('./storage');

const BASE_KEY = 'leaveNoticeReadAt';

/**
 * 按当前登录账号隔离存储键
 * 用 customer_id 优先、phone 兜底；两者都拿不到时退化为全局键
 */
function storageKey() {
  const info = getStorage('userInfo', {}) || {};
  const id = info.customer_id || info.phone || '';
  return id ? `${BASE_KEY}_${id}` : BASE_KEY;
}

/**
 * 读取已读时间戳（秒）
 * @returns {number} 无记录时返回 0
 */
function getReadAt() {
  return Number(getStorage(storageKey(), 0)) || 0;
}

/**
 * 标记为已读
 * @param {number} latestAt 服务端返回的最新变更时间戳（秒）
 * @returns {boolean} 是否处理成功（时间戳无效时返回 false）
 */
function markRead(latestAt) {
  const ts = Number(latestAt) || 0;
  if (ts <= 0) return false;
  // 只前进不后退：并发请求乱序返回时，避免把已读时间写小导致红点反复出现
  if (ts <= getReadAt()) return true;
  setStorage(storageKey(), ts);
  return true;
}

/**
 * 是否存在未查看的申报变更
 * @param {number} latestAt 服务端返回的最新变更时间戳（秒）
 * @returns {boolean}
 */
function hasUnread(latestAt) {
  const latest = Number(latestAt) || 0;
  if (latest <= 0) return false;
  return latest > getReadAt();
}

/**
 * 清除当前账号的已读记录（退出登录时调用）
 */
function clearRead() {
  removeStorage(storageKey());
}

module.exports = {
  getReadAt,
  markRead,
  hasUnread,
  clearRead,
};
