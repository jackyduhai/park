/**
 * 隐私政策页面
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
   * 设置默认隐私政策内容
   */
  setDefaultContent() {
    this.setData({
      content: `我们重视您的隐私保护。本应用收集的信息仅用于提供停车服务，不会向第三方分享您的个人信息。

信息收集：
1. 账号信息：包括手机号、微信openid等用于身份验证
2. 车辆信息：车牌号码用于停车管理和巡检
3. 位置信息：用于提供附近停车场服务

信息使用：
- 用于提供停车服务和管理
- 用于身份验证和账户安全
- 用于改进我们的服务质量

信息保护：
我们采用行业标准的加密技术保护您的数据安全，不会将您的个人信息出售或分享给第三方。`
    });
  },

  /**
   * 返回上一页
   */
  goBack() {
    wx.navigateBack();
  }
});
