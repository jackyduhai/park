/**
 * Toast 提示封装
 * 兼容 Vant Weapp 的 Toast API，使用微信小程序原生 wx.showToast 实现
 */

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
 * 内部走 wx.showLoading：加载态常持续数秒且需由业务决定何时结束，
 * 用会自动消失的 toast 呈现会在长请求中途消失。调用方统一用 Toast.clear() 收尾。
 *
 * @param {string|Object} options - 提示文字或配置对象
 * @param {string} options.message - 提示文字
 * @param {string} options.title - 提示文字（与 message 相同）
 * @param {boolean} options.mask - 是否显示蒙层
 * @param {boolean} options.forbidClick - 是否禁止点击（显示蒙层）
 */
Toast.loading = (options = '加载中...') => {
  let title = '加载中...';
  let mask = true;

  if (typeof options === 'string') {
    title = options;
  } else if (typeof options === 'object') {
    title = options.message || options.title || '加载中...';
    // forbidClick 为 true 时显示蒙层
    mask = options.forbidClick !== undefined ? options.forbidClick : (options.mask !== undefined ? options.mask : true);
  }

  wx.showLoading({ title, mask });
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
 * 隐藏 Toast
 */
Toast.clear = () => {
  wx.hideToast();
};

/**
 * 统一语义化提示（与后台管理端 js/components.js 的 Toast.show 对齐）
 *
 * 历史背景：本项目早期某页直接调用 Toast.show(...)，但本封装并未提供该方法，
 * 导致调用处必抛 TypeError；更隐蔽的是它发生在 try 的成功分支里，
 * 抛错后被 catch 接住又抛一次，最终 setData({ submitting: false }) 永远执行不到，
 * 表现为「提交按钮永久卡在 loading」。补上这个方法，函数本身即兜底。
 *
 * @param {string} message - 提示文字
 * @param {string} type - success | error | warning | info | loading
 * @param {number} duration - 持续时间（毫秒）
 */
Toast.show = (message, type = 'success', duration = 2000) => {
  // wx.showToast 只支持 success / loading / error / none 四种图标，
  // 这里做一次映射：error 用原生红叉，warning / info 用无图标的纯文字。
  const iconMap = {
    success: 'success',
    error: 'error',
    warning: 'none',
    info: 'none',
    none: 'none',
    loading: 'loading',
  };
  wx.showToast({
    title: message,
    icon: iconMap[type] || 'none',
    duration,
    mask: type === 'loading',
  });
};

module.exports = {
  Toast
};
