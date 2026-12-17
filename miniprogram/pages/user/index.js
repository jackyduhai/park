/**
 * 车主首页逻辑
 * 展示车主信息和租赁车位列表
 * 支持查看详情、巡检记录、消息设置等功能
 * 设计考虑老年人使用：大字体、清晰的信息层次
 */

const { Toast } = require('../../utils/toast');
const { Dialog } = require('../../utils/dialog');
const { ownerApi, loginApi } = require('../../utils/api');
const loading = require('../../utils/loading');
const { getStorage, removeStorage } = require('../../utils/storage');
// 申报通知已读状态（「我的申报」入口红点）统一走 utils/notice.js，
// 与申报列表页共用同一套存储键，避免两处各写一份键名对不上
const { hasUnread, clearRead } = require('../../utils/notice');
// 日期工具统一走 utils/date.js（与巡检端共用一套实现，避免两处各写一份再各自踩坑）
const {
  ymdToTs,
  tsToYmd,
  pad2,
  startOfToday,
  todayPlus,
  buildQuickOptions,
  buildDateColumns,
  buildDays,
} = require('../../utils/date');

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 用户信息
    userInfo: {
      name: '',
      phone: '',
      fullName: '',
      fullPhone: '',
      avatar: ''
    },
    // 用户角色：customer-车主，inspector-巡检员
    userRole: '',
    // 「我的申报」入口是否有未查看的变更（审核通过/驳回、巡检员代报、管理员设置等）
    hasLeaveNotice: false,
    // 租赁列表
    leases: [],
    // 是否加载中
    isLoading: false,
    // 是否下拉刷新中
    isRefreshing: false,
    // 是否显示设置弹窗
    showSettings: false,
    // 闲置申报弹窗状态
    showLeaveDialog: false,
    showLeaveDatePicker: false,
    leavePickerField: 'start_date',
    leavePickerTitle: '选择起始日期',
    leavePickerYears: [],
    leavePickerMonths: [],
    leavePickerDays: [],
    leavePickerIndexes: [0, 0, 0],
    leavePickerYear: 0,
    leavePickerMonth: 0,
    leavePickerDay: 0,
    leavePickerPreview: '',
    leavePickerMinDate: 0,
    leavePickerActiveMin: 0,
    leavePickerMaxDate: 0,
    leaveSubmitting: false,
    leaveForm: {
      lease_id: '', space_id: '', spaceLabel: '',
      start_date: '', end_date: '', reason: '',
    },
    // 日期快捷选项（今天/明天/后天…）
    leaveQuickStarts: [],
    leaveQuickEnds: [],
  },

  /**
   * 生命周期函数--监听页面加载
   */
  async onLoad(options) {
    // 加载本地缓存的用户信息
    this.loadLocalUserInfo();
    // 获取租赁信息
    this.fetchLeaseInfo();
    // 设置导航栏标题
    this.setNavBarTitle();
    // 初始化闲置申报的日期边界与快捷选项
    this.initLeaveDateOptions();
  },

  /**
   * 设置导航栏标题
   */
  setNavBarTitle() {
    const userType = getStorage('userType', 'customer');
    const title = userType === 'inspector' ? '巡检首页' : '车主首页';
    wx.setNavigationBarTitle({
      title: title
    });
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 页面显示时刷新数据
    if (!this.data.isLoading) {
      this.fetchLeaseInfo();
    }

    // 刷新「我的申报」红点（从申报列表页返回时，红点会随之消失）
    this.fetchLeaveNotice();

    // 更新 tabBar 配置和选中状态
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      // 调用updateTabBar刷新整个tab列表（解决切换用户类型后tab显示不正确的问题）
      this.getTabBar().updateTabBar();
    }
  },

  /**
   * 加载本地缓存的用户信息
   */
  loadLocalUserInfo() {
    const token = getStorage('token');
    const userInfo = getStorage('userInfo', {});
    const userType = getStorage('userType', 'customer');
    // 安全：不打印 token 内容与完整用户信息

    const displayName = userInfo.name || '车主';
    const fullPhone = userInfo.phone || '';

    this.setData({
      userInfo: {
        name: displayName,
        phone: fullPhone,
        fullName: displayName,
        fullPhone: fullPhone,
        avatar: userInfo.avatar || ''
      },
      userRole: userInfo.role || userType || 'customer'
    });
  },

  /**
   * 手机号脱敏处理
   * @param {string} phone - 原始手机号
   * @returns {string} 脱敏后的手机号
   */
  maskPhone(phone) {
    // 安全检查：确保 phone 是字符串且有值
    if (!phone || typeof phone !== 'string' || phone.length !== 11) {
      return phone || '';
    }
    return phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2');
  },

  /**
   * 格式化车牌号显示
   * @param {string} plate - 原始车牌号
   * @returns {string} 格式化后的车牌号
   */
  formatPlateNumber(plate) {
    if (!plate) return '';
    // 返回紧凑格式，不添加空格和点号
    // 例如：辽A12345 -> 辽A12345
    return plate.replace(/[\s·]/g, '');
  },

  /**
   * 计算状态
   * @param {number} remainingDays - 剩余天数
   * @returns {object} 状态信息
   */
  calculateStatus(remainingDays) {
    if (remainingDays <= 0) {
      return {
        status: 'expired',
        statusText: '已用完'
      };
    } else if (remainingDays <= 7) {
      return {
        status: 'expiring',
        statusText: '即将用完'
      };
    } else {
      return {
        status: 'normal',
        statusText: '正常'
      };
    }
  },

  /**
   * 处理租赁数据
   * @param {array} leases - 原始租赁数据
   * @returns {array} 处理后的数据
   */
  processLeaseData(leases) {
    // 安全检查：确保 leases 是数组
    if (!leases || !Array.isArray(leases)) {
      return [];
    }
    
    return leases.map((lease, index) => {
      // 后端权威状态优先：terminated(退租)/expired 或额度用完(is_expired) → 终态，
      // 不能只看剩余天数（已退租的租约剩余天数仍 >0，会误显示为「正常」）
      let statusInfo;
      if (lease.is_expired === true) {
        statusInfo = {
          status: 'expired',
          statusText: lease.status === 'terminated' ? '已退租' : '已用完'
        };
      } else {
        statusInfo = this.calculateStatus(lease.remaining_days || 0);
      }
      
      // 新的API已经返回扁平结构，直接使用
      const spaceId = lease.space_id || lease.space?.space_id || '-';
      const area = lease.area || lease.space?.area || '-';
      const spaceNo = lease.space_no || lease.space?.space_no || spaceId;
      const plateNumber = lease.plate_number || lease.vehicle?.plate_number || '';
      const expiryDate = lease.expiry_date || lease.end_date || '';
      
      
      return Object.assign({}, lease, {
        space_id: spaceId,
        area: area,
        space_no: spaceNo,
        plate_number: plateNumber,
        expiry_date: expiryDate,
        formattedPlate: this.formatPlateNumber(plateNumber),
        status: statusInfo.status,
        statusText: statusInfo.statusText,
        // 新增：业务核心字段
        total_days: lease.total_days || 0,
        used_days: lease.used_days || 0,
        remaining_days: lease.remaining_days || 0,
        total_amount: lease.total_amount !== undefined && lease.total_amount !== null ? Number(lease.total_amount) : null,
        total_amount_display: (lease.total_amount !== undefined && lease.total_amount !== null) ? Number(lease.total_amount).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '待补充',
        // 使用进度条已从卡片移除，这里不再计算使用百分比（省掉每张卡片一次除法与取整）
        // 最近 7 天停车记录（页面渲染时异步加载）
        recentDays: [],
        recentLoading: false,
      });
    });
  },

  /**
   * 刷新「我的申报」红点
   *
   * 判定口径：服务端返回该租户申报的最大变更时间戳（覆盖车主自助提交、巡检员现场代报、
   * 管理员审批通过/驳回与手动设置），与本地记录的「已查看时间」比较，有更新即亮红点。
   * 进入申报列表页会写入已读时间，返回本页时 onShow 重新计算，红点自然消失。
   * 失败静默：红点只是提示，不能因为一次查询失败打断主流程或反复弹错。
   */
  async fetchLeaveNotice() {
    const userType = getStorage('userType', '');
    const userRole = this.data.userRole || userType;
    if (userRole === 'inspector') {
      this.setData({ hasLeaveNotice: false });
      return;
    }

    try {
      const res = await ownerApi.getLeaveNotice();
      // 判定口径集中在 utils/notice.js：服务端最新变更时间戳 > 本地已读时间戳
      this.setData({ hasLeaveNotice: hasUnread(res && res.latest_change_at) });
    } catch (e) {
      // 静默：保留上一次的红点状态
    }
  },

  /**
   * 获取租赁信息
   */
  async fetchLeaseInfo() {
    if (this.data.isLoading) return;

    // 巡检员不显示租赁信息（同时检查 userRole 和 userType）
    const userType = getStorage('userType', '');
    const userRole = this.data.userRole || userType;
    if (userRole === 'inspector') {
      this.setData({
        leases: [],
        isLoading: false,
        userRole: 'inspector'
      });
      return;
    }

    this.setData({ isLoading: true });
    
    // 显示加载提示
    Toast.loading('加载中...');

    try {
      // 调用API获取租赁信息
      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
      const result = await ownerApi.getLeaseInfo({ loading: false });

      // 处理数据 - 兼容多种返回格式
      let leases = [];
      if (Array.isArray(result)) {
        leases = result;
      } else if (result.leases && Array.isArray(result.leases)) {
        leases = result.leases;
      } else if (result.data && Array.isArray(result.data)) {
        leases = result.data;
      }
      
      const processedLeases = this.processLeaseData(leases);

      // 从本地存储读取用户信息（登录时已保存）
      const storedUserInfo = getStorage('userInfo', {});
      const fullPhone = storedUserInfo.phone || '';

      this.setData({
        userInfo: {
          name: storedUserInfo.name || '车主',
          phone: fullPhone,
          fullName: storedUserInfo.name || '车主',
          fullPhone: fullPhone,
          avatar: storedUserInfo.avatar || ''
        },
        leases: processedLeases,
        isLoading: false
      });

      // 异步加载每个车位的"最近 7 天停车记录"（业务核心展示）
      this.loadRecentDaysForAll(processedLeases);

    } catch (error) {
      console.error('user页面 - 获取租赁信息失败:', error);
      this.setData({ isLoading: false });

      // 显示错误但不跳转
      Toast(error.message || '获取信息失败，请重试');

      // 401错误不跳转，保留在当前页面
      if (error.message && error.message.includes('401')) {
        // 清除无效token
        const { removeStorage } = require('../../utils/storage');
        removeStorage('token');
        // 不跳转，让用户手动处理
      }
      // 其他错误显示空列表，不再使用模拟数据（避免向车主展示虚假租赁信息）
    } finally {
      // 隐藏加载提示
      Toast.clear();
    }
  },

  /**
   * 查看详情
   * @param {object} e - 事件对象
   */
  onViewDetail(e) {
    const index = e.currentTarget.dataset.index;
    const lease = this.data.leases[index];

    if (!lease) return;

    // 跳转到租赁详情页，对参数进行编码
    const spaceId = encodeURIComponent(lease.space_id);
    const plateNumber = encodeURIComponent(lease.plate_number || '');
    wx.navigateTo({
      url: `/pages/user/detail?spaceId=${spaceId}&plateNumber=${plateNumber}`
    });
  },

  /**
   * 查看巡检记录
   * @param {object} e - 事件对象
   */
  onViewRecords(e) {
    const index = e.currentTarget.dataset.index;
    const lease = this.data.leases[index];

    if (!lease) return;

    // 跳转到巡检记录页，对参数进行编码
    const spaceId = encodeURIComponent(lease.space_id);
    const plateNumber = encodeURIComponent(lease.plate_number || '');
    wx.navigateTo({
      url: `/pages/user/records?spaceId=${spaceId}&plateNumber=${plateNumber}`
    });
  },

  /**
   * 联系管理员
   */
  onContactAdmin() {
    Dialog.alert({
      title: '联系管理员',
      message: '如有问题，请联系停车场管理处\n电话：024-12345678',
      confirmButtonText: '知道了'
    });
  },

  /**
   * 跳转到巡检区域页（巡检员）
   */
  onGoToAreas() {
    wx.switchTab({
      url: '/pages/areas/areas'
    });
  },

  /**
   * 跳转到巡检记录页（巡检员）
   */
  onGoToRecords() {
    wx.switchTab({
      url: '/pages/records/records'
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
    this.setData({
      showSettings: false
    });
    wx.navigateTo({
      url: '/pages/reset-password/reset-password'
    });
  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onPullDownRefresh() {
    this.setData({ isRefreshing: true });

    // 重新获取数据
    this.fetchLeaseInfo().then(() => {
      this.setData({ isRefreshing: false });
      wx.stopPullDownRefresh();

      Toast({
        message: '刷新成功',
        position: 'middle',
        duration: 1500
      });
    }).catch(() => {
      this.setData({ isRefreshing: false });
      wx.stopPullDownRefresh();
    });
  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom() {
    // 如果有分页加载需求，可以在这里实现
  },

  /**
   * 用户点击右上角分享
   */
  onShareAppMessage() {
    return {
      title: '智慧停车巡检系统',
      path: '/pages/login/login'
    };
  },

  /**
   * 点击退出登录
   */
  onLogout() {
    // 显示确认弹窗
    wx.showModal({
      title: '确认退出',
      content: '确定要退出登录吗？',
      confirmText: '确认退出',
      cancelText: '取消',
      confirmColor: '#ee0a24',
      success: (res) => {
        if (res.confirm) {
          // 确认退出
          this.onConfirmLogout();
        } else {
          // 取消退出
          this.onCancelLogout();
        }
      }
    });
  },

  /**
   * 确认退出登录
   */
  async onConfirmLogout() {
    try {
      // 先在服务端吊销 token，再清本地存储 —— 顺序不能反（2026-09-17 修复）。
      // 历史缺陷：这里只清本地，服务端 token 仍有效，被抓包留存后依然可调用接口。
      // utils/api.js 已定义 loginApi.logout（POST /api/logout）却从未被调用，属死代码。
      // 请求拦截器在 request() 内**同步**读取本地 token，所以必须放在 removeStorage 之前。
      // 网络失败不能挡住退出：catch 掉即可，本地登录态照清。
      try {
        await loginApi.logout({ silent: true });
      } catch (e) {
        // 静默：吊销失败也要让用户退得掉
      }

      // 清掉可能仍在显示的加载遮罩，避免退出后遮罩跟着登录页
      loading.reset();

      // 清除本地存储的登录信息
      // 注意：必须用 storage.js 封装（带 parking_ 前缀），
      // 历史 bug：直接 wx.removeStorageSync('token') 删的是无前缀 key，token 实际未被清除
      // 先清申报红点已读时间，再清 userInfo：
      // 已读时间的存储键按账号派生，必须在 userInfo 被删除前调用才清得掉
      clearRead();
      removeStorage('token');
      removeStorage('userInfo');
      removeStorage('userType');
      removeStorage('inspectorInfo');

      // 清除全局数据
      const app = getApp();
      if (app) {
        app.globalData.userInfo = null;
        app.globalData.token = null;
        app.globalData.userRole = null;
        app.globalData.userType = null;
        app.globalData.isLogin = false;
      }

      // 跳转到登录页
      wx.reLaunch({
        url: '/pages/login/login'
      });
    } catch (error) {
      console.error('退出登录失败:', error);
      Toast.fail('退出失败，请重试');
    }
  },

  /**
   * 取消退出登录
   */
  onCancelLogout() {
  },

  /**
   * 为每个车位加载"最近 7 天每日停车记录"
   * 这是车主端核心展示：车位每天停了什么车（租户车 / 临时出租车 / 没车）
   *
   * 性能专项（2026-09-14）：
   *  - 原先对每个车位各发一次请求（实测 6 车位 = 6 次请求 / 24 条 SQL），且每次都会弹一次全屏遮罩。
   *  - 现改为一次批量接口（groups 按车位返回）；失败时回退到逐车位请求，
   *    以兼容「新前端 + 旧后端」的发布窗口（旧后端不认识 space_ids 会 4xx）。
   *  - 全程 loading:false：本页已有 recentLoading 卡片级反馈，不再弹全屏遮罩。
   */
  async loadRecentDaysForAll(leases) {
    if (!Array.isArray(leases) || leases.length === 0) return;

    const spaceIds = [];
    const indicesBySpace = {};
    leases.forEach((lease, i) => {
      const sid = lease && lease.space_id;
      if (!sid) return;
      if (!indicesBySpace[sid]) {
        indicesBySpace[sid] = [];
        spaceIds.push(sid);
      }
      indicesBySpace[sid].push(i);
    });
    if (spaceIds.length === 0) return;

    // 卡片级加载态：一次 setData 置全部为 true
    const loadingPatch = {};
    spaceIds.forEach(sid => {
      indicesBySpace[sid].forEach(idx => { loadingPatch[`leases[${idx}].recentLoading`] = true; });
    });
    this.setData(loadingPatch);

    try {
      const result = await ownerApi.getGroupedInspectionsBatch(spaceIds, 7, { loading: false });
      const groups = result && result.groups;
      if (!groups || typeof groups !== 'object') {
        throw new Error('批量接口返回结构不符合预期');
      }

      const patch = {};
      spaceIds.forEach(sid => {
        const raw = Array.isArray(groups[sid]) ? groups[sid] : [];
        const days = raw.map(d => this.formatRecentDay(d));
        indicesBySpace[sid].forEach(idx => {
          patch[`leases[${idx}].recentDays`] = days;
          patch[`leases[${idx}].recentLoading`] = false;
        });
      });
      this.setData(patch);
    } catch (e) {
      console.warn('批量加载最近7天记录失败，回退逐车位请求:', e && e.message);
      // 回退：逐车位并发（保持原有能力，不再串行）
      await Promise.all(spaceIds.map(sid => this.loadRecentDaysFor(indicesBySpace[sid][0], sid, indicesBySpace[sid])));
    }
  },

  async loadRecentDaysFor(index, spaceId, indices = null) {
    if (!spaceId) return;
    const targets = Array.isArray(indices) && indices.length ? indices : [index];

    const loadingPatch = {};
    targets.forEach(i => { loadingPatch[`leases[${i}].recentLoading`] = true; });
    this.setData(loadingPatch);

    try {
      const result = await ownerApi.getGroupedInspections({ space_id: spaceId, days: 7 }, { loading: false });
      let days = [];
      if (result && result.days && Array.isArray(result.days)) {
        days = result.days.map(d => this.formatRecentDay(d));
      }
      const patch = {};
      targets.forEach(i => {
        patch[`leases[${i}].recentDays`] = days;
        patch[`leases[${i}].recentLoading`] = false;
      });
      this.setData(patch);
    } catch (e) {
      console.error('加载最近7天记录失败', e);
      const patch = {};
      targets.forEach(i => { patch[`leases[${i}].recentLoading`] = false; });
      this.setData(patch);
    }
  },

  /**
   * 把后端按天分组的记录转换成"日期标签 + 类别（租户/临时/无）"的展示结构
   */
  formatRecentDay(d) {
    return {
      date: d.date,
      // 日期标签统一为「2026/9/12」：带年份，跨年查看时不会出现「1/5」这种判断不出年份的歧义。
      // 这里用正则拆字符串而不是 new Date()：既避开 iOS 对非 ISO 格式解析失败，
      // 也不受设备时区影响（原先 new Date + getMonth 在跨时区时会串日期）
      dateLabel: this.formatDayLabel(d.date),
      tenant: d.tenant || null,
      temporary: d.temporary || null,
    };
  },

  /**
   * 日期标签格式化：YYYY-MM-DD → 2026/9/12（月、日不补前导零，行内更紧凑）
   * 识别不了的值原样返回，不抛异常
   */
  formatDayLabel(raw) {
    const m = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return raw || '';
    return `${m[1]}/${Number(m[2])}/${Number(m[3])}`;
  },

  /**
   * 初始化闲置申报的日期边界与快捷选项。
   * 每次打开弹窗都重算，避免 App 跨天后「今天/明天」仍停留在上一次的日期。
   */
  initLeaveDateOptions() {
    const minTs = startOfToday();
    this.setData({
      leavePickerMinDate: minTs,
      // 选择器实际生效的下限：选结束日期时以起始日期为下限，从源头杜绝「结束早于起始」
      leavePickerActiveMin: minTs,
      // 上限给一年，足够覆盖出差/装修等申报场景，同时避免无穷滑动
      leavePickerMaxDate: todayPlus(365),
      leaveQuickStarts: buildQuickOptions([
        ['今天', 0],
        ['明天', 1],
        ['后天', 2],
      ]),
      leaveQuickEnds: buildQuickOptions([
        ['3天后', 3],
        ['一周后', 7],
        ['半个月后', 15],
        ['一个月后', 30],
      ]),
    });
  },

  /**
   * 弹层开关状态同步到自定义 tabbar：
   * 任一弹层（申报弹窗/日期选择器）打开时隐藏整个 tabbar。
   * 终极修复：不依赖 z-index 层级关系，直接 display:none，
   * 杜绝「tabbar 盖住弹窗底部按钮」这一类问题。
   */
  syncLeaveTabBar() {
    const bar = typeof this.getTabBar === 'function' && this.getTabBar();
    if (bar && bar.setData) {
      bar.setData({ hidden: this.data.showLeaveDialog || this.data.showLeaveDatePicker });
    }
  },

  /**
   * 闲置申报：打开弹窗
   */
  onShowLeave(e) {
    const idx = e.currentTarget.dataset.index;
    const lease = this.data.leases[idx];
    if (!lease) return;
    this.initLeaveDateOptions();
    this.setData({
      showLeaveDialog: true,
      leaveForm: {
        lease_id: lease.lease_id,
        space_id: lease.space_id,
        // space_no 已含区域前缀（如 C区-001），不再重复拼 area
        spaceLabel: lease.space_no,
        start_date: '',
        end_date: '',
        reason: '',
      },
    });
    this.syncLeaveTabBar();
  },

  onCloseLeaveDialog() {
    this.setData({ showLeaveDialog: false });
    this.syncLeaveTabBar();
  },

  onLeaveReasonChange(e) {
    this.setData({ 'leaveForm.reason': e.detail });
  },

  /**
   * 打开日期选择器（原生 picker-view，自建三列）。
   */
  onPickLeaveDate(e) {
    const field = e.currentTarget.dataset.field;
    const todayTs = this.data.leavePickerMinDate;
    // 选结束日期时，下限抬到起始日期
    const startTs = field === 'end_date' ? ymdToTs(this.data.leaveForm.start_date) : NaN;
    const activeMin = (!isNaN(startTs) && startTs > todayTs) ? startTs : todayTs;

    const current = this.data.leaveForm[field];
    const currentTs = current ? ymdToTs(current) : NaN;
    // 没选过就聚焦到下限（起始日期即今天），已选过就聚焦到已选那天
    let focusTs = isNaN(currentTs) ? activeMin : currentTs;
    focusTs = Math.max(focusTs, activeMin);
    focusTs = Math.min(focusTs, this.data.leavePickerMaxDate);

    const cols = buildDateColumns(activeMin, this.data.leavePickerMaxDate, focusTs);
    this.setData({
      showLeaveDatePicker: true,
      leavePickerField: field,
      leavePickerTitle: field === 'start_date' ? '选择起始日期' : '选择结束日期',
      leavePickerActiveMin: activeMin,
      leavePickerYears: cols.years,
      leavePickerMonths: cols.months,
      leavePickerDays: cols.days,
      leavePickerIndexes: cols.indexes,
      leavePickerYear: cols.focusY,
      leavePickerMonth: cols.focusM,
      leavePickerDay: cols.focusD,
      leavePickerPreview: `${cols.focusY}-${pad2(cols.focusM)}-${pad2(cols.focusD)}`,
    });
    this.syncLeaveTabBar();
  },

  onCloseLeaveDatePicker() {
    this.setData({ showLeaveDatePicker: false });
    this.syncLeaveTabBar();
  },

  /**
   * 原生 picker-view 滚动/点选触发，detail.value 是 [年,月,日] 索引数组。
   * 年或月变化时重算可选日列并夹取日索引。
   */
  onLeavePickerViewChange(e) {
    const picked = e.detail.value;
    const yi = picked[0];
    const mi = picked[1];
    const di = picked[2];
    const year = this.data.leavePickerYears[yi];
    const month = this.data.leavePickerMonths[mi];
    const min = new Date(this.data.leavePickerActiveMin);
    const max = new Date(this.data.leavePickerMaxDate);
    const days = buildDays(year, month, min, max);
    let dIdx = di;
    if (dIdx >= days.length) dIdx = days.length - 1;
    const day = days[dIdx];
    this.setData({
      leavePickerDays: days,
      leavePickerYear: year,
      leavePickerMonth: month,
      leavePickerDay: day,
      leavePickerIndexes: [yi, mi, dIdx],
      leavePickerPreview: `${year}-${pad2(month)}-${pad2(day)}`,
    });
  },

  /** 自建工具栏的「确定」：把选中的年月日写回申报表单 */
  onLeavePickerConfirm() {
    const { leavePickerField, leavePickerYear, leavePickerMonth, leavePickerDay } = this.data;
    this.setData({ showLeaveDatePicker: false });
    this.syncLeaveTabBar();
    if (!leavePickerYear) return;
    this.applyLeaveDate(leavePickerField, `${leavePickerYear}-${pad2(leavePickerMonth)}-${pad2(leavePickerDay)}`);
  },

  /** 空实现，只为让 catch:touchmove 有接收方，阻断滚动穿透 */
  noop() {},

  /**
   * 快捷选择（今天/明天/后天…）
   * 与闲置上报页保持一致：点完给一条淡提示，让「已写入哪个日期」可见。
   */
  onQuickPickLeaveDate(e) {
    const { field, date } = e.currentTarget.dataset;
    if (!field || !date) return;
    this.applyLeaveDate(field, date);
    const label = field === 'start_date' ? '起始日期' : '结束日期';
    Toast.show(`已选${label}：${date}`, 'info', 1200);
  },

  /**
   * 写入申报日期。
   * 起始日期是锚点：结束日期始终跟随，不得早于起始。
   * 选择器已用起始日期作为下限，这里的校正只兜底快捷按钮与历史数据。
   */
  applyLeaveDate(field, date) {
    const patch = {};
    const start = this.data.leaveForm.start_date;
    const end = this.data.leaveForm.end_date;

    if (field === 'start_date') {
      patch['leaveForm.start_date'] = date;
      if (end && end < date) patch['leaveForm.end_date'] = date;
    } else {
      patch['leaveForm.end_date'] = (start && date < start) ? start : date;
    }
    this.setData(patch);
  },

  async onSubmitLeave() {
    // 防重入：连点不会重复发请求
    if (this.data.leaveSubmitting) return;

    const f = this.data.leaveForm;
    if (!f.start_date || !f.end_date) {
      Toast('请选择起始和结束日期');
      return;
    }
    // 后端规则是 start_date after_or_equal:today，先在前端拦一道，避免无谓的 400
    const todayStr = tsToYmd(this.data.leavePickerMinDate);
    if (f.start_date < todayStr) {
      Toast('起始日期不能早于今天');
      return;
    }
    if (f.start_date > f.end_date) {
      Toast('起始日期不能晚于结束日期');
      return;
    }
    this.setData({ leaveSubmitting: true });
    try {
      // 响应拦截器已解包信封：能走到这里即提交成功（失败会 reject 进 catch）
      await ownerApi.createLeaveRequest({
        space_id: f.space_id,
        start_date: f.start_date,
        end_date: f.end_date,
        reason: f.reason || '',
      });
      Toast.success('申报已提交，可在「我的上报」查看审批进度');
      this.setData({ showLeaveDialog: false, leaveSubmitting: false });
      this.syncLeaveTabBar();
      // 刷新租赁列表：让用户立刻看到这条申报对应车位的状态变化，
      // 避免"提交完界面毫无动静、不知道成没成"的困惑
      this.fetchLeaseInfo();
    } catch (e) {
      console.error('提交闲置申报失败', e);
      Toast.fail(e.message || '提交失败，请重试');
      this.setData({ leaveSubmitting: false });
    }
  }
});
