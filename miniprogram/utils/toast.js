/**
 * Toast 提示封装
 * 兼容 Vant Weapp 的 Toast API，使用微信小程序原生 wx.showToast 实现
 *
 * 加载态与 utils/loading.js 共用同一个计数器：
 *   wx.showLoading/wx.hideLoading 与 wx.showToast/wx.hideToast 是**两套不同**的 API。
 *   早期 Toast.clear 实现为 wx.hideToast，而 Toast.loading 用的是 wx.showLoading，
 *   两者不配对 —— 关闭调用对 loading 遮罩无效，页面会一直转圈（2026-09-17 事故）。
 *   现统一由 loading.begin / loading.end 管理，不再直接调用 hideToast 关 loading。
 */

const loading = require('./loading');

/**
 * 显示 Toast 提示
 * @param {string|Object} options - 提示内容或配置对象
 * @param {string} options.message - 提示文字
 * @param {string} options.title - 提示文字（与 message 相同）
 * @param {string} options.icon - 图标类型：success, loading, none
 * @param {number} options.duration - 持续时间（毫秒）
 * @param {boolean} options.mask - 是否显示透明蒙层
 */
function Toast(options) {
  // 如果是字符串，直接显示
  if (typeof options === 'string') {
    wx.showToast({
      title: options,
      icon: 'none',
      duration: 2000
    });
    return;
  }

  // 对象配置
  const title = options.message || options.title || '';
  const icon = options.icon || 'none';
  const duration = options.duration || 2000;
  const mask = options.mask || false;

  wx.showToast({
    title,
    icon,
    duration,
    mask
  });
}

/**
 * 显示成功提示
 * @param {string} message - 提示文字
 * @param {number} duration - 持续时间
 */
Toast.success = (message, duration = 2000) => {
  wx.showToast({
    title: message,
    icon: 'success',
    duration
  });
};

/**
 * 显示加载提示
 *
 * 走 utils/loading 的统一计数器：与 utils/api.js 请求层的默认全屏遮罩共用一份计数，
 * 计数归零才真正 wx.hideLoading。调用方统一用 Toast.clear() 收尾。
 *
 * @param {string|Object} options - 提示文字或配置对象
 * @param {string} options.message - 提示文字
 * @param {string} options.title - 提示文字（与 message 相同）
 * @param {boolean} options.mask - 是否显示蒙层
 * @param {boolean} options.forbidClick - 是否禁止点击（显示蒙层）
 */
Toast.loading = (options = '加载中...') => {
  let title = '加载中...';

  if (typeof options === 'string') {
    title = options;
  } else if (typeof options === 'object') {
    title = options.message || options.title || '加载中...';
  }

  // mask 恒为 true：loading 期间不应允许用户点击穿透（原实现对 forbidClick/mask 做了
  // 复杂判断，但所有调用点要的都是禁止点击，简化为常量，避免「以为关了蒙层其实没关」）
  loading.begin(title);
};

/**
 * 显示失败提示
 * @param {string} message - 提示文字
 * @param {number} duration - 持续时间
 */
Toast.fail = (message, duration = 2000) => {
  wx.showToast({
    title: message,
    icon: 'none',
    duration
  });
};

/**
 * 结束加载提示（配套 Toast.loading）
 *
 * 只做一件事：把加载计数减一，归零才真正 wx.hideLoading()。
 *
 * 刻意**不再调用 wx.hideToast()**，原因有二：
 *   1. 历史缺陷：此处原为 wx.hideToast()，而 Toast.loading 走的是 wx.showLoading，
 *      两个 API 不配对 —— 调用后 loading 遮罩仍留在屏幕上不消失（2026-09-17 修复）。
 *   2. 反序踩踏：多个页面写成 `try { ... Toast.success('成功') } finally { Toast.clear() }`，
 *      若 clear 里调 hideToast，会把刚弹出来的成功/失败提示一起收掉，用户看不到结果。
 *      loading 才需要显式关闭；普通 toast 自带 duration，会自己消失。
 *
 * 未配对调用是安全的：计数用 Math.max 夹在 0，多调不会把计数带成负数。
 */
Toast.clear = () => {
  loading.end();
};

/**
 * 统一语义化提示（与后台管理端 js/components.js 的 Toast.show 对齐）
 *
 * 历史背景：本项目早期某页直接调用 Toast.show(...)，但本封装并未提供该方法，
 * 导致调用处必抛 TypeError；更隐蔽的是它发生在 try 的成功分支里，
 * 抛错后被 catch 接住又抛一次，最终 setData({ submitting: false }) 永远执行不到，
 * 表现为「提交按钮永久卡在 loading」。补上这个方法，函数本身即兜底。
 *
 * 注意：本方法只用于**会自动消失的短提示**，不带 mask（不阻塞点击）。
 * 需要「持续到业务结束」的加载态请用 Toast.loading + Toast.clear ——
 * 那是唯一入口，走 utils/loading.js 的共享计数。
 * 历史实现里曾有 type==='loading' 分支（用 toast 的 loading 图标 + mask），
 * 全仓库从未被这样调用过，已移除：留着等于给加载态开了第二条入口，必然与计数打架。
 *
 * @param {string} message - 提示文字
 * @param {string} type - success | error | warning | info
 * @param {number} duration - 持续时间（毫秒）
 */
Toast.show = (message, type = 'success', duration = 2000) => {
  // wx.showToast 只支持 success / error / none 等图标，
  // 这里做一次映射：error 用原生红叉，warning / info 用无图标的纯文字。
  const iconMap = {
    success: 'success',
    error: 'error',
    warning: 'none',
    info: 'none',
    none: 'none',
  };
  wx.showToast({
    title: message,
    icon: iconMap[type] || 'none',
    duration,
    mask: false,
  });
};

module.exports = {
  Toast
};
