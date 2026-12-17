/**
 * 登录页逻辑
 * 支持巡检员登录和车主登录两种模式
 * 设计考虑老年人使用：大字体、大按钮、清晰提示
 */

const { Dialog } = require('../../utils/dialog');
const { Toast } = require('../../utils/toast');
const { loginApi } = require('../../utils/api');
const { setStorage, getStorage, removeStorage, clearStorage } = require('../../utils/storage');

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 当前登录模式：inspector-巡检员, owner-车主
    loginMode: 'inspector',
    // 巡检员登录数据
    phone: '',
    password: '',
    showPassword: false,
    rememberPassword: false,
    // 车主登录数据
    ownerPhone: '',
    ownerPassword: '',
    showOwnerPassword: false,
    ownerRememberPassword: false,
    isOwnerLoading: false
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    // 页面加载时检查是否有记住的登录信息
    this.loadRememberedCredentials();
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 页面显示时可以做一些刷新操作
  },

  /**
   * 检查自动登录
   * 如果有有效的 Token，直接跳转到首页
   */
  async checkAutoLogin() {
    try {
      const token = getStorage('token');
      const userType = getStorage('userType');
      
      if (!token) {
        return; // 没有 Token，需要登录
      }
      
      
      // 静默验证 Token，不触发全局错误处理
      const result = await loginApi.getUserInfo({ silent: true, loading: false });
      
      
      if (result && (result.id || result.customer_id || result.inspector_id)) {
        
        // 根据用户类型跳转到对应页面
        if (userType === 'inspector') {
          wx.switchTab({ url: '/pages/areas/areas' });
        } else {
          wx.switchTab({ url: '/pages/user/index' });
        }
      } else {
        throw new Error('Token 无效');
      }
    } catch (error) {
      // Token 无效，清除本地存储（静默处理，不提示）
      removeStorage('token');
      removeStorage('userInfo');
      removeStorage('userType');
      // 确保显示登录界面
      this.setData({ isLoading: false });
    }
  },

  /**
   * 切换登录模式
   * @param {Object} event - 点击事件对象
   */
  onSwitchMode(event) {
    const mode = event.currentTarget.dataset.mode;
    this.setData({
      loginMode: mode
    });
  },

  /**
   * 加载记住的登录凭证
   */
  loadRememberedCredentials() {
    const rememberedPhone = getStorage('rememberedPhone', '');
    const rememberedPassword = getStorage('rememberedPassword', '');
    const rememberPassword = getStorage('rememberPassword', false);

    if (rememberPassword && rememberedPhone) {
      this.setData({
        phone: rememberedPhone,
        password: rememberedPassword,
        rememberPassword: true
      });
    }

    // 车主
    const rememberedOwnerPhone = getStorage('rememberedOwnerPhone', '');
    const rememberedOwnerPassword = getStorage('rememberedOwnerPassword', '');
    const ownerRemember = getStorage('ownerRememberPassword', false);
    if (ownerRemember && rememberedOwnerPhone) {
      this.setData({
        ownerPhone: rememberedOwnerPhone,
        ownerPassword: rememberedOwnerPassword,
        ownerRememberPassword: true
      });
    }
  },

  /**
   * 切换车主「记住密码」状态
   */
  onToggleOwnerRemember() {
    this.setData({
      ownerRememberPassword: !this.data.ownerRememberPassword
    });
  },

  /**
   * 切换密码显示/隐藏
   * 点击眼睛图标时触发
   */
  onTogglePassword() {
    this.setData({
      showPassword: !this.data.showPassword
    });
  },

  /**
   * 切换记住密码状态
   * 点击复选框时触发
   */
  onToggleRemember() {
    this.setData({
      rememberPassword: !this.data.rememberPassword
    });
  },

  /**
   * 巡检员登录
   */
  async onInspectorLogin() {
    const { phone, password, rememberPassword } = this.data;

    // 表单验证
    if (!phone) {
      Toast({
        message: '请输入手机号',
        position: 'middle',
        duration: 2000,
        selector: '#van-toast'
      });
      return;
    }

    if (!this.validatePhone(phone)) {
      Toast({
        message: '请输入正确的手机号',
        position: 'middle',
        duration: 2000,
        selector: '#van-toast'
      });
      return;
    }

    if (!password) {
      Toast({
        message: '请输入密码',
        position: 'middle',
        duration: 2000,
        selector: '#van-toast'
      });
      return;
    }

    try {
      this.setData({ isLoading: true });

      // 调用登录API
      const result = await loginApi.login({
        phone,
        password
      });


        // 保存登录凭证
      if (result.token) {
        setStorage('token', result.token);
        setStorage('userType', 'inspector');
        setStorage('userInfo', result.user);

        // 记住手机号和密码
        if (rememberPassword) {
          setStorage('rememberedPhone', phone);
          setStorage('rememberedPassword', password);
          setStorage('rememberPassword', true);
        } else {
          removeStorage('rememberedPhone');
          removeStorage('rememberedPassword');
          removeStorage('rememberPassword');
        }

        // 同步全局登录状态（历史 bug：巡检员登录未设置 isLogin，导致 onShow 自动同步/未读刷新不执行）
        const app = getApp();
        if (app) {
          app.globalData.userInfo = Object.assign({}, result.user || {}, { role: 'inspector' });
          app.globalData.token = result.token;
          app.globalData.userRole = 'inspector';
          app.globalData.isLogin = true;
        }

        Toast({
          message: '登录成功',
          position: 'middle',
          duration: 1500,
          selector: '#van-toast'
        });

        // P1-30 修复：检查是否强制改密
        const mustChangePassword = result.must_change_password || (result.user && result.user.must_change_password);
        if (mustChangePassword) {
          setTimeout(() => {
            wx.redirectTo({
              url: '/pages/reset-password/reset-password'
            });
          }, 1500);
        } else {
          // 跳转到首页
          setTimeout(() => {
            wx.switchTab({
              url: '/pages/areas/areas'
            });
          }, 1500);
        }
      } else {
        throw new Error('登录失败：未获取到凭证');
      }
    } catch (error) {
      console.error('[巡检员登录] 失败:', error);
      this.setData({ isLoading: false });
      this.handleLoginError(error);
    }
  },

  /**
   * 验证手机号格式
   * @param {string} phone - 手机号
   * @returns {boolean} 是否有效
   */
  validatePhone(phone) {
    // 手机号必须为11位数字
    const phoneRegex = /^1[3-9]\d{9}$/;
    return phoneRegex.test(phone);
  },

  /**
   * 验证密码格式
   * @param {string} password - 密码
   * @returns {boolean} 是否有效
   */
  validatePassword(password) {
    // 密码至少6位
    return password && password.length >= 6;
  },

  /**
   * 显示联系管理员信息
   */
  showContactInfo() {
    Dialog.alert({
      title: '联系管理员',
      message: '如有问题，请联系停车场管理处\n电话：024-12345678',
      confirmButtonText: '知道了',
      selector: '#van-dialog'
    });
  },

  
  /**
   * 手机号输入处理
   * 限制只能输入数字
   */
  onPhoneInput(e) {
    let value = e.detail.value;
    // 只允许数字
    value = value.replace(/\D/g, '');
    // 限制11位
    value = value.slice(0, 11);

    this.setData({
      phone: value
    });
  },

  /**
   * 密码输入处理
   */
  onPasswordInput(e) {
    this.setData({
      password: e.detail.value
    });
  },

  /**
   * 清除手机号
   */
  clearPhone() {
    this.setData({
      phone: ''
    });
  },

  /**
   * 车主手机号输入处理
   */
  onOwnerPhoneInput(e) {
    let value = e.detail.value;
    // 只允许数字
    value = value.replace(/\D/g, '');
    // 限制11位
    value = value.slice(0, 11);

    this.setData({
      ownerPhone: value
    });
  },

  /**
   * 车主密码输入处理
   */
  onOwnerPasswordInput(e) {
    this.setData({
      ownerPassword: e.detail.value
    });
  },

  /**
   * 切换车主密码显示
   */
  onToggleOwnerPassword() {
    this.setData({
      showOwnerPassword: !this.data.showOwnerPassword
    });
  },

  /**
   * 车主测试账号登录
   */
  async onOwnerLogin() {
    const { ownerPhone, ownerPassword, ownerRememberPassword } = this.data;

    // 表单验证
    if (!ownerPhone) {
      Toast({
        message: '请输入手机号',
        position: 'middle',
        duration: 2000,
        selector: '#van-toast'
      });
      return;
    }

    if (!/^1[3-9]\d{9}$/.test(ownerPhone)) {
      Toast({
        message: '请输入正确的手机号',
        position: 'middle',
        duration: 2000,
        selector: '#van-toast'
      });
      return;
    }

    if (!ownerPassword) {
      Toast({
        message: '请输入密码',
        position: 'middle',
        duration: 2000,
        selector: '#van-toast'
      });
      return;
    }

    this.setData({ isOwnerLoading: true });

    try {
      // 调用车主登录API
      const result = await loginApi.customerLogin({
        phone: ownerPhone,
        password: ownerPassword
      });

      // 记住手机号和密码
      if (ownerRememberPassword) {
        setStorage('rememberedOwnerPhone', ownerPhone);
        setStorage('rememberedOwnerPassword', ownerPassword);
        setStorage('ownerRememberPassword', true);
      } else {
        removeStorage('rememberedOwnerPhone');
        removeStorage('rememberedOwnerPassword');
        removeStorage('ownerRememberPassword');
      }

      // 处理登录结果
      this.handleOwnerLoginResult(result);

    } catch (error) {
      this.setData({ isOwnerLoading: false });
      this.handleLoginError(error);
    }
  },

  /**
   * 处理车主测试登录结果
   */
  handleOwnerLoginResult(result) {
    
    // API拦截器已经把 data.data 提取出来了
    // result 直接就是 { token, user }
    const token = result.token || result.access_token;
    const userInfo = result.user || result.userInfo;

    // 安全：不打印 token 内容

    if (!token) {
      console.error('[车主登录] 错误: 未获取到 token');
      this.setData({ isOwnerLoading: false });
      Toast({
        message: '登录失败：未获取到凭证',
        position: 'middle',
        duration: 2000,
        selector: '#van-toast'
      });
      return;
    }

    // 安全：不打印 token 内容与完整用户信息

    // 使用封装函数存储
    setStorage('token', token);
    setStorage('userInfo', userInfo || {});
    setStorage('userType', 'owner');

    // 验证存储（不打印 token 值）
    const verifyToken = getStorage('token');

    // 更新全局状态（不重复存储）
    const app = getApp();
    if (app) {
      app.globalData.userInfo = Object.assign({}, userInfo, { role: 'owner' });
      app.globalData.token = token;
      app.globalData.userRole = 'owner';
      app.globalData.isLogin = true;
    }

    // 隐藏加载状态
    this.setData({ isOwnerLoading: false });

    // 直接跳转，不延迟
    wx.switchTab({
      url: '/pages/user/index',
      success: () => {
      },
      fail: (err) => {
        console.error('[车主登录] 跳转失败:', err);
      }
    });
  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onPullDownRefresh() {
    wx.stopPullDownRefresh();
  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom() {

  },

  /**
   * 用户点击右上角分享
   */
  onShareAppMessage() {

  },

  
  /**
   * 登录失败处理
   * @param {Error} error - 错误对象
   */
  handleLoginError(error) {
    console.error('[登录失败]', error);

    let message = error.message || '登录失败，请重试';
    
    // 网络错误特殊处理（真正连接失败）
    if (message.includes('request:fail') && (message.includes('connect') || message.includes('connection') || message.includes('refused'))) {
      Dialog.alert({
        selector: '#van-dialog',
        title: '网络连接失败',
        message: '请检查以下设置：\n\n1. 后端服务是否已启动\n2. 开发者工具「详情」→「本地设置」→ 勾选「不校验合法域名」\n3. 防火墙是否阻止8000端口\n\n详细错误：' + message,
        confirmButtonText: '知道了'
      });
      return;
    }

    // 账号密码错误 - 使用 Toast 提示
    Toast({
      message: message,
      position: 'middle',
      duration: 2000,
      selector: '#van-toast'
    });
  }
});
