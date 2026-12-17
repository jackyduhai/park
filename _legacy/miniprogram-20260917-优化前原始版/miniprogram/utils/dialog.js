/**
 * Dialog 弹窗封装
 * 兼容 Vant Weapp 的 Dialog API，使用微信小程序原生 wx.showModal 实现
 */

/**
 * 显示确认弹窗
 * @param {Object} options - 配置选项
 * @param {string} options.title - 标题
 * @param {string} options.message - 内容
 * @param {string} options.confirmButtonText - 确认按钮文字
 * @param {string} options.cancelButtonText - 取消按钮文字
 * @returns {Promise<boolean>} 用户是否点击确认
 */
function confirm(options) {
  return new Promise((resolve, reject) => {
    wx.showModal({
      title: options.title || '提示',
      content: options.message || '',
      confirmText: options.confirmButtonText || '确定',
      cancelText: options.cancelButtonText || '取消',
      success: (res) => {
        if (res.confirm) {
          resolve(true);
        } else {
          reject(new Error('用户取消'));
        }
      },
      fail: reject
    });
  });
}

/**
 * 显示警告弹窗（只有确定按钮）
 * @param {Object} options - 配置选项
 * @param {string} options.title - 标题
 * @param {string} options.message - 内容
 * @param {string} options.confirmButtonText - 确认按钮文字
 * @returns {Promise<void>}
 */
function alert(options) {
  return new Promise((resolve) => {
    wx.showModal({
      title: options.title || '提示',
      content: options.message || '',
      confirmText: options.confirmButtonText || '确定',
      showCancel: false,
      success: () => resolve(),
      fail: () => resolve()
    });
  });
}

module.exports = {
  Dialog: {
    confirm,
    alert
  }
};
