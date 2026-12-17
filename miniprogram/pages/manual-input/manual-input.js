/**
 * 手动录入车牌号页
 * 支持省份选择、城市字母选择、车牌号码输入
 * 自定义键盘，老年人友好设计
 */

const { Toast } = require('../../utils/toast');
const { validatePlateNumber } = require('../../utils/format');

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 车位信息
    spaceId: '',
    spaceNumber: '',
    areaId: '',
    areaName: '',
    
    // 车牌组成部分
    province: '',
    city: '',
    number: '',
    
    // 弹窗显示状态
    showProvincePicker: false,
    showCityPicker: false,
    showKeyboard: false,
    
    // 省份列表（31个）
    provinces: [
      '京', '津', '冀', '晋', '蒙', '辽', '吉', '黑',
      '沪', '苏', '浙', '皖', '闽', '赣', '鲁', '豫',
      '鄂', '湘', '粤', '桂', '琼', '渝', '川', '贵',
      '云', '藏', '陕', '甘', '青', '宁', '新'
    ],
    
    // 城市字母列表（24个，不含I、O）
    cityLetters: [
      'A', 'B', 'C', 'D', 'E', 'F',
      'G', 'H', 'J', 'K', 'L', 'M',
      'N', 'P', 'Q', 'R', 'S', 'T',
      'U', 'V', 'W', 'X', 'Y', 'Z'
    ],
    
    // 键盘按键（数字+字母，不含I、O）
    keyboardKeys: [
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
      ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'P', '港', '澳'],
      ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '学'],
      ['Z', 'X', 'C', 'V', 'B', 'N', 'M', '警', '删除', '完成']
    ]
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    const { space_id, space_number, area_id, area_name, plate_number } = options;
    
    this.setData({
      spaceId: space_id || '',
      spaceNumber: space_number ? decodeURIComponent(space_number) : '',
      areaId: area_id || '',
      areaName: area_name ? decodeURIComponent(area_name) : ''
    });
    
    // 如果有传入的车牌号，解析填充
    if (plate_number) {
      this.parsePlateNumber(decodeURIComponent(plate_number));
    }
    
    // 设置导航栏标题
    wx.setNavigationBarTitle({
      title: '手动录入车牌号'
    });
  },

  /**
   * 解析车牌号
   * @param {string} plate - 车牌号
   */
  parsePlateNumber(plate) {
    // 移除空格和特殊字符
    plate = plate.replace(/[\s·]/g, '');
    
    if (plate.length >= 2) {
      const province = plate.charAt(0);
      const city = plate.charAt(1);
      const number = plate.substring(2);
      
      // 验证省份是否合法
      if (this.data.provinces.includes(province)) {
        this.setData({ province });
      }
      
      // 验证城市字母是否合法
      if (this.data.cityLetters.includes(city)) {
        this.setData({ city });
      }
      
      if (number) {
        this.setData({ number });
      }
    }
  },

  /**
   * 显示省份选择器
   */
  onShowProvincePicker() {
    this.setData({ showProvincePicker: true });
  },

  /**
   * 关闭省份选择器
   */
  onCloseProvincePicker() {
    this.setData({ showProvincePicker: false });
  },

  /**
   * 选择省份
   * @param {Object} e - 事件对象
   */
  onSelectProvince(e) {
    const province = e.currentTarget.dataset.province;
    this.setData({
      province,
      showProvincePicker: false
    });
    
    // 如果城市未选择，自动打开城市选择器
    if (!this.data.city) {
      this.setData({ showCityPicker: true });
    }
  },

  /**
   * 显示城市选择器
   */
  onShowCityPicker() {
    if (!this.data.province) {
      Toast('请先选择省份');
      return;
    }
    this.setData({ showCityPicker: true });
  },

  /**
   * 关闭城市选择器
   */
  onCloseCityPicker() {
    this.setData({ showCityPicker: false });
  },

  /**
   * 选择城市字母
   * @param {Object} e - 事件对象
   */
  onSelectCity(e) {
    const city = e.currentTarget.dataset.city;
    this.setData({
      city,
      showCityPicker: false
    });
    
    // 自动打开键盘
    this.setData({ showKeyboard: true });
  },

  /**
   * 显示自定义键盘
   */
  onShowKeyboard() {
    if (!this.data.province) {
      Toast('请先选择省份');
      return;
    }
    if (!this.data.city) {
      Toast('请先选择城市');
      return;
    }
    this.setData({ showKeyboard: true });
  },

  /**
   * 关闭自定义键盘
   */
  onCloseKeyboard() {
    this.setData({ showKeyboard: false });
  },

  /**
   * 键盘按键点击
   * @param {Object} e - 事件对象
   */
  onKeyTap(e) {
    const key = e.currentTarget.dataset.key;
    
    if (key === '删除') {
      this.onDeleteKey();
    } else if (key === '完成') {
      this.onCloseKeyboard();
    } else {
      this.onInputKey(key);
    }
  },

  /**
   * 输入字符
   * @param {string} key - 输入的字符
   */
  onInputKey(key) {
    const currentNumber = this.data.number;
    
    // 限制长度为7位（新能源车牌）
    if (currentNumber.length >= 7) {
      return;
    }
    
    this.setData({
      number: currentNumber + key
    });
  },

  /**
   * 删除字符
   */
  onDeleteKey() {
    const currentNumber = this.data.number;
    if (currentNumber.length > 0) {
      this.setData({
        number: currentNumber.slice(0, -1)
      });
    }
  },

  /**
   * 获取完整车牌号
   * @returns {string} 完整车牌号
   */
  getFullPlateNumber() {
    const { province, city, number } = this.data;
    if (!province || !city || !number) {
      return '';
    }
    return `${province}${city}${number}`;
  },

  /**
   * 获取格式化的车牌号（带分隔符）
   * @returns {string} 格式化的车牌号
   */
  getFormattedPlateNumber() {
    // 返回紧凑格式，不添加空格和点号
    return this.getFullPlateNumber();
  },

  /**
   * 确认提交
   */
  onConfirm() {
    const fullPlate = this.getFullPlateNumber();
    
    if (!this.data.province) {
      Toast('请选择省份');
      return;
    }
    
    if (!this.data.city) {
      Toast('请选择城市');
      return;
    }
    
    if (!this.data.number || this.data.number.length < 5) {
      Toast('车牌号码至少5位');
      return;
    }
    
    // 验证车牌格式
    if (!validatePlateNumber(fullPlate)) {
      wx.showModal({
        title: '提示',
        content: '车牌号格式可能不正确，是否继续？',
        confirmText: '继续',
        cancelText: '修改',
        success: (res) => {
          if (res.confirm) {
            this.submitPlateNumber(fullPlate);
          }
        }
      });
    } else {
      this.submitPlateNumber(fullPlate);
    }
  },

  /**
   * 提交车牌号
   * @param {string} plateNumber - 车牌号
   */
  submitPlateNumber(plateNumber) {
    // 返回上一页并传递车牌号
    const pages = getCurrentPages();
    const prevPage = pages[pages.length - 2];
    
    if (prevPage && prevPage.setData) {
      prevPage.setData({
        recognizedPlate: this.getFormattedPlateNumber(),
        manualPlateNumber: this.getFormattedPlateNumber()
      });
    }
    
    wx.navigateBack({
      success: () => {
        Toast.success('已录入');
      }
    });
  },

  /**
   * 返回上一页
   */
  onBack() {
    wx.navigateBack();
  }
});
