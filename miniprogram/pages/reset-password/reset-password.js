/**
 * 重置密码页面
 */

const { Toast } = require('../../utils/toast');
const { ownerApi } = require('../../utils/api');
const { removeStorage } = require('../../utils/storage');

Page({
  data: {
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
    // 明文切换：掩码下用户看不到自己输得对错，容易反复输错（2026-09-12 用户反馈）
    showOld: false,
    showNew: false,
    showConfirm: false,
    isLoading: false
  },

  onToggleOld() {
    this.setData({ showOld: !this.data.showOld });
  },

  onToggleNew() {
    this.setData({ showNew: !this.data.showNew });
  },

  onToggleConfirm() {
    this.setData({ showConfirm: !this.data.showConfirm });
  },

  onOldPasswordInput(e) {
    this.setData({
      oldPassword: e.detail
    });
  },

  onNewPasswordInput(e) {
    this.setData({
      newPassword: e.detail
    });
  },

  onConfirmPasswordInput(e) {
    this.setData({
      confirmPassword: e.detail
    });
  },

  /**
   * 提交重置密码
   */
  async onSubmit() {
    // 防重入：连点不会重复提交
    if (this.data.isLoading) return;

    const { oldPassword, newPassword, confirmPassword } = this.data;

    // 验证输入
    if (!oldPassword) {
      Toast.fail('请输入原密码');
      return;
    }

    if (!newPassword) {
      Toast.fail('请输入新密码');
      return;
    }

    if (newPassword.length < 6 || newPassword.length > 20) {
      Toast.fail('密码长度应为6-20位');
      return;
    }

    if (newPassword !== confirmPassword) {
      Toast.fail('两次输入的密码不一致');
      return;
    }

    this.setData({ isLoading: true });

    try {
      // 调用重置密码API
      await ownerApi.resetPassword({
        old_password: oldPassword,
        new_password: newPassword
      });

      Toast.success('密码重置成功');

      // 安全：重置成功后清理本地旧凭证（Token/用户信息），
      // 警告：必须用 storage.js 封装的 removeStorage（带 parking_ 前缀），
      // 直接 wx.removeStorageSync('token') 删的是无前缀 key，token 实际未被清除（历史 bug）
      removeStorage('token');
      removeStorage('userInfo');
      removeStorage('loginInfo');
      removeStorage('userType');

      // 返回登录页让用户用新密码重新登录。
      // 必须 reLaunch 清空页面栈：navigateBack 会回到已登录态的旧页面，
      // 那里 token 已失效（后端改密成功即删旧 token），后续请求全部 401，
      // 用户停在半登录状态找不到重新登录入口（2026-09-12 实锤）
      setTimeout(() => {
        wx.reLaunch({ url: '/pages/login/login' });
      }, 1500);
    } catch (error) {
      Toast.fail(error.message || '重置失败，请重试');
    } finally {
      this.setData({ isLoading: false });
    }
  },

  /**
   * 返回上一页
   */
  goBack() {
    wx.navigateBack();
  }
});
