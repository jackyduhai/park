/**
 * 拍照识别页
 * 使用相机拍摄车牌照片，进行OCR识别，支持手动录入
 */

const { Toast } = require('../../utils/toast');
const { Dialog } = require('../../utils/dialog');
const { inspectApi } = require('../../utils/api');
const { formatPlateNumber } = require('../../utils/format');
const { OfflineManager } = require('../../utils/offline');
const { compressImage } = require('../../utils/image-compress');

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

    // 相机参数
    cameraPosition: 'back',
    flashMode: 'off',
    cameraReady: false,  // 相机是否初始化完成

    // 照片相关
    photoUrl: '',
    tempImagePath: '',
    photoError: false,  // 照片加载是否失败
    photoLoaded: false,  // 照片是否加载完成
    manualPhotoUrl: '',  // 手动录入模式的照片
    manualPhotoSavedPath: '',  // 手动录入拍照后实际上传用的本地路径（随重拍清空）
    manualPhotoError: false,  // 手动录入照片加载是否失败
    manualPhotoLoaded: false,  // 手动录入照片是否加载完成

    // 识别结果
    recognizedPlate: '',
    isRecognizing: false,
    recognizeError: false,

    // 错配警告
    showMismatchWarning: false,
    mismatchMessage: '',

    // 提交状态
    isSubmitting: false,

    // 离线模式状态
    isOffline: false,
    pendingSyncCount: 0,
    showOfflineTip: false,

    // 手动录入模式标志
    isManualInput: false,
    // 手动录入模式下是否显示相机
    showManualCamera: false,

    // 分段式车牌输入
    showPlateSegmentInput: false,  // 是否显示分段式车牌输入
    plateSegments: {
      province: '',
      city: '',
      number: ''
    },
    showProvincePicker: false,
    showCityPicker: false,
    showNumberKeyboard: false,
    provinces: [
      '京', '津', '冀', '晋', '蒙', '辽', '吉', '黑',
      '沪', '苏', '浙', '皖', '闽', '赣', '鲁', '豫',
      '鄂', '湘', '粤', '桂', '琼', '渝', '川', '贵',
      '云', '藏', '陕', '甘', '青', '宁', '新'
    ],
    cityLetters: [
      'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H',
      'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R',
      'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'
    ],
    numberKeys: [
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

    const { space_id, space_number, area_id, area_name } = options || {};

    this.setData({
      spaceId: space_id || '',
      spaceNumber: space_number && space_number !== 'undefined' ? decodeURIComponent(space_number) : '',
      areaId: area_id || '',
      areaName: area_name && area_name !== 'undefined' ? decodeURIComponent(area_name) : ''
    });

    // 设置导航栏标题
    wx.setNavigationBarTitle({
      title: `巡检 - ${this.data.spaceNumber || '车位'}`
    });

    // 初始化离线管理器
    this.initOfflineMode();
    
    // 检查并申请相机权限
    this.checkCameraAuth();
  },
  
  /**
   * 检查并申请相机权限
   */
  checkCameraAuth() {
    wx.getSetting({
      success: (res) => {
        if (!res.authSetting['scope.camera']) {
          wx.authorize({
            scope: 'scope.camera',
            success: () => {
            },
            fail: () => {
              wx.showModal({
                title: '需要相机权限',
                content: '请允许使用相机进行拍照识别',
                showCancel: false,
                confirmText: '去设置',
                success: () => {
                  wx.openSetting();
                }
              });
            }
          });
        }
      }
    });
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {
    // 检查是否有从手动录入页返回的车牌号
    const pages = getCurrentPages();
    const currentPage = pages[pages.length - 1];

    if (currentPage.data.manualPlateNumber) {
      const plate = currentPage.data.manualPlateNumber;
      const segments = this.parsePlateToSegments(plate);
      this.setData({
        recognizedPlate: plate,
        plateSegments: segments
        // 保持 isManualInput 为 true，这样相机区域不会显示，只显示录入预览区域
      });
      // 清除数据避免重复处理
      currentPage.setData({ manualPlateNumber: '' });
    } else if (this.data.isManualInput && !this.data.recognizedPlate) {
      // 如果从手动录入页返回但没有录入车牌（用户直接返回），重置为相机模式
      this.setData({ isManualInput: false });
    }

    // 更新离线状态
    this.updateOfflineStatus();
  },

  /**
   * 生命周期函数--监听页面卸载
   */
  onUnload() {
    // 页面卸载时移除网络恢复回调
    if (this.networkResumeCallback) {
      OfflineManager.offNetworkResume(this.networkResumeCallback);
    }
    // 清理临时文件，释放内存
    this.cleanupTempFiles();
  },

  /**
   * 初始化离线模式
   */
  initOfflineMode() {
    // 初始化离线管理器
    OfflineManager.init();

    // 注册网络恢复回调
    this.networkResumeCallback = () => {
      this.updateOfflineStatus();
      this.showSyncSuccessTip();
    };
    OfflineManager.onNetworkResume(this.networkResumeCallback);

    // 更新离线状态显示
    this.updateOfflineStatus();
  },

  /**
   * 更新离线状态显示
   */
  updateOfflineStatus() {
    const stats = OfflineManager.getStats();
    this.setData({
      isOffline: !stats.isOnline,
      pendingSyncCount: stats.pendingCount,
      showOfflineTip: !stats.isOnline && stats.pendingCount > 0
    });
  },

  /**
   * 显示同步成功提示
   */
  showSyncSuccessTip() {
    const stats = OfflineManager.getStats();
    if (stats.pendingCount === 0 && this.data.pendingSyncCount > 0) {
      Toast.success('离线数据已同步');
      this.setData({ pendingSyncCount: 0 });
    }
  },

  /**
   * 拍照按钮点击
   */
  onTakePhoto() {
    const cameraContext = wx.createCameraContext();

    cameraContext.takePhoto({
      quality: 'high',
      success: (res) => {
        
        // 直接使用临时路径显示和识别（拍照后立即使用不会过期）
        this.setData({
          photoUrl: res.tempImagePath,
          tempImagePath: res.tempImagePath,
          photoError: false,
          photoLoaded: false,
          recognizeError: false
        });
        
        // 识别车牌
        this.recognizePlate(res.tempImagePath);
      },
      fail: (err) => {
        console.error('[onTakePhoto] 拍照失败:', err);
        Toast.fail('拍照失败，请重试');
      }
    });
  },

  /**
   * 选择相册图片
   */
  onChooseImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album'],
      success: (res) => {
        const tempFilePath = res.tempFiles[0].tempFilePath;
        
        // 直接使用临时路径显示（选择后立即使用不会过期）
        this.setData({
          photoUrl: tempFilePath,
          tempImagePath: tempFilePath,
          photoError: false,
          photoLoaded: false,
          recognizeError: false
        });
        
        // 识别车牌
        this.recognizePlate(tempFilePath);
      },
      fail: (err) => {
      }
    });
  },

  /**
   * 识别车牌
   * @param {string} filePath - 图片路径
   */
  async recognizePlate(filePath) {
    this.setData({ isRecognizing: true });

    const startTime = Date.now();
    let compressedPath = filePath;

    try {
      // 第一步：压缩图片
      Toast.loading('处理中...');
      
      compressedPath = await compressImage(filePath, 1280, 0.8);

      // 第二步：显示上传进度
      Toast.loading('上传中...');

      const res = await inspectApi.recognizePlate(compressedPath);
      
      const duration = Date.now() - startTime;

      Toast.clear();

      // 后端返回的是 plate_number，不是 plateNumber
      const plateNumber = res && (res.plateNumber || res.plate_number);
      if (plateNumber) {
        const formattedPlate = formatPlateNumber(plateNumber);
        const segments = this.parsePlateToSegments(formattedPlate);
        this.setData({
          recognizedPlate: formattedPlate,
          plateSegments: segments,
          isRecognizing: false,
          recognizeError: false
        });
        Toast.success(`识别成功 (${duration}ms)`);
      } else {
        this.setData({
          isRecognizing: false,
          recognizeError: true
        });
        Toast.fail('未能识别车牌，请手动输入');
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      console.error(`[recognizePlate] 识别失败，耗时: ${duration}ms:`, error);
      Toast.clear();

      this.setData({
        isRecognizing: false,
        recognizeError: true
      });

      // 更友好的错误提示
      let errorMsg = '识别失败，请手动输入';
      const message = error.message || '';
      
      if (message.includes('无法获取访问令牌')) {
        errorMsg = 'OCR服务未配置，请手动输入';
      } else if (message.includes('未识别到车牌')) {
        errorMsg = '未识别到车牌，请手动输入';
      } else if (message.includes('识别失败')) {
        errorMsg = message; // 使用后端返回的具体错误
      } else if (message.includes('400')) {
        errorMsg = '图片格式错误或服务暂不可用';
      } else if (message.includes('401')) {
        errorMsg = '登录已过期，请重新登录';
      } else if (message.includes('413')) {
        errorMsg = '图片太大，请重新拍摄';
      } else if (message.includes('500') || message.includes('服务器繁忙')) {
        errorMsg = '服务器繁忙，请稍后重试';
      } else if (message.includes('timeout')) {
        errorMsg = '上传超时，请检查网络';
      } else if (message.includes('网络')) {
        errorMsg = '网络连接失败，请检查网络';
      } else if (message) {
        errorMsg = message; // 其他错误直接显示
      }

      // 离线模式下显示不同提示
      if (!OfflineManager.isOnline) {
        errorMsg = '离线模式，请手动输入车牌';
      }

      Toast.fail(errorMsg);
      
      // 不自动填充，让用户手动输入
    }
  },

  /**
   * 重拍照片
   */
  onRetakePhoto() {
    this.setData({
      photoUrl: '',
      tempImagePath: '',
      photoError: false,
      photoLoaded: false,
      recognizedPlate: '',
      plateSegments: { province: '', city: '', number: '' },
      recognizeError: false,
      showMismatchWarning: false
    });
  },

  /**
   * 跳转到手动录入页
   */
  onManualInput() {
    // 设置手动录入模式标志
    this.setData({ isManualInput: true });

    const url = `/pages/manual-input/manual-input?space_id=${this.data.spaceId}&space_number=${encodeURIComponent(this.data.spaceNumber)}&area_id=${this.data.areaId}&area_name=${encodeURIComponent(this.data.areaName)}&plate_number=${encodeURIComponent(this.data.recognizedPlate)}`;

    wx.navigateTo({ url });
  },

  /**
   * 手动录入模式拍照（不识别，仅存档）
   */
  onTakeManualPhoto() {
    // 使用相机拍照
    const cameraContext = wx.createCameraContext();
    
    cameraContext.takePhoto({
      quality: 'normal',
      success: (res) => {
        
        // 直接使用临时路径显示（拍照后立即使用不会过期）
        this.setData({
          manualPhotoUrl: res.tempImagePath,
          manualPhotoSavedPath: res.tempImagePath,
          manualPhotoError: false,
          manualPhotoLoaded: false,
          showManualCamera: false
        });
        Toast.success('拍照成功');
      },
      fail: (err) => {
        console.error('[onTakeManualPhoto] 拍照失败:', err);
        Toast.fail('拍照失败，请重试');
      }
    });
  },

  /**
   * 预览手动录入的照片
   */
  onPreviewManualPhoto() {
    if (!this.data.manualPhotoUrl) return;
    
    wx.previewImage({
      urls: [this.data.manualPhotoUrl],
      current: this.data.manualPhotoUrl
    });
  },

  /**
   * 重拍手动录入的照片
   */
  onRetakeManualPhoto() {
    this.setData({
      manualPhotoUrl: '',
      manualPhotoSavedPath: '',
      manualPhotoError: false,
      manualPhotoLoaded: false,
      showManualCamera: false
    });
  },

  /**
   * 手动录入照片加载成功
   */
  onManualPhotoLoad(e) {
    this.setData({ manualPhotoError: false, manualPhotoLoaded: true });
  },

  /**
   * 照片加载成功
   */
  onPhotoLoad(e) {
    this.setData({ photoLoaded: true, photoError: false });
  },

  /**
   * 照片加载失败
   */
  onPhotoError(e) {
    console.error('[onPhotoError] 照片加载失败');
    console.error('[onPhotoError] 图片路径:', this.data.photoUrl);
    console.error('[onPhotoError] 错误详情:', e.detail || e);
    this.setData({ photoError: true, photoLoaded: false });
    Toast.fail('图片加载失败，请重新拍摄');
  },

  /**
   * 手动录入照片加载失败
   */
  onManualPhotoError(e) {
    console.error('[onManualPhotoError] 照片加载失败');
    console.error('[onManualPhotoError] 当前图片路径:', this.data.manualPhotoUrl);
    console.error('[onManualPhotoError] 错误详情:', e.detail || e);
    this.setData({ manualPhotoError: true, manualPhotoLoaded: false });
    Toast.fail('图片加载失败，请重新拍摄');
  },

  /**
   * 清理临时文件，释放内存
   */
  cleanupTempFiles() {
    try {
      const tempPath = this.data.manualPhotoUrl;
      if (tempPath && tempPath.includes(wx.env.USER_DATA_PATH)) {
        const fs = wx.getFileSystemManager();
        fs.access({
          path: tempPath,
          success: () => {
            fs.unlink({
              path: tempPath,
              success: () => {
              },
              fail: (err) => {
              }
            });
          },
          fail: () => {
          }
        });
      }
    } catch (e) {
      console.error('[cleanupTempFiles] 清理异常:', e);
    }
  },

  /**
   * 显示手动录入模式的相机
   */
  onShowManualCamera() {
    this.setData({
      showManualCamera: true,
      cameraReady: false
    });
  },

  /**
   * 隐藏手动录入模式的相机
   */
  onHideManualCamera() {
    this.setData({
      showManualCamera: false
    });
  },

  /**
   * 车牌号输入变化
   * @param {Object} e - 事件对象
   */
  onPlateInput(e) {
    this.setData({
      recognizedPlate: e.detail.value
    });
  },

  /**
   * 确认提交巡检记录
   */
  async onSubmit() {
    const submitStartTime = Date.now();

    // 防止重复提交：如果正在提交中，直接返回
    if (this.data.isSubmitting) {
      return;
    }

    // 更健壮的车牌号检测
    const plateNumber = this.data.recognizedPlate ? this.data.recognizedPlate.toString().trim() : '';
    
    if (!plateNumber || plateNumber.length === 0) {
      Toast('请输入车牌号');
      return;
    }

    // 根据模式选择照片路径：显示用的URL和上传用的本地路径
    const displayPhotoUrl = this.data.isManualInput ? this.data.manualPhotoUrl : this.data.photoUrl;
    const uploadPhotoPath = this.data.isManualInput 
      ? (this.data.manualPhotoSavedPath || this.data.manualPhotoUrl)
      : (this.data.tempImagePath || this.data.photoUrl);
    
    // 手动录入模式下，必须拍照才能提交
    if (this.data.isManualInput && !displayPhotoUrl) {
      Toast('请先拍照');
      return;
    }

    this.setData({ isSubmitting: true });

    // 显示加载提示
    Toast.loading('提交中...');

    try {
      // 检查是否需要上传（不是http/https开头的都是本地路径）
      let uploadedPhotoUrl = displayPhotoUrl;
      const isLocalPath = uploadPhotoPath && !uploadPhotoPath.match(/^https?:\/\//);

      if (isLocalPath) {
        Toast.loading('上传照片中...');
        
        try {
          const uploadRes = await inspectApi.uploadInspectionPhoto(uploadPhotoPath);
          uploadedPhotoUrl = uploadRes.url || uploadRes.data?.url;
        } catch (uploadErr) {
          console.error('[onSubmit] 照片上传失败:', uploadErr);
          Toast.clear();
          Toast('照片上传失败，请重试');
          this.setData({ isSubmitting: false });
          return;
        }
      }
      
      
      // 生成请求ID用于幂等性控制（车位+车牌+时间戳秒级）
      const requestId = `${this.data.spaceId}_${plateNumber}_${Math.floor(Date.now() / 1000)}`;
      
      const params = {
        space_id: this.data.spaceId,
        space_number: this.data.spaceNumber,
        area_id: this.data.areaId,
        area_name: this.data.areaName,
        plate_number: plateNumber, // 使用检测后的车牌号
        photo_url: uploadedPhotoUrl, // 使用上传后的URL
        request_id: requestId, // 幂等性请求ID
        timestamp: Date.now()
      };

      
      // 调用API提交巡检
      let res;
      try {
        // 性能专项（2026-09-14）：loading 由本页 Toast 统一管理，避免与请求层默认遮罩叠两层
        res = await inspectApi.create(params, { loading: false });
      } catch (apiError) {
        console.error('[onSubmit] API调用失败:', apiError);
        Toast.clear();
        // 网络失败必须落到离线队列：原实现在此处一律 return，
        // 导致外层 catch 里的 handleOfflineSubmit 永远执行不到，离线打卡实际不可达。
        if (this.isNetworkError(apiError)) {
          this.handleOfflineSubmit({
            spaceId: this.data.spaceId,
            spaceNumber: this.data.spaceNumber,
            areaId: this.data.areaId,
            areaName: this.data.areaName,
            plateNumber: this.data.recognizedPlate,
            photoUrl: this.data.photoUrl,
            timestamp: Date.now()
          });
          return;
        }
        Toast('提交失败：' + (apiError.message || '网络错误'));
        return;
      }
      
      const duration = Date.now() - submitStartTime;

      // 隐藏加载提示
      Toast.clear();

      // 闲置申报两段式确认：车位已申报闲置（pending/approved），登记车辆实际停放
      // 需巡检员知情确认后才落库扣减（用户取消则不提交，可修改车牌重新识别）
      if (res && res.need_confirm) {
        const go = await new Promise((resolve) => {
          wx.showModal({
            title: '闲置申报提醒',
            content: `该车位已申报闲置（至 ${res.idle_until}），但登记车辆实际停放。\n确认停放属实并提交巡检？提交后将正常扣减租赁额度。`,
            confirmText: '确认提交',
            cancelText: '取消',
            success: (m) => resolve(!!m.confirm),
            fail: () => resolve(false)
          });
        });
        if (!go) {
          Toast({ message: '已取消提交', position: 'middle' });
          return;
        }
        try {
          res = await inspectApi.create(Object.assign({}, params, { confirm_idle: 1 }));
        } catch (apiError) {
          console.error('[onSubmit] 确认后重提失败:', apiError);
          Toast('提交失败：' + (apiError.message || '网络错误'));
          return;
        }
      }

      // 检查是否真的成功（必须有返回的id）
      if (!res || !res.id) {
        console.error('[onSubmit] 服务器返回数据无效:', res);
        Toast('提交失败：服务器未返回有效数据');
        return;
      }

      // 闲置申报期间的登记车辆停放（巡检员已确认）：前端提示，车主端巡检记录也会带此标记
      if (res.idle_notice) {
        Toast({ message: res.idle_notice, position: 'middle', duration: 2500 });
      }

      // 检查是否是重复提交
      if (res.is_duplicate) {
        Toast.success('巡检记录已提交');
        // 清理临时文件
        this.cleanupTempFiles();
        setTimeout(() => {
          this.goBackToSpaces();
        }, 1500);
        return;
      }

      // 异步保存巡检记录到本地存储，不阻塞主流程
      setTimeout(() => {
        this.saveInspectionRecord(params, res);
      }, 0);

      // 清理临时文件，释放内存
      this.cleanupTempFiles();

      // 检查是否错配 - 兼容多种字段命名（后端返回 is_mismatch）
      const isMismatch = res.is_mismatch || res.isMismatch || res.mismatch;
      const message = res.message || res.mismatch_reason || '该车停错车位，已通知管理员';
      
      if (isMismatch) {

        // 使用原生弹窗，避免第三方组件问题
        wx.showModal({
          title: '错配警告',
          content: message,
          showCancel: false,
          confirmText: '知道了',
          success: (modalRes) => {
            this.goBackToSpaces();
          },
          fail: (err) => {
            console.error('[onSubmit] 弹窗显示失败 fail:', err);
            this.goBackToSpaces();
          }
        });
      } else {
        Toast.success('巡检成功');

        // 延迟返回
        setTimeout(() => {
          this.goBackToSpaces();
        }, 1500);
      }
    } catch (error) {
      const duration = Date.now() - submitStartTime;
      console.error(`[onSubmit] 提交失败，耗时: ${duration}ms:`, error);
      console.error('[onSubmit] 错误详情:', error.message, error.stack);

      // 隐藏加载提示
      Toast.clear();

      // 如果是网络错误，切换到离线模式处理
      if (this.isNetworkError(error)) {
        const params = {
          spaceId: this.data.spaceId,
          spaceNumber: this.data.spaceNumber,
          areaId: this.data.areaId,
          areaName: this.data.areaName,
          plateNumber: this.data.recognizedPlate,
          photoUrl: this.data.photoUrl,
          timestamp: Date.now()
        };
        this.handleOfflineSubmit(params);
      } else {
        Toast(error.message || '提交失败');
      }
    } finally {
      this.setData({ isSubmitting: false });
    }
  },

  /**
   * 判断是否网络错误
   * @param {Error} error - 错误对象
   * @returns {boolean} 是否网络错误
   */
  isNetworkError(error) {
    if (!error) return false;
    const networkErrorKeywords = ['network', 'timeout', 'fail', 'offline', '断开', '超时'];
    const errorMessage = (error.message || error.errMsg || '').toLowerCase();
    return networkErrorKeywords.some(keyword => errorMessage.includes(keyword.toLowerCase()));
  },

  /**
   * 处理离线模式提交
   * @param {Object} params - 巡检参数
   */
  handleOfflineSubmit(params) {
    // 缓存巡检记录
    const cacheId = OfflineManager.cacheInspection(params);

    if (cacheId) {
      // 更新离线状态
      this.updateOfflineStatus();

      // 显示离线提交成功提示 - 使用原生弹窗
      wx.showModal({
        title: '离线保存成功',
        content: '当前处于离线状态，巡检记录已保存到本地。网络恢复后将自动同步。',
        showCancel: false,
        confirmText: '知道了',
        success: () => {
          // 返回车位列表
          this.goBackToSpaces();
        }
      });
    } else {
      Toast('保存失败，请重试');
    }

    this.setData({ isSubmitting: false });
  },

  /**
   * 手动触发同步
   */
  async onManualSync() {
    if (this.data.isSubmitting) return;

    const stats = OfflineManager.getStats();
    if (stats.pendingCount === 0) {
      Toast('没有待同步的数据');
      return;
    }

    if (!OfflineManager.isOnline) {
      Toast('当前离线，请检查网络');
      return;
    }

    this.setData({ isSubmitting: true });
    Toast.loading('同步中...');

    try {
      const result = await OfflineManager.autoSyncPendingData();
      Toast.clear();

      if (result.success) {
        this.updateOfflineStatus();
        if (result.synced > 0) {
          Toast.success(`成功同步 ${result.synced} 条记录`);
        }
      } else {
        Toast.fail(result.message || '同步失败');
      }
    } catch (error) {
      Toast.clear();
      Toast.fail('同步失败');
    } finally {
      this.setData({ isSubmitting: false });
    }
  },

  /**
   * 返回车位列表页
   */
  goBackToSpaces() {
    
    // 获取页面栈
    const pages = getCurrentPages();

    // 检查是否有车位列表页
    const spacePageIndex = pages.findIndex(page => page.route === 'pages/spaces/spaces');

    if (spacePageIndex !== -1) {
      const delta = pages.length - spacePageIndex - 1;
      
      // 返回到车位列表页
      wx.navigateBack({
        delta: delta,
        success: () => {
          // 通知车位列表页刷新（异步执行，不阻塞）
          setTimeout(() => {
            const spacePage = pages[spacePageIndex];
            if (spacePage && spacePage.setData) {
              spacePage.setData({ needRefresh: true });
            }
          }, 100);
        },
        fail: (err) => {
          console.error('[goBackToSpaces] 返回失败:', err);
          // 返回失败时重定向
          wx.redirectTo({
            url: `/pages/spaces/spaces?area=${encodeURIComponent(this.data.areaName)}&areaId=${this.data.areaId}`
          });
        }
      });
    } else {
      // 重新跳转到车位列表页
      wx.redirectTo({
        url: `/pages/spaces/spaces?area=${encodeURIComponent(this.data.areaName)}&areaId=${this.data.areaId}`
      });
    }
  },

  /**
   * 取消巡检
   */
  onCancel() {
    wx.showModal({
      title: '确认取消',
      content: '确定要取消本次巡检吗？',
      confirmText: '确定',
      cancelText: '继续巡检',
      success: (res) => {
        if (res.confirm) {
          // 重置手动录入标志
          this.setData({ isManualInput: false });
          wx.navigateBack();
        }
        // 用户选择继续巡检，不做任何操作
      }
    });
  },

  /**
   * 相机错误处理
   */
  onCameraError(e) {
    console.error('相机错误:', e);
    Toast.fail('相机启动失败，请检查权限');
  },

  /**
   * 相机初始化完成
   */
  onCameraInitDone() {
    this.setData({ cameraReady: true });
  },

  /**
   * 保存巡检记录到本地存储
   * @param {Object} params - 提交的参数
   * @param {Object} res - 服务器返回结果
   */
  saveInspectionRecord(params, res) {
    try {
      // 获取现有的巡检记录
      const key = 'inspection_records';
      let records = wx.getStorageSync(key) || [];
      
      // 创建新记录
      const newRecord = {
        id: res.id,
        space_id: params.space_id,
        space_number: params.space_number,
        area_id: params.area_id,
        area_name: params.area_name,
        plate_number: params.plate_number,
        photo_url: params.photo_url,
        timestamp: params.timestamp,
        created_at: res.created_at || new Date().toISOString(),
        is_mismatch: res.is_mismatch || res.isMismatch || res.mismatch || false,  // 兼容多种字段命名
        syncStatus: 'synced' // 已同步
      };
      
      // 添加到记录列表开头
      records.unshift(newRecord);
      
      // 最多保存100条记录
      if (records.length > 100) {
        records = records.slice(0, 100);
      }
      
      // 保存到本地存储
      wx.setStorageSync(key, records);
      
      // 同时保存到全局数据，供记录页面使用
      const app = getApp();
      if (app && app.globalData) {
        app.globalData.inspectionRecords = records;
      }
    } catch (error) {
      console.error('[saveInspectionRecord] 保存记录失败:', error);
    }
  },

  // ==================== 分段式车牌输入方法 ====================

  /**
   * 显示分段式车牌输入
   */
  onShowSegmentInput() {
    // 解析当前车牌号
    const plate = this.data.recognizedPlate || '';
    const segments = this.parsePlateToSegments(plate);
    
    // 根据当前状态决定打开哪个选择器
    let showProvincePicker = false;
    let showCityPicker = false;
    let showNumberKeyboard = false;
    
    if (!segments.province) {
      // 未选省份，打开省份选择器
      showProvincePicker = true;
    } else if (!segments.city) {
      // 已选省份但未选城市，打开城市选择器
      showCityPicker = true;
    } else {
      // 都已选，打开号码键盘
      showNumberKeyboard = true;
    }
    
    this.setData({
      showPlateSegmentInput: true,
      plateSegments: segments,
      showProvincePicker,
      showCityPicker,
      showNumberKeyboard
    });
  },

  /**
   * 隐藏分段式车牌输入
   */
  onHideSegmentInput() {
    this.setData({
      showPlateSegmentInput: false,
      showProvincePicker: false,
      showCityPicker: false,
      showNumberKeyboard: false
    });
  },

  /**
   * 解析车牌号为分段
   */
  parsePlateToSegments(plate) {
    if (!plate) return { province: '', city: '', number: '' };
    
    // 移除空格和点号
    plate = plate.replace(/[\s·]/g, '');
    
    if (plate.length >= 2) {
      return {
        province: plate.charAt(0),
        city: plate.charAt(1),
        number: plate.substring(2)
      };
    }
    return { province: '', city: '', number: '' };
  },

  /**
   * 组合分段车牌
   */
  combineSegments() {
    const { province, city, number } = this.data.plateSegments;
    return `${province}${city}${number}`;
  },

  /**
   * 显示省份选择器
   */
  onShowProvincePicker() {
    this.setData({
      showProvincePicker: true,
      showCityPicker: false,
      showNumberKeyboard: false
    });
  },

  /**
   * 关闭省份选择器
   */
  onCloseProvincePicker() {
    this.setData({ showProvincePicker: false });
  },

  /**
   * 选择省份
   */
  onSelectProvince(e) {
    const province = e.currentTarget.dataset.province;
    const segments = Object.assign({}, this.data.plateSegments, { province });
    
    this.setData({
      plateSegments: segments,
      showProvincePicker: false
    });
    
    // 如果已选城市，直接打开号码键盘
    if (segments.city) {
      this.onShowNumberKeyboard();
    } else {
      this.onShowCityPicker();
    }
    
    this.updateRecognizedPlate(segments);
  },

  /**
   * 显示城市选择器
   */
  onShowCityPicker() {
    this.setData({
      showCityPicker: true,
      showProvincePicker: false,
      showNumberKeyboard: false
    });
  },

  /**
   * 关闭城市选择器
   */
  onCloseCityPicker() {
    this.setData({ showCityPicker: false });
  },

  /**
   * 选择城市字母
   */
  onSelectCity(e) {
    const city = e.currentTarget.dataset.city;
    const segments = Object.assign({}, this.data.plateSegments, { city });
    
    this.setData({
      plateSegments: segments,
      showCityPicker: false
    });
    
    // 自动打开号码键盘
    this.onShowNumberKeyboard();
    this.updateRecognizedPlate(segments);
  },

  /**
   * 显示号码键盘
   */
  onShowNumberKeyboard() {
    this.setData({
      showNumberKeyboard: true,
      showProvincePicker: false,
      showCityPicker: false
    });
  },

  /**
   * 关闭号码键盘
   */
  onCloseNumberKeyboard() {
    this.setData({ showNumberKeyboard: false });
  },

  /**
   * 输入号码
   */
  onInputNumber(e) {
    const key = e.currentTarget.dataset.key;
    let { number } = this.data.plateSegments;
    
    if (key === '删除') {
      number = number.slice(0, -1);
    } else if (key === '完成') {
      this.onCloseNumberKeyboard();
      return;
    } else if (number.length < 8) {
      number += key;
    }
    
    const segments = Object.assign({}, this.data.plateSegments, { number });
    this.setData({ plateSegments: segments });
    this.updateRecognizedPlate(segments);
  },

  /**
   * 更新识别的车牌号
   */
  updateRecognizedPlate(segments) {
    const plate = `${segments.province}${segments.city}${segments.number}`;
    this.setData({ recognizedPlate: plate });
  },

  /**
   * 确认分段输入
   */
  onConfirmSegmentInput() {
    const plate = this.combineSegments();
    
    if (plate.length < 7) {
      Toast.fail('请输入完整的车牌号');
      return;
    }
    
    this.setData({
      recognizedPlate: plate,
      showPlateSegmentInput: false
    });
  },

  /**
   * 返回上一页
   */
  onBack() {
    wx.navigateBack({
      delta: 1
    });
  }
});
