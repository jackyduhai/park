/**
 * 个人中心页
 * 展示用户个人信息、设置、关于我们等
 */

const { Toast } = require('../../utils/toast');
const { Dialog } = require('../../utils/dialog');
const { getStorage, removeStorage } = require('../../utils/storage');

const app = getApp();

Page({
  data: {
    userInfo: {
      name: '',
      phone: '',
      avatar: ''
    },
    // 是否显示设置弹窗
    showSettings: false,
    isLoading: false
  },

  onLoad() {
    this.loadUserInfo();
  },

  onShow() {
    this.loadUserInfo();
    // 更新 TabBar 选中状态
    // 巡检员：3个tab（巡检、记录、我的），"我的"是第3个（索引2）
    // 车主：2个tab（我的租赁、我的），"我的"是第2个（索引1）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      const userType = getStorage('userType', '');
      const selected = userType === 'inspector' ? 2 : 1;
      this.getTabBar().setData({ selected });
    }
  },

  /**
   * 加载用户信息
   */
  loadUserInfo() {
    const userInfo = getStorage('userInfo', {});
    const fullPhone = userInfo.phone || '';

    this.setData({
      userInfo: {
        name: userInfo.name || '未设置',
        phone: fullPhone,
        avatar: userInfo.avatar || ''
      }
    });
  },

  /**
   * 显示设置弹窗
   */
  onShowSettings() {
    this.setData({
      showSettings: true
    });
  },

  /**
   * 关闭设置弹窗
   */
  onCloseSettings() {
    this.setData({
      showSettings: false
    });
  },

  /**
   * 跳转到关于我们页面
   */
  onGoToAbout() {
    wx.navigateTo({
      url: '/pages/about/about'
    });
  },

  /**
   * 重置密码
   */
  onResetPassword() {
    // 关闭设置弹窗
    this.setData({
      showSettings: false
    });
    
    // 跳转到重置密码页面
    wx.navigateTo({
      url: '/pages/reset-password/reset-password'
    });
  },

  /**
   * 退出登录
   */
  onLogout() {
    
    wx.showModal({
      title: '确认退出',
      content: '确定要退出登录吗？',
      confirmText: '退出登录',
      cancelText: '取消',
      confirmColor: '#ee0a24',
      success: (res) => {
        if (res.confirm) {
          // 清除本地存储
          removeStorage('token');
          removeStorage('userInfo');
          removeStorage('userType');

          // 清除全局数据
          const app = getApp();
          if (app) {
            app.globalData.userInfo = null;
            app.globalData.token = null;
            app.globalData.userType = null;
          }

          Toast.success('已退出登录');
          
          // 跳转到登录页
          setTimeout(() => {
            wx.reLaunch({
              url: '/pages/login/login'
            });
          }, 500);
        }
      }
    });
  }
});
