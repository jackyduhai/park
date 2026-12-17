/**
 * 自定义 TabBar 组件
 * 根据用户类型（巡检员/车主）显示不同的导航
 */

const { getStorage } = require('../utils/storage');

Component({
  data: {
    selected: 0,
    userType: '', // 'inspector' 或 'owner'
    // 页面弹窗打开时由页面通过 getTabBar().setData({ hidden: true }) 置 true，
    // 隐藏整个 tabbar（终极修复：不依赖 z-index 层级关系）
    hidden: false,
    // 巡检员导航配置（3个）
    inspectorTabs: [
      {
        pagePath: '/pages/areas/areas',
        text: '巡检',
        icon: '/images/tabbar/tab-inspect-inactive.png',
        iconActive: '/images/tabbar/tab-inspect-active.png'
      },
      {
        pagePath: '/pages/records/records',
        text: '记录',
        icon: '/images/tabbar/tab-records-inactive.png',
        iconActive: '/images/tabbar/tab-records-active.png'
      },
      {
        pagePath: '/pages/user/profile',
        text: '我的',
        icon: '/images/tabbar/tab-user-inactive.png',
        iconActive: '/images/tabbar/tab-user-active.png'
      }
    ],
    // 车主导航配置（仅2个：我的租赁、我的）
    ownerTabs: [
      {
        pagePath: '/pages/user/index',
        text: '我的租赁',
        icon: '/images/tabbar/tab-parking-inactive.png',
        iconActive: '/images/tabbar/tab-parking-active.png'
      },
      {
        pagePath: '/pages/user/profile',
        text: '我的',
        icon: '/images/tabbar/tab-user-inactive.png',
        iconActive: '/images/tabbar/tab-user-active.png'
      }
    ],
    list: [] // 当前显示的导航
  },

  attached() {
    this.updateTabBar();
  },

  methods: {
    // 更新 TabBar 显示
    updateTabBar() {
      const userType = getStorage('userType', '');
      const list = userType === 'inspector' ? this.data.inspectorTabs : this.data.ownerTabs;
      
      // 获取当前页面路径，设置选中状态
      const pages = getCurrentPages();
      const currentPage = pages[pages.length - 1];
      const currentPath = currentPage ? '/' + currentPage.route : '';
      
      const selected = list.findIndex(item => item.pagePath === currentPath);
      
      this.setData({
        userType,
        list,
        selected: selected > -1 ? selected : 0
      });
    },

    // 切换 Tab
    switchTab(e) {
      const { index, path } = e.currentTarget.dataset;
      
      wx.switchTab({
        url: path
      });
      
      this.setData({
        selected: index
      });
    }
  }
});
