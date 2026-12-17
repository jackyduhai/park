/**
 * 用户协议页面
 */

Page({
  data: {
    content: ''
  },

  onLoad(options) {
    // 从URL参数获取内容
    if (options.content) {
      try {
        const content = decodeURIComponent(options.content);
        this.setData({ content });
      } catch (e) {
        console.error('解码内容失败:', e);
        this.setDefaultContent();
      }
    } else {
      this.setDefaultContent();
    }
  },

  /**
   * 设置默认用户协议内容
   */
  setDefaultContent() {
    this.setData({
      content: `使用本应用即表示您同意我们的服务条款。请遵守停车场管理规定，文明停车。

服务条款：
1. 用户需遵守停车场管理规定，按指定位置停放车辆
2. 用户应如实提供个人信息和车辆信息
3. 禁止利用本应用进行违法违规活动

责任限制：
- 本应用仅提供停车信息管理功能，不对车辆安全承担责任
- 因不可抗力导致的服务中断，我们不承担责任
- 用户应妥善保管账号信息，因账号泄露导致的损失由用户承担

协议修改：
我们保留随时修改本协议的权利，修改后的协议将在应用中公布。`
    });
  },

  /**
   * 返回上一页
   */
  goBack() {
    wx.navigateBack();
  }
});
