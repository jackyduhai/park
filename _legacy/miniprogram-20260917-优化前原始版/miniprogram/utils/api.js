/**
 * API接口封装
 * 统一处理请求、响应、错误处理
 */

const { getStorage, removeStorage } = require('./storage');

// API基础配置 - 根据环境自动切换
// P3-11: getAccountInfoSync 在 release 启动可能抛错，加 try/catch 兜底
function detectEnv() {
  try {
    if (wx.getAccountInfoSync && typeof wx.getAccountInfoSync === 'function') {
      return wx.getAccountInfoSync().miniProgram.envVersion || 'release';
    }
  } catch (e) {
    // 兜底默认 release
  }
  return 'release';
}
const ENV = detectEnv();

// 真机调试配置：使用电脑局域网 IP
const DEV_BASE_URL = 'https://www.gongfupanda.cn';  // 本地开发（使用远程服务器）

const BASE_URL = ENV === 'develop'
  ? DEV_BASE_URL  // 开发环境 - 本地调试
  : ENV === 'trial'
  ? 'https://www.gongfupanda.cn'  // 体验版环境 - 测试服务器
  : 'https://www.gongfupanda.cn';  // 生产环境 - 正式服务器
const TIMEOUT = 15000; // 15秒超时，避免用户长时间等待

// 请求拦截器
const requestInterceptor = (options) => {
  const token = getStorage('token');

  // P3-2: 不再在 console 打印 token 任何部分（含前 50 字符）
  if (options.__debug) {
  }

  // 添加请求头
  options.header = {
    'Content-Type': 'application/json',
    ...options.header
  };

  // 添加token
  if (token) {
    options.header.Authorization = `Bearer ${token}`;
  }

  return options;
};

// 401 统一处置：清本地登录态并送回登录页。
// 背景（2026-09-12 实锤）：重置密码成功后后端已删 token，用户停留在旧界面，
// 后续请求全部 401 但拦截器只报错不跳转，用户卡在「半登录」状态找不到重新登录入口。
// 此前「不清除存储」的保守策略修正为：清 + 跳。silent 模式（登录页自动检查）豁免。
let redirectingToLogin = false;
const handleUnauthorized = () => {
  removeStorage('token');
  removeStorage('userInfo');
  removeStorage('loginInfo');
  removeStorage('userType');
  if (redirectingToLogin) return; // 一次刷新并发多个 401 只跳一次
  redirectingToLogin = true;
  // reLaunch 清空页面栈：杜绝返回键回到已登录态的旧页面
  wx.reLaunch({ url: '/pages/login/login' });
  setTimeout(() => { redirectingToLogin = false; }, 1500);
};

// 响应拦截器
// options.silent: 静默模式，不触发页面跳转（用于登录页自动检查）
const responseInterceptor = (response, requestUrl, options = {}) => {
  return new Promise((resolve, reject) => {
    const { statusCode, data } = response;
    const isSilent = options.silent === true;
    
    // 处理HTTP状态码
    if (statusCode >= 200 && statusCode < 300) {
      // 处理业务状态码
      if (data.code === 200 || data.code === 0) {
        // 注意：data.data 可能为 null/0/'' 等合法值，不能用 || 回退到整个信封
        resolve(data.data !== undefined ? data.data : data);
      } else if (data.code === 401) {
        // 如果是登录接口，直接返回错误（账号密码错误）
        if (requestUrl && (requestUrl.includes('/login') || requestUrl.includes('/auth/'))) {
          reject(new Error(data.message || '用户名或密码错误'));
        } else if (isSilent) {
          // 静默模式（登录页自动检查）：只报错，不跳转不清存储
          reject(new Error(data.message || '登录已过期'));
        } else {
          // token 已失效：清登录态并送回登录页，不让用户停在半登录状态
          console.warn('[API拦截器] 业务401，清登录态并跳登录页:', requestUrl);
          handleUnauthorized();
          reject(new Error(data.message || '登录已过期，请重新登录'));
        }
      } else {
        reject(new Error(data.message || '请求失败'));
      }
    } else if (statusCode === 401) {
      // 如果是登录接口，直接返回错误
      if (requestUrl && (requestUrl.includes('/login') || requestUrl.includes('/auth/'))) {
        reject(new Error(data.message || '用户名或密码错误'));
      } else if (isSilent) {
        // 静默模式：只报错，不跳转不清存储
        reject(new Error(data.message || '登录已过期'));
      } else {
        // token 已失效：清登录态并送回登录页（重置密码/异地登录/过期统一走这里）
        console.warn('[API拦截器] HTTP 401，清登录态并跳登录页:', requestUrl);
        handleUnauthorized();
        reject(new Error(data.message || '登录已过期，请重新登录'));
      }
    } else if (statusCode === 429) {
      // 限流（登录防爆破 5次/分钟、导出 1次/分钟等）：给出友好提示
      console.warn('[API拦截器] HTTP 429 触发限流:', requestUrl);
      reject(new Error((data && data.message) || '操作过于频繁，请稍后再试'));
    } else {
      // 其他 4xx/5xx：后端信封里通常带 message（如「原密码错误」），
      // 必须透传给用户，不能只报「HTTP错误: 400」让人无从下手（2026-09-12 实锤）
      const serverMsg = data && data.message;
      reject(new Error(typeof serverMsg === 'string' && serverMsg ? serverMsg : `操作失败（${statusCode}）`));
    }
  });
};

// 加载态计数（性能专项 2026-09-14）：
// 原先每个并发请求各自 showLoading/hideLoading，先返回的那个会提前把遮罩隐藏
// （甚至隐藏别的请求仍在等待的遮罩），页面表现为「闪一下」「反复闪」。
// 改为计数：只在第一个请求时显示，最后一个请求结束才隐藏；标题沿用第一个请求的。
let _loadingCount = 0;
let _loadingTitle = '加载中...';
const showLoadingOnce = (title) => {
  _loadingCount += 1;
  if (_loadingCount === 1) {
    _loadingTitle = title || '加载中...';
    wx.showLoading({ title: _loadingTitle, mask: true });
  }
};
const hideLoadingOnce = () => {
  _loadingCount = Math.max(0, _loadingCount - 1);
  if (_loadingCount === 0) {
    wx.hideLoading();
  }
};

// 统一请求方法
const request = (options) => {
  return new Promise((resolve, reject) => {
    // 应用请求拦截器
    options = requestInterceptor(options);
    
    // 显示加载（并发计数，只显示一次）
    if (options.loading !== false) {
      showLoadingOnce(options.loadingText);
    }
    
    const requestUrl = options.url.startsWith('http') ? options.url : `${BASE_URL}${options.url}`;
    if (options.__debug) {
    }
    
    wx.request({
      url: requestUrl,
      method: options.method || 'GET',
      data: options.data,
      header: options.header,
      timeout: options.timeout || TIMEOUT,
      success: (res) => {
        responseInterceptor(res, options.url, options)
          .then(resolve)
          .catch(reject);
      },
      fail: (err) => {
        console.error('[API请求] 失败:', err);
        // 返回详细错误信息，包含错误类型
        const errorMsg = err.errMsg || err.message || '网络请求失败';
        reject(new Error(errorMsg));
      },
      complete: () => {
        if (options.loading !== false) {
          hideLoadingOnce();
        }
      }
    });
  });
};

// HTTP方法封装
const get = (url, params = {}, options = {}) => {
  return request({
    url,
    method: 'GET',
    data: params,
    ...options
  });
};

const post = (url, data = {}, options = {}) => {
  return request({
    url,
    method: 'POST',
    data,
    ...options
  });
};

const put = (url, data = {}, options = {}) => {
  return request({
    url,
    method: 'PUT',
    data,
    ...options
  });
};

const del = (url, options = {}) => {
  return request({
    url,
    method: 'DELETE',
    ...options
  });
};

const patch = (url, data = {}, options = {}) => {
  return request({
    url,
    method: 'PATCH',
    data,
    ...options
  });
};

// 文件上传
const upload = (url, filePath, name = 'file', formData = {}, options = {}) => {
  return new Promise((resolve, reject) => {
    const token = getStorage('token');
    const startTime = Date.now();
    
    
    const uploadTask = wx.uploadFile({
      url: url.startsWith('http') ? url : `${BASE_URL}${url}`,
      filePath,
      name,
      formData,
      header: {
        Authorization: token ? `Bearer ${token}` : ''
      },
      timeout: options.timeout || 30000, // 默认30秒超时
      success: (res) => {
        const duration = Date.now() - startTime;
        if (options.__debug) {
        }
        
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const data = JSON.parse(res.data);
            if (data.code === 200 || data.code === 0) {
              resolve(data.data || data);
            } else {
              // 返回具体错误信息
              const errorMsg = data.message || '上传失败';
              console.error('[文件上传] 业务错误:', errorMsg);
              const error = new Error(errorMsg);
              error.response = data;
              error.statusCode = res.statusCode;
              reject(error);
            }
          } catch (e) {
            // 如果不是JSON格式，可能是HTML错误页面或其他非预期响应
            console.error('[文件上传] 响应解析失败:', res.data);
            reject(new Error('服务器返回数据格式错误'));
          }
        } else {
          reject(new Error(`上传失败: ${res.statusCode}`));
        }
      },
      fail: (err) => {
        const duration = Date.now() - startTime;
        console.error(`[文件上传] 上传失败，耗时: ${duration}ms:`, err);
        
        let errorMsg = '上传失败，请检查网络';
        if (err.errMsg && err.errMsg.includes('timeout')) {
          errorMsg = '上传超时，请检查网络或重试';
        } else if (err.errMsg && err.errMsg.includes('fail')) {
          errorMsg = '网络连接失败，请检查网络';
        }
        
        reject(new Error(errorMsg));
      },
      complete: () => {
      }
    });
    
    // 监听上传进度
    if (options.onProgress && uploadTask.onProgressUpdate) {
      uploadTask.onProgressUpdate((res) => {
        options.onProgress(res.progress, res.totalBytesSent, res.totalBytesExpectedToSend);
      });
    }
    
    // 返回上传任务以便可以取消
    return uploadTask;
  });
};

// ==================== API接口定义 ====================

// 登录相关
const loginApi = {
  // 账号密码登录 - 巡检员登录
  login: (data) => post('/api/auth/inspector/login', data),
  // 车主登录（手机号+密码）
  customerLogin: (data) => post('/api/auth/customer/login', data),
  // 微信登录 - 车主登录
  wxLogin: (code) => post('/api/auth/customer/wechat', { code }),
  // 微信手机号授权登录
  wechatLogin: (data) => post('/api/customer/wechat-login', data),
  // 获取用户信息（支持 silent 静默模式）
  getUserInfo: (options = {}) => get('/api/user', {}, options),
  // 退出登录
  logout: () => post('/api/logout')
};

// 区域管理
// 已移除 getDetail / getStats 两个死方法（2026-09-10）。
// 原因：后端小程序端路由组只有 GET /api/areas 与 GET /api/areas/{area}/spaces，
//      不存在 /api/areas/{id} 与 /api/areas/{id}/stats，调用必然 404。
//      且全仓库检索确认无任何页面引用。
// 如后续确实需要区域详情或区域统计：先在后端补路由，再在此处重新接线，
// 不要直接恢复旧方法名（会再次形成「前端有、后端无」的死契约）。
const areaApi = {
  // 获取区域列表
  getList: () => get('/api/areas'),
  // 获取区域下的车位
  getSpaces: (areaId) => get(`/api/areas/${areaId}/spaces`)
};

// 车位管理
// 已移除 getDetail / updateStatus 两个死方法（2026-09-10）。
// 原因：后端车位相关路由里没有 GET /api/spaces/{id} 与 PUT /api/spaces/{id}/status，
//      调用必然 404；全仓库检索确认无任何页面引用。
// 等价能力的正确入口：
//   车位详情   → ownerApi.getSpaceDetail（GET /api/user/spaces/{id}/lease），车主端；
//                管理员端用 GET /api/admin/spaces/{id}
//   车位状态变更 → 管理员端 PUT /api/admin/spaces/{id}
const spaceApi = {
  // 获取车位列表
  // 注意：后端使用区域名称(area)作为路径参数，而不是areaId
  getList: (params, options = {}) => {
    const { areaId, areaName, ...queryParams } = params || {};
    // 优先使用 areaName（区域名称如 "A"），如果没有则使用 areaId
    const areaParam = areaName || areaId || 'unknown';
    return get(`/api/areas/${areaParam}/spaces`, queryParams, options);
  },
  // 搜索车位
  search: (keyword) => get('/api/spaces/search', { keyword })
};

// 巡检记录
const inspectApi = {
  // 创建巡检记录
  create: (data, options = {}) => post('/api/inspections', data, options),
  // 获取巡检记录列表
  getList: (params, options = {}) => get('/api/inspections', params, options),
  // 获取巡检记录详情
  getDetail: (id) => get(`/api/inspections/${id}`),
  // 获取巡检统计
  // 传 { start_date, end_date } 表示按区间筛选；不传（或空对象）表示全部
  getStats: (params = {}, options = {}) => get('/api/inspections/statistics', params, options),
  // 上传巡检照片
  uploadInspectionPhoto: (filePath) => upload('/api/inspections/upload-photo', filePath, 'photo'),
  // 上传照片进行OCR识别
  uploadPhoto: (filePath) => upload('/api/ocr/recognize', filePath, 'image'),
  // 车牌识别（uploadPhoto的别名）
  recognizePlate: (filePath) => upload('/api/ocr/recognize', filePath, 'image')
};

// 异常上报
const reportApi = {
  // 创建异常上报
  create: (data, options = {}) => post('/api/reports', data, options),
  // 上传上报照片（复用巡检照片上传接口，字段名 photo，返回 { url, path }）
  uploadImage: (filePath) => upload('/api/inspections/upload-photo', filePath, 'photo'),
  // 获取异常列表
  getList: (params) => get('/api/reports', params),
  // 获取异常详情
  getDetail: (id) => get(`/api/reports/${id}`),
  // 更新异常状态（后端为 PATCH /api/reports/{id}/status）
  updateStatus: (id, status, extra = {}) => patch(`/api/reports/${id}/status`, { status, ...extra })
};

// 车主相关
const ownerApi = {
  // 获取车主信息
  getInfo: () => get('/api/user'),
  // 获取租赁信息
  // 页面自行管理 loading 时传 { loading: false }，避免与请求层默认全屏遮罩叠成两层
  getLeaseInfo: (options = {}) => get('/api/leases/my', {}, options),
  // 获取停车记录
  getParkingRecords: (params) => get('/api/leases/my', params),
  // 通过space_id获取车位租赁详情
  getSpaceDetail: (spaceId, options = {}) => get(`/api/user/spaces/${spaceId}/lease`, {}, options),
  // 获取巡检记录（按天分组，车主端核心展示）
  getInspectRecords: (params, options = {}) => get('/api/user/inspections', params, options),
  getGroupedInspections: (params, options = {}) => get('/api/user/inspections/grouped', params, options),
  // 批量取多车位分组记录（性能专项 2026-09-14）：一次请求替代 N 次，减少 N 次请求 × N 次查询。
  // 失败时由调用方回退到逐车位 getGroupedInspections（兼容「新前端 + 旧后端」发布窗口）。
  getGroupedInspectionsBatch: (spaceIds, days = 7, options = {}) => get(
    '/api/user/inspections/grouped',
    { space_ids: (spaceIds || []).join(','), days },
    options
  ),
  // 闲置申报
  createLeaveRequest: (data) => post('/api/leave-requests', data),
  getLeaveRequests: () => get('/api/leave-requests'),
  // 申报通知摘要：返回该租户申报的最大变更时间戳，用于「我的租赁」页红点
  // silent + loading:false —— 红点检查属后台静默请求，既不弹加载框也不在 401 时跳登录页
  getLeaveNotice: () => get('/api/leave-requests/notice', {}, { silent: true, loading: false }),
  cancelLeaveRequest: (id) => post(`/api/leave-requests/${id}/cancel`),
  // 重置密码（支持车主和巡检员）
  resetPassword: (data) => post('/api/user/reset-password', data)
};

// 统计报表
const statsApi = {
  // 获取今日统计
  getTodayStats: () => get('/api/inspections/statistics')
};

// 设置相关（公开接口）
const settingApi = {
  // 获取关于我们内容（无需登录）
  getAbout: () => get('/api/settings/about', {}, { loading: false })
};

// 消息通知
// 后端消息接口仅对车主开放（messages 表按 customer_id 归属）。
// 巡检员没有消息数据，本地返回空态，避免打到 customer 中间件报 403。
const emptyMessagePage = () => Promise.resolve({
  list: [],
  unread_count: 0,
  pagination: { total: 0, page: 1, pageSize: 20, totalPages: 0 }
});

const messageApi = {
  // 获取消息列表
  getList: (params = {}, options = {}) => {
    const userType = getStorage('userType', '');
    if (userType === 'inspector') return emptyMessagePage();
    return get('/api/messages', params, options);
  },
  // 获取未读消息数量
  getUnreadCount: (options = {}) => {
    const userType = getStorage('userType', '');
    if (userType === 'inspector') return Promise.resolve({ count: 0 });
    return get('/api/messages/unread-count', {}, options);
  },
  // 标记消息为已读
  markAsRead: (id) => {
    const userType = getStorage('userType', '');
    if (userType === 'inspector') return Promise.resolve(null);
    return put(`/api/messages/${id}/read`);
  },
  // 标记全部已读
  markAllAsRead: () => {
    const userType = getStorage('userType', '');
    if (userType === 'inspector') return Promise.resolve(null);
    return put('/api/messages/read-all');
  },
  // 删除单条消息
  delete: (id) => {
    const userType = getStorage('userType', '');
    if (userType === 'inspector') return Promise.resolve(null);
    return del(`/api/messages/${id}`);
  },
  // 清空全部消息
  clearAll: () => {
    const userType = getStorage('userType', '');
    if (userType === 'inspector') return Promise.resolve(null);
    return del('/api/messages');
  },
  // 更新消息设置（保存到本地存储）
  updateSettings: (settings) => {
    // 消息设置仅保存在本地，不需要后端同步
    return Promise.resolve({ success: true });
  }
};

/**
 * 分页响应取「列表」——统一入口，页面不要再自己判断层级
 *
 * 背景：后端历史上存在两套分页结构
 *   管理员端：{ list: [...], pagination: { total, page, pageSize, totalPages } }
 *   Api 端：  { data: [...], total, page, pageSize, totalPages }（平铺）
 * 前端读错层级时不会报错，只会恒为空数组，属于「静默取空」类缺陷
 * （本项目曾因此出现图表恒空）。
 * 现已把后端统一为 { list, pagination }，但小程序与后端**分开发布**，
 * 必然存在「新版小程序 + 旧版后端」或反之的窗口期。
 * 因此此处同时兼容两种结构，保证发布顺序不影响可用性。
 *
 * 用法：const list = pickList(res);
 */
const pickList = (res) => {
  if (Array.isArray(res)) return res;
  if (!res || typeof res !== 'object') return [];
  if (Array.isArray(res.list)) return res.list;
  if (Array.isArray(res.data)) return res.data;
  return [];
};

/**
 * 分页响应取「总数」——与 pickList 配套
 *
 * 用法：const total = pickTotal(res);
 */
const pickTotal = (res) => {
  if (!res || typeof res !== 'object') return 0;
  if (res.pagination && typeof res.pagination.total === 'number') return res.pagination.total;
  if (typeof res.total === 'number') return res.total;
  return pickList(res).length;
};

module.exports = {
  BASE_URL,
  get,
  post,
  put,
  patch,
  del,
  upload,
  pickList,
  pickTotal,
  loginApi,
  areaApi,
  spaceApi,
  inspectApi,
  reportApi,
  ownerApi,
  statsApi,
  settingApi,
  messageApi
};
