/**
 * 异常上报页面
 * 支持选择异常类型、选择车位、上传照片、填写描述
 * 设计考虑老年人使用：大字体、清晰的操作引导
 */

const { Toast } = require('../../utils/toast');
const { reportApi, spaceApi, pickList } = require('../../utils/api');

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 当前区域ID
    areaId: '',
    // 选中的车位ID
    spaceId: '',
    // 选中的车位号
    spaceNumber: '',
    // 搜索关键词
    searchKeyword: '',
    // 车位列表
    spaceList: [],
    // 筛选后的车位列表
    filteredSpaceList: [],
    // 选中的异常类型
    selectedType: '',
    // 异常类型选项
    abnormalTypes: [
      { value: 'occupied', label: '车位被占用', desc: '非停车状态' },
      { value: 'damaged', label: '车位设施损坏', desc: '地锁、标线等' },
      { value: 'other', label: '其他异常情况', desc: '其他问题' }
    ],
    // 照片列表
    fileList: [],
    // 异常描述
    description: '',
    // 是否提交中
    isSubmitting: false,
    // 是否显示车位选择器
    showSpacePicker: false
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    // 获取传入的参数
    const { areaId, spaceId, spaceNumber } = options;
    
    this.setData({
      areaId: areaId || ''
    });

    // 如果传入了车位信息，直接选中
    if (spaceId && spaceNumber) {
      this.setData({
        spaceId: spaceId,
        spaceNumber: decodeURIComponent(spaceNumber)
      });
    }

    // 加载车位列表
    this.loadSpaceList();
  },

  /**
   * 加载车位列表
   */
  async loadSpaceList() {
    Toast.loading('加载车位...');
    
    try {
      const params = {};
      if (this.data.areaId) {
        params.areaId = this.data.areaId;
      }

      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
      const result = await spaceApi.getList(params, { loading: false });
      const spaceList = pickList(result);

      this.setData({
        spaceList: spaceList,
        filteredSpaceList: spaceList
      });
    } catch (error) {
      console.error('加载车位列表失败:', error);
      Toast(error.message || '加载车位列表失败');

      // 生产环境不回退到模拟数据，避免对不存在的车位提交上报
      this.setData({
        spaceList: [],
        filteredSpaceList: []
      });
    } finally {
      Toast.clear();
    }
  },

  /**
   * 返回上一页
   */
  onBack() {
    wx.navigateBack();
  },

  /**
   * 选择异常类型
   */
  onTypeChange(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({
      selectedType: type
    });
  },

  /**
   * 搜索车位
   */
  onSearchChange(e) {
    const keyword = e.detail;
    this.setData({ searchKeyword: keyword });
    
    // 筛选车位列表
    this.filterSpaceList(keyword);
  },

  /**
   * 筛选车位列表
   */
  filterSpaceList(keyword) {
    if (!keyword) {
      this.setData({
        filteredSpaceList: this.data.spaceList
      });
      return;
    }

    const kw = keyword.toLowerCase();
    // 巡检员端车位字段：后端返回 space_no（=space_id），兼容 number 别名
    const filtered = this.data.spaceList.filter(space => {
      const no = space.space_no || space.number || space.id || '';
      return no.toLowerCase().includes(kw);
    });

    this.setData({
      filteredSpaceList: filtered
    });
  },

  /**
   * 选择车位
   */
  onSelectSpace(e) {
    const { id, number, spaceNo } = e.currentTarget.dataset;
    this.setData({
      spaceId: id,
      spaceNumber: number || spaceNo || id
    });
  },

  /**
   * 显示车位选择器
   */
  onShowSpacePicker() {
    this.setData({
      showSpacePicker: true,
      filteredSpaceList: this.data.spaceList
    });
  },

  /**
   * 关闭车位选择器
   */
  onCloseSpacePicker() {
    this.setData({
      showSpacePicker: false
    });
  },

  /**
   * 照片上传后处理
   */
  async afterRead(event) {
    const { file } = event.detail;

    // 上传走 wx.uploadFile，请求层不管加载态，所以这里必须自己给个进度反馈。
    // 注意顺序：必须先 Toast.clear() 收掉遮罩，再弹成功/失败提示 ——
    // loading 与 toast 共用微信的一个提示实例，反序会把结果提示直接覆盖掉。
    // （2026-09-17 修复：原实现只有 Toast.loading、没有任何 Toast.clear，
    //   计数永久泄漏 +1，会导致后续所有请求的加载遮罩都不再显示。）
    Toast.loading('上传中...');

    try {
      // 上传图片到服务器
      const res = await reportApi.uploadImage(file.url);
      Toast.clear();

      const newFileList = (this.data.fileList || []).concat({
        url: res.url,
        name: file.name || 'image',
        isImage: true
      });
      
      this.setData({ fileList: newFileList });
      Toast.success('上传成功');
    } catch (error) {
      Toast.clear();
      console.error('上传失败:', error);
      Toast.fail('上传失败');
    }
  },

  /**
   * 删除照片
   */
  onDelete(event) {
    const { index } = event.detail;
    const fileList = this.data.fileList.filter((_, i) => i !== index);
    this.setData({ fileList });
  },

  /**
   * 描述变化
   */
  onDescChange(e) {
    this.setData({ description: e.detail });
  },

  /**
   * 表单验证
   */
  validateForm() {
    // 验证异常类型
    if (!this.data.selectedType) {
      Toast('请选择异常类型');
      return false;
    }

    // 验证车位
    if (!this.data.spaceId) {
      Toast('请选择车位');
      return false;
    }

    return true;
  },

  /**
   * 提交上报
   */
  async submitReport() {
    // 防重入：连点不会重复发请求
    if (this.data.isSubmitting) return;

    // 表单验证
    if (!this.validateForm()) {
      return;
    }

    this.setData({ isSubmitting: true });
    
    // 显示加载提示
    Toast.loading({ message: '提交中...', forbidClick: true });

    try {
      // 构建提交数据
      const params = {
        type: this.data.selectedType,
        space_id: this.data.spaceId,
        photos: this.data.fileList.map(f => f.url),
        description: this.data.description.trim()
      };

      // 调用API提交
      // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
      await reportApi.create(params, { loading: false });

      Toast.clear();
      Toast.success('提交成功');

      // 延迟返回上一页
      setTimeout(() => {
        wx.navigateBack();
      }, 1500);

    } catch (error) {
      Toast.clear();
      console.error('上报失败:', error);
      Toast.fail(error.message || '提交失败，请重试');
    } finally {
      this.setData({ isSubmitting: false });
    }
  }
});
