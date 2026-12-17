// API 配置
const API_CONFIG = {
    // Laravel api.php 路由前缀为 /api
    baseURL: '/api',
    timeout: 10000
};

// 注意 P3-3: 当前 token 存于 localStorage，理论上有 XSS 窃取风险。
// 短期缓解：项目已修复存储型 XSS（上传 SVG 已禁用），并在 nginx 层禁用内联脚本。
// 长期改造：切换 Sanctum stateful + cookie 鉴权，使 token 走 httpOnly cookie。

// API 请求封装
class ApiClient {
    constructor() {
        this.baseURL = API_CONFIG.baseURL;
        this.token = localStorage.getItem('token');
    }

    // 获取请求头
    getHeaders() {
        const headers = {
            'Content-Type': 'application/json'
        };
        
        if (this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
        }
        
        return headers;
    }

    // 更新Token
    setToken(token) {
        this.token = token;
        localStorage.setItem('token', token);
    }

    // 清除Token
    clearToken() {
        this.token = null;
        localStorage.removeItem('token');
        localStorage.removeItem('user');
    }

    // 统一判断响应是否成功（兼容 code:200 和老接口的 success:true）
    isSuccess(data) {
        if (!data || typeof data !== 'object') return false;
        if (data.success === true) return true;
        if (data.code === 200 || data.code === 0) return true;
        return false;
    }

    // GET 请求
    async get(url, params = {}) {
        const queryString = new URLSearchParams(params).toString();
        const fullUrl = queryString ? `${this.baseURL}${url}?${queryString}` : `${this.baseURL}${url}`;
        
        console.log('[API] GET请求:', fullUrl);
        console.log('[API] 当前token:', this.token ? '存在' : '不存在');
        
        try {
            const response = await fetch(fullUrl, {
                method: 'GET',
                headers: this.getHeaders()
            });
            
            console.log('[API] GET响应:', response.status);
            return this.handleResponse(response);
        } catch (error) {
            console.error('[API] GET错误:', error.name, error.message);
            return this.handleError(error);
        }
    }

    // POST 请求
    async post(url, data = {}) {
        const fullUrl = `${this.baseURL}${url}`;
        console.log('[API] POST请求:', fullUrl, data);
        
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), this.timeout || 10000);
            
            const response = await fetch(fullUrl, {
                method: 'POST',
                headers: this.getHeaders(),
                body: JSON.stringify(data),
                signal: controller.signal
            });
            
            clearTimeout(timeoutId);
            console.log('[API] POST响应:', response.status);
            return this.handleResponse(response);
        } catch (error) {
            console.error('[API] POST错误:', error.name, error.message);
            if (error.name === 'AbortError') {
                return { success: false, message: '请求超时，请稍后重试' };
            }
            return this.handleError(error);
        }
    }

    // PUT 请求
    async put(url, data = {}) {
        const fullUrl = `${this.baseURL}${url}`;
        console.log('[API] PUT请求:', fullUrl);
        
        try {
            const response = await fetch(fullUrl, {
                method: 'PUT',
                headers: this.getHeaders(),
                body: JSON.stringify(data)
            });
            
            console.log('[API] PUT响应:', response.status);
            return this.handleResponse(response);
        } catch (error) {
            console.error('[API] PUT错误:', error.name, error.message);
            return this.handleError(error);
        }
    }

    // PATCH 请求
    async patch(url, data = {}) {
        const fullUrl = `${this.baseURL}${url}`;
        console.log('[API] PATCH请求:', fullUrl);
        
        try {
            const response = await fetch(fullUrl, {
                method: 'PATCH',
                headers: this.getHeaders(),
                body: JSON.stringify(data)
            });
            
            console.log('[API] PATCH响应:', response.status);
            return this.handleResponse(response);
        } catch (error) {
            console.error('[API] PATCH错误:', error.name, error.message);
            return this.handleError(error);
        }
    }

    // DELETE 请求
    async delete(url) {
        const fullUrl = `${this.baseURL}${url}`;
        console.log('[API] DELETE请求:', fullUrl);
        
        try {
            const response = await fetch(fullUrl, {
                method: 'DELETE',
                headers: this.getHeaders()
            });
            
            console.log('[API] DELETE响应:', response.status);
            return this.handleResponse(response);
        } catch (error) {
            console.error('[API] DELETE错误:', error.name, error.message);
            return this.handleError(error);
        }
    }

    // 处理响应
    async handleResponse(response) {
        // 关键：401 时只清空 token，但返回完整的 code:401 让调用方能区分
        if (response.status === 401) {
            this.clearToken();
            console.warn('[API] Token过期，请重新登录');
        }

        const data = await response.json();

        // 关键：直接合并后端响应（保留 code/data/message），
        // 同时加 success 兼容老调用方。api.isSuccess() 依赖 code:200 判断成功。
        if (response.ok) {
            return Object.assign({ success: true }, data);
        } else {
            return Object.assign({ success: false }, data);
        }
    }

    // 处理错误
    handleError(error) {
        console.error('API Error:', error);
        // 提供更详细的错误信息
        if (error.message && error.message.includes('Failed to fetch')) {
            return { success: false, message: '无法连接到服务器，请检查：1. 后端服务是否启动 2. 网络连接是否正常' };
        }
        return { success: false, message: '网络错误：' + (error.message || '请稍后重试') };
    }
}

// 创建API实例
const api = new ApiClient();

// 认证相关API
const authApi = {
    login: (username, password) => api.post('/auth/admin/login', { username, password }),
    logout: () => api.post('/logout'),
    me: () => api.get('/user')
};

// 管理后台 - 数据统计API
const statisticsAdminApi = {
    getDashboard: () => api.get('/admin/statistics/dashboard'),
    getInspectionTrend: () => api.get('/admin/statistics/inspection-trend'),
    getInspectorRanking: () => api.get('/admin/statistics/inspector-ranking'),
    getExpiringLeases: () => api.get('/admin/statistics/expiring-leases')
};

// 管理后台 - 区域管理API
const areaAdminApi = {
    getList: (params) => api.get('/admin/areas', params),
    create: (data) => api.post('/admin/areas', data),
    update: (id, data) => api.put(`/admin/areas/${id}`, data),
    delete: (id) => api.delete(`/admin/areas/${id}`)
};

// 管理后台 - 车位管理API
const spaceAdminApi = {
    getList: (params) => api.get('/admin/spaces', params),
    getAreas: () => api.get('/admin/areas'),
    create: (data) => api.post('/admin/spaces', data),
    update: (id, data) => api.put(`/admin/spaces/${id}`, data),
    delete: (id) => api.delete(`/admin/spaces/${id}`),
    batchImport: (data) => api.post('/admin/spaces/batch-import', data),
    // 区域管理别名
    createArea: (data) => api.post('/admin/areas', data),
    updateArea: (id, data) => api.put(`/admin/areas/${id}`, data),
    deleteArea: (id) => api.delete(`/admin/areas/${id}`)
};

// 管理后台 - 租赁管理API
const leaseAdminApi = {
    getList: (params) => api.get('/admin/leases', params),
    create: (data) => api.post('/admin/leases', data),
    update: (id, data) => api.put(`/admin/leases/${id}`, data),
    renew: (id, data) => api.post(`/admin/leases/${id}/renew`, data),
    terminate: (id) => api.post(`/admin/leases/${id}/terminate`)
};

// 管理后台 - 客户管理API
const customerAdminApi = {
    getList: (params) => api.get('/admin/customers', params),
    create: (data) => api.post('/admin/customers', data),
    update: (id, data) => api.put(`/admin/customers/${id}`, data),
    getDetail: (id) => api.get(`/admin/customers/${id}`)
};

// 管理后台 - 巡检员管理API
const inspectorAdminApi = {
    getList: (params) => api.get('/admin/inspectors', params),
    create: (data) => api.post('/admin/inspectors', data),
    update: (id, data) => api.put(`/admin/inspectors/${id}`, data),
    delete: (id) => api.delete(`/admin/inspectors/${id}`),
    resetPassword: (id) => api.post(`/admin/inspectors/${id}/reset-password`)
};

// 车位管理API（巡检员端）
const spaceApi = {
    getAreas: () => api.get('/areas'),
    getList: (area, params) => api.get(`/areas/${area}/spaces`, params),
    search: (params) => api.get('/spaces/search', params)
};

// 巡检记录API（巡检员端）
const inspectionApi = {
    getList: (params) => api.get('/inspections', params),
    getStatistics: (params) => api.get('/inspections/statistics', params),
    create: (data) => api.post('/inspections', data),
    getDetail: (id) => api.get(`/inspections/${id}`)
};

// 管理后台 - 巡检记录API
const inspectionAdminApi = {
    getList: (params) => api.get('/admin/inspections', params),
    getDetail: (id) => api.get(`/admin/inspections/${id}`),
    export: (params) => api.get('/admin/inspections/export', params)
};

// 异常上报API（巡检员端）
const reportApi = {
    getList: (params) => api.get('/reports', params),
    updateStatus: (id, data) => api.patch(`/reports/${id}/status`, data)
};

// 管理后台 - 异常上报API
const reportAdminApi = {
    getList: (params) => api.get('/admin/reports', params),
    getDetail: (id) => api.get(`/admin/reports/${id}`),
    handle: (id, data) => api.put(`/admin/reports/${id}/handle`, data)
};

// 管理后台 - 消息通知API
const messageAdminApi = {
    getList: (params) => api.get('/admin/messages', params),
    getUnreadCount: () => api.get('/admin/messages/unread-count'),
    markAsRead: (id) => api.put(`/admin/messages/${id}/read`),
    markAllAsRead: () => api.put('/admin/messages/read-all'),
    delete: (id) => api.delete(`/admin/messages/${id}`)
};

// 导出API模块
window.api = api;
window.authApi = authApi;
window.statisticsAdminApi = statisticsAdminApi;
window.areaAdminApi = areaAdminApi;
window.spaceAdminApi = spaceAdminApi;
window.leaseAdminApi = leaseAdminApi;
window.customerAdminApi = customerAdminApi;
window.inspectorAdminApi = inspectorAdminApi;
window.spaceApi = spaceApi;
window.inspectionApi = inspectionApi;
window.inspectionAdminApi = inspectionAdminApi;
window.reportApi = reportApi;
window.reportAdminApi = reportAdminApi;
window.messageAdminApi = messageAdminApi;
