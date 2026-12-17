/**
 * 关于我们页面
 */

const { Toast } = require('../../utils/toast');
const { settingApi } = require('../../utils/api');

Page({
  data: {
    // 关于我们内容
    aboutData: {
      app_name: '智慧停车巡检系统',
      version: '1.0.0',
      company: '智慧停车巡检系统致力于提供高效的停车场管理解决方案，通过智能化手段提升停车场运营效率。',
      contact: '',
      privacy: '我们重视您的隐私保护。本应用收集的信息仅用于提供停车服务，不会向第三方分享您的个人信息。',
      agreement: '使用本应用即表示您同意我们的服务条款。请遵守停车场管理规定，文明停车。'
    },
    loading: false
  },

  onLoad() {
    // 加载关于我们内容
    this.loadAboutContent();
  },

  /**
   * 加载关于我们内容
   */
  async loadAboutContent() {
    this.setData({ loading: true });
    try {
      const data = await settingApi.getAbout();
      if (data) {
        this.setData({
          aboutData: {
            ...this.data.aboutData,
            ...data
          }
        });
      }
    } catch (error) {
      console.error('加载关于我们内容失败:', error);
      // 使用默认数据，不显示错误提示
    } finally {
      this.setData({ loading: false });
    }
  },

  /**
   * 显示公司简介
   */
  showCompany() {
    const { company } = this.data.aboutData;
    if (company) {
      wx.showModal({
        title: '公司简介',
        content: company,
        showCancel: false,
        confirmText: '知道了'
      });
    } else {
      Toast({
        message: '暂无公司简介',
        duration: 2000
      });
    }
  },

  /**
   * 显示联系方式
   */
  showContact() {
    const { contact } = this.data.aboutData;
    if (contact) {
      wx.showModal({
        title: '联系方式',
        content: contact,
        showCancel: false,
        confirmText: '知道了'
      });
    } else {
      Toast({
        message: '暂无联系方式',
        duration: 2000
      });
    }
  },

  /**
   * 显示隐私政策
   */
  showPrivacy() {
    const { privacy } = this.data.aboutData;
    if (privacy) {
      wx.navigateTo({
        url: '/pages/about/privacy?content=' + encodeURIComponent(privacy)
      });
    } else {
      wx.navigateTo({
        url: '/pages/about/privacy'
      });
    }
  },

  /**
   * 显示用户协议
   */
  showAgreement() {
    const { agreement } = this.data.aboutData;
    if (agreement) {
      wx.navigateTo({
        url: '/pages/about/agreement?content=' + encodeURIComponent(agreement)
      });
    } else {
      wx.navigateTo({
        url: '/pages/about/agreement'
      });
    }
  },

  /**
   * 返回上一页
   */
  goBack() {
    wx.navigateBack();
  }
});
