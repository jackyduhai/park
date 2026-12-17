/**
 * 消息中心页面
 * 展示消息列表、支持查看详情、删除消息、清空消息
 * 设计考虑老年人使用：大字体、清晰的消息分类标识
 */

const { Toast } = require('../../utils/toast');
const { Dialog } = require('../../utils/dialog');
const { messageApi, pickList } = require('../../utils/api');
const { getStorage, setStorage } = require('../../utils/storage');

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 消息列表
    messageList: [],
    // 是否加载中
    isLoading: false,
    // 是否下拉刷新中
    isRefreshing: false,
    // 当前页码
    page: 1,
    // 每页数量
    pageSize: 20,
    // 是否还有更多数据
    hasMore: true,
    // 未读消息数量
    unreadCount: 0,
    // 当前选中的消息类型筛选
    activeFilter: 'all',
    // 消息类型筛选选项
    filterOptions: [
      { value: 'all', label: '全部' },
      { value: 'expiry', label: '到期' },
      { value: 'mismatch', label: '错配' },
      { value: 'renewal', label: '续费' },
      { value: 'inspection', label: '巡检' }
    ]
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    this.loadMessageList();
    // 性能专项（2026-09-14）：首屏由 onLoad 负责，标记后紧随的 onShow 不再重复拉一次未读数
    this._skipNextShowUnread = true;
    this.loadUnreadCount();
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 更新 TabBar 选中状态（消息是第3个 tab）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({
        selected: 2
      });
    }
    // 刷新未读数量（首次进入已由 onLoad 拉过，跳过以免重复请求）
    if (this._skipNextShowUnread) {
      this._skipNextShowUnread = false;
    } else {
      this.loadUnreadCount();
    }
  },

  /**
   * 加载消息列表
   */
  async loadMessageList(reset = false) {
    if (this.data.isLoading) return;

    if (reset) {
      this.setData({
        page: 1,
        hasMore: true,
        messageList: []
      });
    }

    if (!this.data.hasMore && !reset) return;

    this.setData({ isLoading: true });
    
    // 显示加载提示
    Toast.loading('加载消息...');

    try {
      const params = {
        page: this.data.page,
        pageSize: this.data.pageSize,
        type: this.data.activeFilter === 'all' ? '' : this.data.activeFilter
      };

      // 调用消息接口（禁用自动loading，使用手动loading）
      const result = await messageApi.getList(params, { loading: false });
      // 统一走 pickList（后端分页结构已统一为 { list, pagination }）
      const messages = pickList(result);

      // 处理消息数据
      const processedMessages = messages.map(msg => this.processMessageData(msg));

      this.setData({
        messageList: reset ? processedMessages : (this.data.messageList || []).concat(processedMessages),
        page: this.data.page + 1,
        hasMore: messages.length >= this.data.pageSize,
        isLoading: false
      });
    } catch (error) {
      console.error('加载消息列表失败:', error);
      this.setData({ isLoading: false });

      Toast(error.message || '加载消息失败');
    } finally {
      // 隐藏加载提示
      Toast.clear();
    }
  },

  /**
   * 处理消息数据
   */
  processMessageData(msg) {
    // 格式化时间
    const formattedTime = this.formatTime(msg.create_time || msg.created_at);
    
    // 获取消息类型配置
    const typeConfig = this.getMessageTypeConfig(msg.type);

    return Object.assign({}, msg, {
      formattedTime,
      typeLabel: typeConfig.label,
      typeColor: typeConfig.color,
      typeIcon: typeConfig.icon,
      // 摘要内容（限制长度）
      summary: this.getMessageSummary(msg.content)
    });
  },

  /**
   * 获取消息类型配置
   */
  getMessageTypeConfig(type) {
    const config = {
      // DB 实际写入的 type 值
      system: { label: '系统通知', color: '#999', icon: 'bell-o' },
      inspection: { label: '巡检通知', color: '#1989fa', icon: 'eye-o' },
      lease: { label: '租赁通知', color: '#07c160', icon: 'passed' },
      expiry_reminder: { label: '到期提醒', color: '#ff976a', icon: 'clock-o' },
      expiry_today: { label: '今日到期', color: '#ee0a24', icon: 'clock-o' },
      mismatch: { label: '错配提醒', color: '#ee0a24', icon: 'warning-o' },
      renewal: { label: '续费通知', color: '#07c160', icon: 'passed' },
      // 兼容旧小程序传过来的别名（与后端 type 筛选对齐）
      expiry: { label: '到期提醒', color: '#ff976a', icon: 'clock-o' },
      other: { label: '其他', color: '#999', icon: 'bell-o' }
    };
    return config[type] || config.other;
  },

  /**
   * 获取消息摘要
   */
  getMessageSummary(content) {
    if (!content) return '';
    // 限制长度，去除HTML标签
    const plainText = content.replace(/<[^>]+>/g, '');
    return plainText.length > 50 ? plainText.substring(0, 50) + '...' : plainText;
  },

  /**
   * 格式化时间
   */
  formatTime(timeStr) {
    if (!timeStr) return '';
    const date = new Date(timeStr);
    // iOS 对 YYYY-MM-DD HH:mm:ss 解析不稳定，兜底 NaN 判断
    if (isNaN(date.getTime())) {
      // 尝试清理时区/空格后再解析
      const cleaned = timeStr.replace(/\s+/g, 'T').replace(/Z$/i, '+00:00');
      const fallback = new Date(cleaned).getTime();
      if (isNaN(fallback)) return timeStr;
      date.setTime(fallback);
    }
    const now = new Date();
    const diff = now - date;
    
    // 小于1小时显示"X分钟前"
    if (diff < 60 * 60 * 1000) {
      const minutes = Math.floor(diff / (60 * 1000));
      return minutes < 1 ? '刚刚' : `${minutes}分钟前`;
    }
    
    // 小于24小时显示"X小时前"
    if (diff < 24 * 60 * 60 * 1000) {
      const hours = Math.floor(diff / (60 * 60 * 1000));
      return `${hours}小时前`;
    }
    
    // 小于7天显示"X天前"
    if (diff < 7 * 24 * 60 * 60 * 1000) {
      const days = Math.floor(diff / (24 * 60 * 60 * 1000));
      return `${days}天前`;
    }
    
    // 否则显示具体日期
    const month = date.getMonth() + 1;
    const day = date.getDate();
    return `${month}月${day}日`;
  },

  /**
   * 加载未读消息数量
   */
  async loadUnreadCount() {
    try {
      const result = await messageApi.getUnreadCount();
      this.setData({
        unreadCount: result.count || result.unreadCount || 0
      });
      
      // 更新全局未读数量
      const app = getApp();
      if (app && app.updateUnreadCount) {
        app.updateUnreadCount(result.count || result.unreadCount || 0);
      }
    } catch (error) {
      console.error('加载未读数量失败:', error);
      Toast(error.message || '加载未读数量失败');
    }
  },

  /**
   * 切换消息类型筛选
   */
  onFilterChange(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({
      activeFilter: type
    });
    this.loadMessageList(true);
  },

  /**
   * 查看消息详情
   */
  async onViewDetail(e) {
    const index = e.currentTarget.dataset.index;
    const message = this.data.messageList[index];

    if (!message) return;

    // 标记为已读
    if (!message.is_read) {
      await this.markAsRead(message.id);
      
      // 更新本地状态
      // 不写「计算属性键」写法：增强编译会注入 toPropertyKey helper，
      // 而小程序只在 miniprogram_npm 解析 npm 包，运行时缺失会让页面 JS 直接加载失败。
      // 改为：先给普通对象做下标赋值，再整体 setData（等价，且零运行时依赖）。
      const patch = {};
      patch[`messageList[${index}].is_read`] = true;
      this.setData(patch);
      
      // 更新未读数量
      this.setData({
        unreadCount: Math.max(0, this.data.unreadCount - 1)
      });
    }

    // 详情用弹窗展示（项目内不存在 pages/message/detail 页面，原跳转必然失败）
    wx.showModal({
      title: message.title || '消息详情',
      content: message.content || '',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  /**
   * 标记消息为已读
   */
  async markAsRead(messageId) {
    try {
      await messageApi.markAsRead(messageId);
    } catch (error) {
      console.error('标记已读失败:', error);
    }
  },

  /**
   * 删除消息
   */
  onDeleteMessage(e) {
    const index = e.currentTarget.dataset.index;
    const message = this.data.messageList[index];

    if (!message) return;

    Dialog.confirm({
      title: '确认删除',
      message: '确定要删除这条消息吗？'
    }).then(() => {
      this.deleteMessage(message.id, index);
    }).catch(() => {});
  },

  /**
   * 执行删除消息
   */
  async deleteMessage(messageId, index) {
    try {
      await messageApi.delete(messageId);
      
      // 从列表中移除
      const messageList = this.data.messageList.filter((_, i) => i !== index);
      this.setData({ messageList });
      
      Toast.success('删除成功');
    } catch (error) {
      console.error('删除消息失败:', error);
      Toast.fail('删除失败');
    }
  },

  /**
   * 清空全部消息
   */
  onClearAll() {
    if (this.data.messageList.length === 0) {
      Toast('暂无消息');
      return;
    }

    Dialog.confirm({
      title: '确认清空',
      message: '确定要清空所有消息吗？此操作不可恢复。'
    }).then(() => {
      this.clearAllMessages();
    }).catch(() => {});
  },

  /**
   * 执行清空全部消息
   */
  async clearAllMessages() {
    try {
      await messageApi.clearAll();
      
      this.setData({
        messageList: [],
        unreadCount: 0,
        hasMore: false
      });
      
      Toast.success('清空成功');
    } catch (error) {
      console.error('清空消息失败:', error);
      Toast.fail('清空失败');
    }
  },

  /**
   * 标记全部已读
   */
  async onMarkAllRead() {
    if (this.data.unreadCount === 0) {
      Toast('没有未读消息');
      return;
    }

    try {
      await messageApi.markAllAsRead();
      
      // 更新本地状态
      const messageList = this.data.messageList.map(msg => Object.assign({}, msg, { is_read: true }));
      
      this.setData({
        messageList,
        unreadCount: 0
      });
      
      Toast.success('已全部标为已读');
    } catch (error) {
      console.error('标记全部已读失败:', error);
      Toast.fail('操作失败');
    }
  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onRefresh() {
    this.setData({ isRefreshing: true });

    this.loadMessageList(true).then(() => {
      this.loadUnreadCount();
      this.setData({ isRefreshing: false });
      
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
    if (this.data.hasMore && !this.data.isLoading) {
      this.loadMessageList();
    }
  },

  /**
   * 返回上一页
   */
  onBack() {
    wx.navigateBack();
  }
});
