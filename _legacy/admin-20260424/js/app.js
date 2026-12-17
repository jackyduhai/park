// 全局状态
const state = {
    token: localStorage.getItem('token'),
    user: JSON.parse(localStorage.getItem('user') || '{}'),
    currentPage: localStorage.getItem('currentPage') || 'dashboard',
    sidebarCollapsed: false,
    pagination: {
        areas: { page: 1, pageSize: 20, total: 0 },
        spaces: { page: 1, pageSize: 20, total: 0 },
        leases: { page: 1, pageSize: 20, total: 0 },
        inspections: { page: 1, pageSize: 20, total: 0 },
        reports: { page: 1, pageSize: 20, total: 0 },
        customers: { page: 1, pageSize: 20, total: 0 },
        inspectors: { page: 1, pageSize: 20, total: 0 }
    },
    // 数据缓存
    dataCache: {
        areas: [],
        spaces: [],
        leases: [],
        inspections: [],
        reports: [],
        customers: [],
        inspectors: []
    },
    // 消息通知
    messages: {
        list: [],
        unreadCount: 0,
        page: 1,
        pageSize: 10,
        hasMore: true
    }
};

// DOM 元素缓存
const elements = {};

// ==================== 工具函数 ====================

/**
 * HTML 转义（防存储型 XSS）
 * 所有服务端数据插入 innerHTML 前（文本/属性上下文）必须经过本函数
 * @param {*} value - 任意值
 * @returns {string} 转义后的字符串
 */
function esc(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * 格式化日期时间为本地时间字符串
 * @param {string|Date} dateTime - 日期时间字符串或Date对象
 * @returns {string} 格式化后的本地时间字符串
 */
function formatDateTime(dateTime) {
    if (!dateTime) return '-';
    
    try {
        const date = new Date(dateTime);
        if (isNaN(date.getTime())) return '-';
        
        // 转换为本地时间
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const seconds = String(date.getSeconds()).padStart(2, '0');
        
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
    } catch (error) {
        console.error('日期格式化错误:', error);
        return dateTime.toString();
    }
}

/**
 * 仅格式化为日期（YYYY-MM-DD），用于日期列展示
 * @param {string} dateTime - ISO 日期时间字符串
 * @returns {string}
 */
function formatDate(dateTime) {
    if (!dateTime) return '-';
    const formatted = formatDateTime(dateTime);
    return formatted === '-' ? '-' : formatted.slice(0, 10);
}

/**
 * 处理图片URL，确保可访问
 * @param {string} url - 原始图片URL
 * @returns {string|null} 处理后的URL或null
 */
function processPhotoUrl(url) {
    if (!url) return null;
    
    // 如果是小程序临时文件路径，需要特殊处理
    if (url.startsWith('wx://') || url.startsWith('http://tmp/')) {
        // 这些路径在管理后台无法直接访问，返回null显示占位图
        console.warn('小程序临时文件路径无法直接访问:', url);
        return null;
    }
    
    // 如果是相对路径，添加基础URL
    if (url.startsWith('/')) {
        // 假设后端服务在同域名下
        return url;
    }
    
    return url;
}

// 初始化应用
document.addEventListener('DOMContentLoaded', () => {
    cacheElements();
    bindEvents();
    initApp();
});

// 缓存DOM元素
function cacheElements() {
    elements.loginPage = document.getElementById('login-page');
    elements.mainPage = document.getElementById('main-page');
    elements.loginForm = document.getElementById('login-form');
    elements.sidebar = document.querySelector('.sidebar');
    elements.sidebarToggle = document.getElementById('sidebar-toggle');
    elements.pageTitle = document.getElementById('page-title');
    elements.logoutBtn = document.getElementById('logout-btn');
    elements.modal = document.getElementById('modal');
    elements.toast = document.getElementById('toast');
    // 消息通知元素
    elements.messageDropdown = document.getElementById('message-dropdown');
    elements.messageToggle = document.getElementById('message-toggle');
    elements.messageList = document.getElementById('message-list');
    elements.messageBadge = document.getElementById('message-badge');
    elements.markAllReadBtn = document.getElementById('mark-all-read-btn');
}

// 绑定事件
function bindEvents() {
    // 登录表单
    elements.loginForm?.addEventListener('submit', handleLogin);

    // 侧边栏切换
    elements.sidebarToggle?.addEventListener('click', toggleSidebar);

    // 导航菜单
    document.querySelectorAll('.sidebar-nav li').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const page = item.dataset.page;
            navigateTo(page);
        });
    });

    // 退出登录
    elements.logoutBtn?.addEventListener('click', handleLogout);

    // 模态框关闭
    document.querySelector('.modal-overlay')?.addEventListener('click', () => Modal.hide());
    document.querySelector('.modal-close')?.addEventListener('click', () => Modal.hide());
    document.getElementById('modal-cancel')?.addEventListener('click', () => Modal.hide());

    // 工具栏按钮事件
    bindToolbarEvents();

    // 消息通知事件
    bindMessageEvents();
}

// 绑定工具栏事件
function bindToolbarEvents() {
    // 区域管理
    document.getElementById('add-area-btn')?.addEventListener('click', showAddAreaModal);
    document.getElementById('area-search')?.addEventListener('input', debounce(searchAreas, 300));
    
    // 车位管理
    document.getElementById('add-space-btn')?.addEventListener('click', showAddSpaceModal);
    document.getElementById('space-search')?.addEventListener('input', debounce(searchSpaces, 300));
    document.getElementById('area-filter')?.addEventListener('change', filterSpaces);
    document.getElementById('status-filter')?.addEventListener('change', filterSpaces);
    
    // 租赁管理
    document.getElementById('add-lease-btn')?.addEventListener('click', showAddLeaseModal);
    document.getElementById('lease-search')?.addEventListener('input', debounce(searchLeases, 300));
    document.getElementById('lease-status-filter')?.addEventListener('change', filterLeases);
    
    // 巡检记录
    document.getElementById('inspection-search')?.addEventListener('input', debounce(searchInspections, 300));
    document.getElementById('inspection-date')?.addEventListener('change', filterInspections);
    document.getElementById('inspection-result-filter')?.addEventListener('change', filterInspections);
    document.getElementById('export-inspections-btn')?.addEventListener('click', () => {
        ExportModule.showExportModal('inspections', state.dataCache.inspections);
    });
    
    // 异常记录（错配记录）
    document.getElementById('report-search')?.addEventListener('input', debounce(searchReports, 300));
    document.getElementById('report-start-date')?.addEventListener('change', filterReports);
    document.getElementById('report-end-date')?.addEventListener('change', filterReports);
    
    // 客户管理
    document.getElementById('add-customer-btn')?.addEventListener('click', showAddCustomerModal);
    document.getElementById('customer-search')?.addEventListener('input', debounce(searchCustomers, 300));
    document.getElementById('export-customers-btn')?.addEventListener('click', () => {
        ExportModule.showExportModal('customers', state.dataCache.customers);
    });
    
    // 巡检员管理
    document.getElementById('add-inspector-btn')?.addEventListener('click', showAddInspectorModal);
    document.getElementById('inspector-search')?.addEventListener('input', debounce(searchInspectors, 300));
    
    // 车位管理导出
    document.getElementById('export-spaces-btn')?.addEventListener('click', () => {
        ExportModule.showExportModal('spaces', state.dataCache.spaces);
    });
    
    // 车位管理导入
    document.getElementById('import-spaces-btn')?.addEventListener('click', () => {
        ImportModule.showImportModal('spaces');
    });
    
    // 客户管理导入
    document.getElementById('import-customers-btn')?.addEventListener('click', () => {
        ImportModule.showImportModal('customers');
    });
}

// 防抖函数
function debounce(fn, delay) {
    let timer = null;
    return function(...args) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

// 初始化应用
function initApp() {
    if (state.token) {
        api.setToken(state.token);
        showMainPage();
        // 恢复上次访问的页面，而不是总是显示数据概览
        const savedPage = localStorage.getItem('currentPage') || 'dashboard';
        // 使用setTimeout确保DOM完全加载后再导航
        setTimeout(() => {
            navigateTo(savedPage);
        }, 0);
    } else {
        showLoginPage();
    }
}

// 登录处理
async function handleLogin(e) {
    e.preventDefault();
    
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    
    // 表单验证
    if (!username) {
        Toast.show('请输入用户名', 'error');
        return;
    }
    if (!password) {
        Toast.show('请输入密码', 'error');
        return;
    }
    
    // 显示加载
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 登录中...';
    submitBtn.disabled = true;
    
    try {
        // 调用真实登录API
        const result = await authApi.login(username, password);

        // 后端统一响应格式：{code:200, message, data:{token, user}}，无 success 字段
        if (result && result.code === 200 && result.data && result.data.token) {
            state.token = result.data.token;
            state.user = result.data.user || {
                id: result.data.id,
                name: result.data.name || username,
                role: result.data.role || 'admin'
            };

            api.setToken(state.token);
            localStorage.setItem('user', JSON.stringify(state.user));
            // 新登录时重置当前页面为数据概览
            localStorage.setItem('currentPage', 'dashboard');

            showMainPage();
            navigateTo('dashboard');
            Toast.show('登录成功', 'success');
        } else {
            Toast.show(result?.message || '登录失败，请检查用户名密码', 'error');
        }
    } catch (error) {
        console.error('登录错误:', error);
        Toast.show('登录失败，请检查网络连接', 'error');
    } finally {
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
    }
}

// 退出登录
function handleLogout() {
    Confirm.show('确定要退出登录吗？', () => {
        api.clearToken();
        state.token = null;
        state.user = {};
        showLoginPage();
        Toast.show('已退出登录', 'info');
    });
}

// 显示登录页
function showLoginPage() {
    document.getElementById('init-loading')?.classList.add('hidden');
    elements.loginPage.classList.remove('hidden');
    elements.mainPage.classList.add('hidden');
}

// 显示主页面
function showMainPage() {
    document.getElementById('init-loading')?.classList.add('hidden');
    elements.loginPage.classList.add('hidden');
    elements.mainPage.classList.remove('hidden');
    document.getElementById('admin-name').textContent = state.user.name || '管理员';

    // 加载未读消息数
    loadUnreadMessageCount();
    // 定期刷新未读消息数
    startMessagePolling();
}

// 页面导航
function navigateTo(page) {
    try {
        state.currentPage = page;
        // 保存当前页面到 localStorage，刷新后恢复
        localStorage.setItem('currentPage', page);

        // 更新导航状态
        document.querySelectorAll('.sidebar-nav li').forEach(item => {
            item.classList.remove('active');
            if (item.dataset.page === page) {
                item.classList.add('active');
            }
        });

        // 更新页面标题
        const titles = {
            dashboard: '数据概览',
            areas: '区域管理',
            spaces: '车位管理',
            leases: '租赁管理',
            'leave-requests': '闲置申报',
            'temporary-rentals': '临时出租',
            inspections: '巡检记录',
            reports: '异常记录',
            customers: '客户管理',
            inspectors: '巡检员管理'
        };
        if (elements.pageTitle) {
            elements.pageTitle.textContent = titles[page] || '';
        }

        // 切换页面
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        const targetPage = document.getElementById(`${page}-page`);
        if (targetPage) {
            targetPage.classList.add('active');
        } else {
            console.warn('[navigateTo] 页面元素不存在:', page + '-page');
        }

        // 加载页面数据
        loadPageData(page);
    } catch (e) {
        console.error('[navigateTo] 异常:', e, 'page:', page);
    }
}

// 切换侧边栏
function toggleSidebar() {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    elements.sidebar.classList.toggle('collapsed', state.sidebarCollapsed);
    document.querySelector('.main-content').style.marginLeft = 
        state.sidebarCollapsed ? 'var(--sidebar-collapsed)' : 'var(--sidebar-width)';
}

// 加载页面数据
function loadPageData(page) {
    switch (page) {
        case 'dashboard':
            loadDashboardData();
            break;
        case 'areas':
            loadAreasData();
            break;
        case 'spaces':
            loadSpacesData();
            break;
        case 'leases':
            loadLeasesData();
            break;
        case 'leave-requests':
            loadLeaveRequestsData();
            break;
        case 'temporary-rentals':
            loadTemporaryRentalsData();
            break;
        case 'inspections':
            loadInspectionsData();
            break;
        case 'reports':
            loadReportsData();
            break;
        case 'customers':
            loadCustomersData();
            break;
        case 'inspectors':
            loadInspectorsData();
            break;
    }
}

// ==================== 数据加载函数 ====================

// 加载区域数据
async function loadAreasData() {
    const tbody = document.getElementById('areas-list');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="7" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        // 调用API获取区域数据
        const result = await spaceAdminApi.getAreas?.() || { success: true, data: getMockAreasData() };
        
        if (api.isSuccess(result)) {
            state.dataCache.areas = result.data || [];
            renderAreasList(state.dataCache.areas);
        } else {
            Toast.show(result.message || '加载失败', 'error');
            tbody.innerHTML = '<tr><td colspan="7" class="text-center">加载失败</td></tr>';
        }
    } catch (error) {
        console.error('加载区域数据失败:', error);
        // 使用模拟数据
        state.dataCache.areas = getMockAreasData();
        renderAreasList(state.dataCache.areas);
    }
}

// 渲染区域列表
function renderAreasList(areas) {
    const tbody = document.getElementById('areas-list');
    if (!tbody) return;
    
    if (!areas || areas.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center">暂无数据</td></tr>';
        return;
    }
    
    tbody.innerHTML = areas.map(item => `
        <tr data-id="${item.id}">
            <td>${esc(item.name)}</td>
            <td>${item.total_spaces || 0}</td>
            <td>${item.leased_spaces || 0}</td>
            <td>${item.available_spaces || 0}</td>
            <td>${item.created_at || '-'}</td>
            <td class="actions">
                <button class="btn btn-sm btn-primary" onclick="editArea('${item.id}')" title="编辑">编辑</button>
                <button class="btn btn-sm btn-danger" onclick="deleteArea('${item.id}')" title="删除">删除</button>
            </td>
        </tr>
    `).join('');
    
    // 更新分页
    updatePagination('areas', 1, 10, areas.length);
}

// 模拟区域数据
function getMockAreasData() {
    return [
        { id: 1, code: 'A', name: 'A区', total_spaces: 50, leased_spaces: 40, available_spaces: 10, created_at: '2024-01-01' },
        { id: 2, code: 'B', name: 'B区', total_spaces: 40, leased_spaces: 35, available_spaces: 5, created_at: '2024-01-01' },
        { id: 3, code: 'C', name: 'C区', total_spaces: 30, leased_spaces: 23, available_spaces: 7, created_at: '2024-01-01' }
    ];
}

// 搜索区域
function searchAreas() {
    const keyword = document.getElementById('area-search')?.value?.trim().toLowerCase() || '';
    if (!keyword) {
        renderAreasList(state.dataCache.areas);
        return;
    }
    
    const filtered = state.dataCache.areas.filter(item => 
        (item.name && item.name.toLowerCase().includes(keyword)) ||
        (item.code && item.code.toLowerCase().includes(keyword))
    );
    renderAreasList(filtered);
}

// 加载仪表盘数据
async function loadDashboardData() {
    try {
        // 显示加载状态
        document.getElementById('today-inspections').textContent = '-';
        document.getElementById('mismatch-count').textContent = '-';
        document.getElementById('expiring-count').textContent = '-';
        document.getElementById('expired-count').textContent = '-';
        
        // 调用真实API获取统计数据
        const result = await statisticsAdminApi.getDashboard();
        
        if (api.isSuccess(result) && result.data) {
            const data = result.data;
            
            // 使用API返回的真实数据
            animateNumber('today-inspections', data.today_inspections || 0);
            animateNumber('mismatch-count', data.mismatch_count || 0);
            animateNumber('expiring-count', data.expiring_count || 0);
            animateNumber('expired-count', data.expired_count || 0);
        } else {
            // API失败时显示0
            animateNumber('today-inspections', 0);
            animateNumber('mismatch-count', 0);
            animateNumber('expiring-count', 0);
            animateNumber('expired-count', 0);
        }
        
        // 加载图表数据
        await loadChartData();
        
        // 加载巡检员活跃度排行
        await loadInspectorRankingData();
        
        // 加载最近巡检记录
        await loadRecentInspectionsData();
    } catch (error) {
        console.error('加载仪表盘数据失败:', error);
        // API失败时显示0
        animateNumber('today-inspections', 0);
        animateNumber('mismatch-count', 0);
        animateNumber('expiring-count', 0);
        animateNumber('expired-count', 0);
    }
}

// 加载图表数据
async function loadChartData() {
    try {
        const trendResult = await statisticsAdminApi.getInspectionTrend();
        if (trendResult.success && trendResult.data) {
            initInspectionTrendChartWithData(trendResult.data);
        } else {
            initInspectionTrendChart();
        }
    } catch (error) {
        console.error('加载趋势数据失败:', error);
        initInspectionTrendChart();
    }
    
    // 加载区域热力图
    try {
        await initAreaHeatmapChart();
    } catch (error) {
        console.error('加载区域热力图失败:', error);
    }
}

// 使用真实数据初始化巡检趋势图表
function initInspectionTrendChartWithData(data) {
    const ctx = document.getElementById('inspection-trend-chart');
    if (!ctx) return;
    
    if (window.inspectionTrendChart) {
        window.inspectionTrendChart.destroy();
    }
    
    window.inspectionTrendChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: data.labels || [],
            datasets: [{
                label: '巡检次数',
                data: data.inspections || [],
                borderColor: '#1890ff',
                backgroundColor: 'rgba(24, 144, 255, 0.1)',
                tension: 0.4,
                fill: true,
                pointRadius: 4,
                pointHoverRadius: 6
            }, {
                label: '错配次数',
                data: data.mismatches || [],
                borderColor: '#f5222d',
                backgroundColor: 'rgba(245, 34, 45, 0.1)',
                tension: 0.4,
                fill: true,
                pointRadius: 4,
                pointHoverRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom' },
                tooltip: { mode: 'index', intersect: false }
            },
            scales: {
                y: { beginAtZero: true, ticks: { stepSize: 10 } }
            },
            interaction: { mode: 'nearest', axis: 'x', intersect: false }
        }
    });
}

// 加载巡检员排行数据
async function loadInspectorRankingData() {
    try {
        const result = await statisticsAdminApi.getInspectorRanking();
        if (api.isSuccess(result) && result.data) {
            renderInspectorRanking(result.data);
        } else {
            loadInspectorRanking();
        }
    } catch (error) {
        console.error('加载巡检员排行失败:', error);
        loadInspectorRanking();
    }
}

// 渲染巡检员排行
function renderInspectorRanking(ranking) {
    const container = document.getElementById('inspector-ranking');
    if (!container || !ranking || ranking.length === 0) {
        if (container) container.innerHTML = '<div class="ranking-empty">暂无数据</div>';
        return;
    }
    
    const maxCount = ranking[0].count || 1;
    
    container.innerHTML = ranking.map((item, index) => {
        const percentage = ((item.count || 0) / maxCount) * 100;
        const rankClass = index < 3 ? `rank-${index + 1}` : '';
        const medal = index < 3 ? ['🥇', '🥈', '🥉'][index] : `<span class="rank-number">${index + 1}</span>`;
        const avatar = item.name ? item.name.charAt(0).toUpperCase() : '?';
        
        return `
            <div class="ranking-item ${rankClass}">
                <div class="ranking-medal">${medal}</div>
                <div class="ranking-avatar">${avatar}</div>
                <div class="ranking-info">
                    <div class="ranking-name">${esc(item.name || '未知')}</div>
                    <div class="ranking-bar">
                        <div class="ranking-progress" style="width: ${percentage}%"></div>
                    </div>
                </div>
                <div class="ranking-count">${item.count || 0}次</div>
            </div>
        `;
    }).join('');
}

// 加载最近巡检记录数据
async function loadRecentInspectionsData() {
    const tbody = document.getElementById('recent-inspections');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="4" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        const result = await inspectionAdminApi.getList({ limit: 5 });
        if (api.isSuccess(result) && result.data && result.data.length > 0) {
            renderRecentInspections(result.data);
        } else {
            loadRecentInspections();
        }
    } catch (error) {
        console.error('加载最近巡检记录失败:', error);
        loadRecentInspections();
    }
}

// 渲染最近巡检记录
function renderRecentInspections(inspections) {
    const tbody = document.getElementById('recent-inspections');
    if (!tbody) return;
    
    tbody.innerHTML = inspections.map(item => `
        <tr>
            <td>${item.space?.space_no || item.space_no || '-'}</td>
            <td>${item.plate_number || item.plate || '-'}</td>
            <td><span class="tag ${item.is_mismatch || item.result === 'mismatch' ? 'tag-error' : 'tag-success'}">${item.is_mismatch || item.result === 'mismatch' ? '错配' : '正常'}</span></td>
            <td>${item.created_at || item.time || '-'}</td>
        </tr>
    `).join('');
}

// 数字动画
function animateNumber(elementId, targetValue) {
    const element = document.getElementById(elementId);
    if (!element) return;
    
    const duration = 1000;
    const startValue = 0;
    const startTime = performance.now();
    
    function update(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easeProgress = 1 - Math.pow(1 - progress, 3);
        const currentValue = Math.floor(startValue + (targetValue - startValue) * easeProgress);
        
        element.textContent = currentValue;
        
        if (progress < 1) {
            requestAnimationFrame(update);
        }
    }
    
    requestAnimationFrame(update);
}

// 初始化近7天巡检趋势图表（使用空数据，等待API加载）
function initInspectionTrendChart() {
    const ctx = document.getElementById('inspection-trend-chart');
    if (!ctx) return;
    
    // 如果已有图表，先销毁
    if (window.inspectionTrendChart) {
        window.inspectionTrendChart.destroy();
    }
    
    // 生成近7天日期标签
    const dates = [];
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
        const date = new Date(today);
        date.setDate(date.getDate() - i);
        dates.push(`${date.getMonth() + 1}-${date.getDate()}`);
    }
    
    // 初始化空数据，等待API返回真实数据
    window.inspectionTrendChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: dates,
            datasets: [{
                label: '巡检次数',
                data: [0, 0, 0, 0, 0, 0, 0],
                borderColor: '#1890ff',
                backgroundColor: 'rgba(24, 144, 255, 0.1)',
                tension: 0.4,
                fill: true,
                pointRadius: 4,
                pointHoverRadius: 6
            }, {
                label: '错配次数',
                data: [0, 0, 0, 0, 0, 0, 0],
                borderColor: '#f5222d',
                backgroundColor: 'rgba(245, 34, 45, 0.1)',
                tension: 0.4,
                fill: true,
                pointRadius: 4,
                pointHoverRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom'
                },
                tooltip: {
                    mode: 'index',
                    intersect: false
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        stepSize: 10
                    }
                }
            },
            interaction: {
                mode: 'nearest',
                axis: 'x',
                intersect: false
            }
        }
    });
}

// 初始化各区域巡检热力图（从API获取真实数据）
async function initAreaHeatmapChart() {
    const ctx = document.getElementById('area-heatmap-chart');
    if (!ctx) return;
    
    // 如果已有图表，先销毁
    if (window.areaHeatmapChart) {
        window.areaHeatmapChart.destroy();
    }
    
    try {
        // 获取近7天的巡检记录
        const endDate = new Date().toISOString().split('T')[0];
        const startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        const result = await inspectionAdminApi.getList({ 
            start_date: startDate, 
            end_date: endDate,
            per_page: 1000 
        });
        
        let areaData = [];
        
        if (api.isSuccess(result) && result.data && result.data.data) {
            // 按区域统计巡检次数
            const areaCount = {};
            result.data.data.forEach(item => {
                const areaName = item.space?.area?.name || item.area_name || '未分区';
                areaCount[areaName] = (areaCount[areaName] || 0) + 1;
            });
            
            // 转换为数组并排序
            areaData = Object.entries(areaCount)
                .map(([area, count]) => ({ area, count }))
                .sort((a, b) => b.count - a.count)
                .slice(0, 6); // 最多显示6个区域
        }
        
        // 如果没有数据，显示空状态
        if (areaData.length === 0) {
            areaData = [{ area: '暂无数据', count: 0 }];
        }
        
        const colors = [
            'rgba(24, 144, 255, 0.8)',
            'rgba(82, 196, 26, 0.8)',
            'rgba(250, 173, 20, 0.8)',
            'rgba(245, 34, 45, 0.8)',
            'rgba(114, 46, 209, 0.8)',
            'rgba(19, 194, 194, 0.8)'
        ];
        const borderColors = [
            '#1890ff',
            '#52c41a',
            '#faad14',
            '#f5222d',
            '#722ed1',
            '#13c2c2'
        ];
        
        window.areaHeatmapChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: areaData.map(d => d.area),
                datasets: [{
                    label: '巡检次数',
                    data: areaData.map(d => d.count),
                    backgroundColor: areaData.map((_, i) => colors[i % colors.length]),
                    borderColor: areaData.map((_, i) => borderColors[i % borderColors.length]),
                    borderWidth: 1,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            stepSize: 1
                        }
                    }
                }
            }
        });
    } catch (error) {
        console.error('加载区域热力图失败:', error);
        // 显示空图表
        window.areaHeatmapChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['暂无数据'],
                datasets: [{
                    label: '巡检次数',
                    data: [0],
                    backgroundColor: ['rgba(200, 200, 200, 0.5)'],
                    borderColor: ['#ccc'],
                    borderWidth: 1,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true } }
            }
        });
    }
}

// 加载巡检员活跃度排行（使用空状态，实际数据由loadInspectorRankingData从API获取）
function loadInspectorRanking() {
    const container = document.getElementById('inspector-ranking');
    if (!container) return;
    
    // 显示空状态，等待API数据
    container.innerHTML = '<div class="ranking-empty">暂无数据</div>';
}

// 加载最近巡检记录（使用空状态，实际数据由loadRecentInspectionsData从API获取）
async function loadRecentInspections() {
    const tbody = document.getElementById('recent-inspections');
    if (!tbody) return;
    
    // 显示空状态，等待API数据
    tbody.innerHTML = '<tr><td colspan="4" class="text-center">暂无数据</td></tr>';
}

// 加载车位数据
async function loadSpacesData() {
    const tbody = document.getElementById('spaces-list');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="7" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        // 获取筛选参数
        const areaFilter = document.getElementById('area-filter')?.value || '';
        const statusFilter = document.getElementById('status-filter')?.value || '';
        const searchKeyword = document.getElementById('space-search')?.value?.trim() || '';
        const pagination = state.pagination.spaces;
        
        // 构建请求参数
        const params = {
            page: pagination.page,
            pageSize: pagination.pageSize
        };
        if (areaFilter) params.area_id = areaFilter;
        if (statusFilter) params.status = statusFilter;
        if (searchKeyword) params.keyword = searchKeyword;
        
        // 调用真实API获取车位数据
        const result = await spaceAdminApi.getList(params);
        
        if (api.isSuccess(result)) {
            state.dataCache.spaces = result.data?.list || [];
            const total = result.data?.pagination?.total || state.dataCache.spaces.length;
            renderSpacesList(state.dataCache.spaces);
            updatePagination('spaces', pagination.page, pagination.pageSize, total);
        } else {
            Toast.show(result.message || '加载失败', 'error');
            tbody.innerHTML = '<tr><td colspan="7" class="text-center">加载失败</td></tr>';
        }
    } catch (error) {
        console.error('加载车位数据失败:', error);
        Toast.show('加载失败，请检查网络连接', 'error');
        tbody.innerHTML = '<tr><td colspan="7" class="text-center">加载失败</td></tr>';
    }
}

// 渲染车位列表
function renderSpacesList(spaces) {
    const tbody = document.getElementById('spaces-list');
    if (!tbody) return;
    
    if (!spaces || spaces.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center">暂无数据</td></tr>';
        return;
    }
    
    tbody.innerHTML = spaces.map(item => {
        // 适配不同的数据结构
        const spaceNo = item.space_no || item.spaceNo || item.number || '-';
        const areaName = item.area?.name || item.area_name || item.areaName || item.area || '-';
        const status = item.status || 'available';
        const customerName = item.current_lease?.customer?.name || item.customer?.name || item.customer_name || item.customer || '-';
        const plateNumber = item.current_lease?.plate_number || item.plate_number || item.plate || '-';
        const endDate = item.current_lease?.end_date || item.end_date || item.endDate || '-';
        
        return `
        <tr data-id="${item.id}">
            <td>${esc(spaceNo)}</td>
            <td>${esc(areaName)}</td>
            <td><span class="tag ${status === 'leased' ? 'tag-success' : 'tag-default'}">${status === 'leased' ? '已租赁' : '空闲'}</span></td>
            <td>${esc(customerName)}</td>
            <td>${esc(plateNumber)}</td>
            <td>${esc(endDate)}</td>
            <td class="actions">
                <button class="btn btn-sm btn-primary" onclick="editSpace('${item.id}')" title="编辑">编辑</button>
                <button class="btn btn-sm btn-danger" onclick="deleteSpace('${item.id}')" title="删除">删除</button>
            </td>
        </tr>
    `}).join('');
}

// 模拟车位数据
function getMockSpacesData() {
    return [
        // A区车位 (8个)
        { id: 1, space_no: 'A-001', area: 'A区', status: 'leased', customer: '张三', plate: '辽A12345', end_date: '2024-12-31' },
        { id: 2, space_no: 'A-002', area: 'A区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 3, space_no: 'A-003', area: 'A区', status: 'leased', customer: '李四', plate: '辽A54321', end_date: '2024-06-30' },
        { id: 4, space_no: 'A-004', area: 'A区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 5, space_no: 'A-005', area: 'A区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 6, space_no: 'A-006', area: 'A区', status: 'leased', customer: '赵六', plate: '辽A99999', end_date: '2025-03-15' },
        { id: 7, space_no: 'A-007', area: 'A区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 8, space_no: 'A-008', area: 'A区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        // B区车位 (6个)
        { id: 9, space_no: 'B-001', area: 'B区', status: 'leased', customer: '王五', plate: '辽B67890', end_date: '2024-08-15' },
        { id: 10, space_no: 'B-002', area: 'B区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 11, space_no: 'B-003', area: 'B区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 12, space_no: 'B-004', area: 'B区', status: 'leased', customer: '孙七', plate: '辽B11111', end_date: '2024-10-20' },
        { id: 13, space_no: 'B-005', area: 'B区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 14, space_no: 'B-006', area: 'B区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        // C区车位 (6个)
        { id: 15, space_no: 'C-001', area: 'C区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 16, space_no: 'C-002', area: 'C区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 17, space_no: 'C-003', area: 'C区', status: 'leased', customer: '周八', plate: '辽C22222', end_date: '2024-09-30' },
        { id: 18, space_no: 'C-004', area: 'C区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 19, space_no: 'C-005', area: 'C区', status: 'available', customer: '-', plate: '-', end_date: '-' },
        { id: 20, space_no: 'C-006', area: 'C区', status: 'leased', customer: '吴九', plate: '辽C33333', end_date: '2025-01-15' }
    ];
}

// 根据时间范围查询车位可用状态
// 判定统一由后端完成：避免依赖前端分页缓存（默认仅 20 条）造成占用漏检
async function querySpacesAvailability(startDate, endDate, excludeLeaseId = null) {
    const params = { start_date: startDate, end_date: endDate };
    if (excludeLeaseId) {
        params.exclude_lease_id = excludeLeaseId;
    }

    const result = await api.get('/admin/spaces/availability', params);

    if (!api.isSuccess(result)) {
        throw new Error(result.message || '查询车位可用性失败');
    }

    const list = result.data?.list || [];

    // 映射为渲染层所需结构，字段保持与旧实现兼容
    return list.map(item => ({
        space_id: item.space_id,
        space_no: item.space_no || item.space_id,
        area: item.area,
        location_desc: item.location_desc,
        // self 表示被当前编辑租约自身占用，仍可选中
        availabilityStatus: item.status === 'occupied' ? 'occupied' : (item.status === 'self' ? 'self' : 'available'),
        conflictInfo: item.conflict ? {
            customer: item.conflict.customer,
            startDate: item.conflict.start_date,
            endDate: item.conflict.end_date,
        } : null,
    }));
}

// 旧的前端本地判定实现（已废弃，保留仅供离线兜底）
async function querySpacesAvailabilityLegacy(startDate, endDate, excludeLeaseId = null) {
    // 获取所有车位
    let spaces = state.dataCache.spaces || [];
    if (spaces.length === 0) {
        spaces = getMockSpacesData();
    }

    // 获取所有租赁记录用于检查时间冲突
    let leases = state.dataCache.leases || [];

    // 为每个车位检查在所选时间范围内是否可用
    return spaces.map(space => {
        const spaceId = space.space_id || space.id;
        const spaceNo = space.space_no || space.number;
        
        // 查找该车位的所有租赁记录（排除当前编辑的租赁）
        const spaceLeases = leases.filter(lease => {
            // 排除当前编辑的租赁
            if (excludeLeaseId && (lease.id == excludeLeaseId || lease.lease_id == excludeLeaseId)) {
                return false;
            }
            const leaseSpaceId = lease.space?.space_id || lease.space?.id || lease.space_id;
            const leaseSpaceIds = lease.spaces ? lease.spaces.map(s => s.space_id || s.id) : [leaseSpaceId];
            return leaseSpaceIds.includes(spaceId) || leaseSpaceIds.includes(parseInt(spaceId));
        });
        
        // 检查时间冲突
        let status = 'available'; // available, occupied, conflict
        let conflictInfo = null;
        
        for (const lease of spaceLeases) {
            const leaseStart = lease.start_date || lease.start;
            const leaseEnd = lease.end_date || lease.end;
            
            // 检查时间是否交叉
            if (startDate <= leaseEnd && endDate >= leaseStart) {
                // 时间有交叉
                if (leaseStart <= startDate && leaseEnd >= endDate) {
                    // 完全覆盖
                    status = 'occupied';
                } else {
                    // 部分交叉
                    status = 'conflict';
                }
                conflictInfo = {
                    customer: lease.customer?.name || lease.customer_name || '未知客户',
                    startDate: leaseStart,
                    endDate: leaseEnd
                };
                break;
            }
        }
        
        return {
            ...space,
            availabilityStatus: status,
            conflictInfo: conflictInfo
        };
    });
}

// 加载租赁数据
async function loadLeasesData() {
    const tbody = document.getElementById('leases-list');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="9" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        // 获取筛选参数
        const statusFilter = document.getElementById('lease-status-filter')?.value || '';
        const searchKeyword = document.getElementById('lease-search')?.value?.trim() || '';
        const pagination = state.pagination.leases;
        
        // 构建请求参数
        const params = {
            page: pagination.page,
            pageSize: pagination.pageSize
        };
        if (statusFilter) params.status = statusFilter;
        if (searchKeyword) params.keyword = searchKeyword;
        
        // 调用真实API获取租赁数据
        const result = await api.get('/admin/leases', params);
        
        if (api.isSuccess(result)) {
            state.dataCache.leases = result.data?.list || [];
            const total = result.data?.pagination?.total || state.dataCache.leases.length;
            renderLeasesList(state.dataCache.leases);
            updatePagination('leases', pagination.page, pagination.pageSize, total);
        } else {
            Toast.show(result.message || '加载失败', 'error');
            tbody.innerHTML = '<tr><td colspan="9" class="text-center">加载失败</td></tr>';
        }
    } catch (error) {
        console.error('加载租赁数据失败:', error);
        Toast.show('加载失败，请检查网络连接', 'error');
        tbody.innerHTML = '<tr><td colspan="9" class="text-center">加载失败</td></tr>';
    }
}

// 渲染租赁列表
function renderLeasesList(leases) {
    const tbody = document.getElementById('leases-list');
    if (!tbody) return;
    
    if (!leases || leases.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center">暂无数据</td></tr>';
        return;
    }
    
    tbody.innerHTML = leases.map(item => {
        // 适配真实API数据结构
        const customerName = item.customer?.name || item.customer_name || item.customer || '-';
        const phone = item.customer?.phone || item.phone || '-';
        const spaceNo = item.space?.space_no || item.space_no || item.space || '-';
        const plateNumber = item.plate_number || item.plate || '-';
        const startDate = item.start_date || item.start || '-';
        const endDate = item.end_date || item.end || '-';
        const remainingDays = item.remaining_days !== undefined ? item.remaining_days : (item.remaining || 0);
        const status = item.status || 'active';
        
        // 状态映射
        const statusMap = {
            'active': { text: '正常', class: 'tag-success' },
            'expiring': { text: '即将到期', class: 'tag-warning' },
            'expired': { text: '已到期', class: 'tag-error' },
            'terminated': { text: '已退租', class: 'tag-default' }
        };
        const statusInfo = statusMap[status] || statusMap['active'];
        
        return `
        <tr data-id="${item.id}">
            <td>${esc(customerName)}</td>
            <td>${esc(phone)}</td>
            <td>${esc(spaceNo)}</td>
            <td>${esc(plateNumber)}</td>
            <td>${esc(startDate)}</td>
            <td>${esc(endDate)}</td>
            <td style="${remainingDays < 7 ? 'color: #f5222d; font-weight: 600;' : ''}">${remainingDays}天</td>
            <td><span class="tag ${statusInfo.class}">${statusInfo.text}</span></td>
            <td class="actions">
                <button class="btn btn-sm btn-primary" onclick="editLease('${item.id}')" title="编辑">编辑</button>
                <button class="btn btn-sm btn-warning" onclick="renewLease('${item.id}')" title="续租">续租</button>
                <button class="btn btn-sm btn-danger" onclick="terminateLease('${item.id}')" title="退租">退租</button>
            </td>
        </tr>
    `}).join('');
}

// 模拟租赁数据
function getMockLeasesData() {
    return [
        { id: 1, customer: '张三', phone: '138****0001', space: 'A-001', plate: '辽 A · 12345', start: '2024-01-01', end: '2024-12-31', remaining: 350, status: 'active' },
        { id: 2, customer: '李四', phone: '139****0002', space: 'A-003', plate: '辽 A · 54321', start: '2023-06-01', end: '2024-06-30', remaining: 15, status: 'expiring' },
        { id: 3, customer: '王五', phone: '137****0003', space: 'B-001', plate: '辽 B · 67890', start: '2023-01-01', end: '2024-01-10', remaining: 0, status: 'expired' }
    ];
}

// 加载巡检记录数据
async function loadInspectionsData() {
    const tbody = document.getElementById('inspections-list');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="9" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        // 获取筛选参数
        const dateFilter = document.getElementById('inspection-date')?.value || '';
        const resultFilter = document.getElementById('inspection-result-filter')?.value || '';
        const searchKeyword = document.getElementById('inspection-search')?.value?.trim() || '';
        const pagination = state.pagination.inspections;
        
        // 构建请求参数
        const params = {
            page: pagination.page,
            pageSize: pagination.pageSize
        };
        if (dateFilter) params.date = dateFilter;
        if (resultFilter) params.result = resultFilter;
        if (searchKeyword) params.keyword = searchKeyword;
        
        // 调用真实API获取巡检记录数据
        const result = await api.get('/admin/inspections', params);
        
        if (api.isSuccess(result)) {
            state.dataCache.inspections = result.data?.list || [];
            const total = result.data?.pagination?.total || state.dataCache.inspections.length;
            renderInspectionsList(state.dataCache.inspections);
            updatePagination('inspections', pagination.page, pagination.pageSize, total);
        } else {
            Toast.show(result.message || '加载失败', 'error');
            tbody.innerHTML = '<tr><td colspan="9" class="text-center">加载失败</td></tr>';
        }
    } catch (error) {
        console.error('加载巡检记录失败:', error);
        Toast.show('加载失败，请检查网络连接', 'error');
        tbody.innerHTML = '<tr><td colspan="9" class="text-center">加载失败</td></tr>';
    }
}

// 渲染巡检记录列表
function renderInspectionsList(inspections) {
    const tbody = document.getElementById('inspections-list');
    if (!tbody) return;
    
    if (!inspections || inspections.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center">暂无数据</td></tr>';
        return;
    }
    
    tbody.innerHTML = inspections.map(item => {
        // 适配真实API数据结构（Inspection 模型顶层字段）
        const itemId = item.inspection_id || item.id;
        const spaceNo = item.space?.space_no || item.space_id || '-';
        const areaName = item.area || item.space?.area || '-';
        const plateNumber = item.plate_number || '-';
        const expectedPlate = item.expected_plate || '-';
        const isMismatch = item.is_mismatch || false;
        // inspector_name 为后端直接返回的顶层字段，不依赖嵌套 inspector 对象
        const inspectorName = item.inspector_name || '-';
        const createdAt = item.inspect_time || item.created_at || '-';
        let photoUrl = item.photo_url || '';
        
        // 检查是否是小程本地路径（浏览器无法访问）
        const isLocalPath = photoUrl && (
            photoUrl.startsWith('wxfile://') || 
            photoUrl.startsWith('http://tmp/') || 
            photoUrl.startsWith('file://')
        );
        
        // 生成照片缩略图HTML
        let photoHtml;
        if (photoUrl && !isLocalPath) {
            photoHtml = `
                <div class="inspection-photo-thumb" onclick="viewInspection('${itemId}')" title="点击查看详情">
                    <img src="${photoUrl}" 
                         alt="巡检照片" 
                         onerror="this.onerror=null; this.parentElement.innerHTML='<div class=\\'photo-placeholder\\'><i class=\\'fas fa-image\\'></i><span>加载失败</span></div>';"
                         loading="lazy">
                </div>
            `;
        } else if (isLocalPath) {
            photoHtml = `
                <div class="inspection-photo-thumb no-photo" onclick="viewInspection('${itemId}')" title="点击查看详情">
                    <div class="photo-placeholder">
                        <i class="fas fa-mobile-alt"></i>
                        <span>照片未同步</span>
                    </div>
                </div>
            `;
        } else {
            photoHtml = `
                <div class="inspection-photo-thumb no-photo" onclick="viewInspection('${itemId}')" title="点击查看详情">
                    <div class="photo-placeholder">
                        <i class="fas fa-camera-slash"></i>
                        <span>无照片</span>
                    </div>
                </div>
            `;
        }
        
        return `
        <tr data-id="${itemId}">
            <td>${esc(spaceNo)}</td>
            <td>${esc(areaName)}</td>
            <td class="photo-cell">${photoHtml}</td>
            <td>${esc(plateNumber)}</td>
            <td>${expectedPlate}</td>
            <td><span class="tag ${isMismatch ? 'tag-error' : 'tag-success'}">${isMismatch ? '错配' : '正常'}</span></td>
            <td>${esc(inspectorName)}</td>
            <td>${esc(createdAt)}</td>
            <td class="actions">
                <button class="btn btn-sm btn-primary" onclick="viewInspection('${itemId}')" title="查看详情">查看</button>
            </td>
        </tr>
    `}).join('');
}

// 模拟巡检记录数据
function getMockInspectionsData() {
    return [
        { 
            id: 1, 
            space: 'A-001', 
            area: 'A区', 
            plate: '辽 A · 12345', 
            expected: '辽 A · 12345', 
            result: 'normal', 
            inspector: '王巡检', 
            time: '2024-01-15 14:30',
            photo_url: 'https://images.unsplash.com/photo-1568605117036-5fe5e7bab0b7?w=800&h=600&fit=crop',
            location: 'A区入口第1个车位'
        },
        { 
            id: 2, 
            space: 'B-023', 
            area: 'B区', 
            plate: '辽 C · 11111', 
            expected: '辽 B · 67890', 
            result: 'mismatch', 
            inspector: '王巡检', 
            time: '2024-01-15 14:25',
            photo_url: 'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?w=800&h=600&fit=crop',
            location: 'B区23号车位',
            mismatch_reason: '车牌号与登记不符'
        },
        { 
            id: 3, 
            space: 'A-015', 
            area: 'A区', 
            plate: '辽 A · 54321', 
            expected: '辽 A · 54321', 
            result: 'normal', 
            inspector: '李巡检', 
            time: '2024-01-15 14:20',
            photo_url: '', // 无照片测试
            location: 'A区15号车位'
        }
    ];
}

// 加载异常记录数据（错配的巡检记录）
async function loadReportsData() {
    const tbody = document.getElementById('reports-list');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="7" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        // 获取筛选参数
        const searchKeyword = document.getElementById('report-search')?.value?.trim() || '';
        const startDate = document.getElementById('report-start-date')?.value || '';
        const endDate = document.getElementById('report-end-date')?.value || '';
        const pagination = state.pagination.reports;
        
        // 构建请求参数 - 查询异常上报记录（Report 模型）
        const params = {
            page: pagination.page,
            pageSize: pagination.pageSize,
        };
        
        if (startDate) {
            params.start_date = startDate;
        }
        
        if (endDate) {
            params.end_date = endDate;
        }
        
        if (searchKeyword) params.keyword = searchKeyword;
        
        
        // 调用异常上报API（不是巡检记录API）
        const startTime = Date.now();
        const result = await reportAdminApi.getList(params);
        const duration = Date.now() - startTime;
        
        
        if (api.isSuccess(result)) {
            state.dataCache.reports = result.data?.list || [];
            const total = result.data?.pagination?.total || state.dataCache.reports.length;
            renderReportsList(state.dataCache.reports);
            updatePagination('reports', pagination.page, pagination.pageSize, total);
        } else {
            Toast.show(result.message || '加载失败', 'error');
            tbody.innerHTML = '<tr><td colspan="7" class="text-center">加载失败</td></tr>';
        }
    } catch (error) {
        console.error('加载异常记录失败:', error);
        Toast.show('加载失败，请检查网络连接', 'error');
        tbody.innerHTML = '<tr><td colspan="7" class="text-center">加载失败</td></tr>';
    }
}

// 渲染异常记录列表（错配记录）
function renderReportsList(reports) {
    const tbody = document.getElementById('reports-list');
    if (!tbody) return;
    
    if (!reports || reports.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center">暂无错配记录</td></tr>';
        return;
    }
    
    tbody.innerHTML = reports.map(item => {
        // Report 模型字段：report_id / space_id / registered_plate / plate_number / inspector_name / inspect_time / created_at
        const spaceNo = item.space_id || '-';
        const registeredPlate = item.registered_plate || '-';  // 登记车牌号（从有效租赁合同获取）
        const actualPlate = item.plate_number || '-';  // 实际车牌号
        const inspectorName = item.inspector_name || '-';
        const createdAt = item.inspect_time || item.created_at || '-';
        const reportId = item.report_id || item.id;
        
        return `
        <tr data-id="${reportId}">
            <td>${esc(spaceNo)}</td>
            <td><span class="tag tag-error">错配</span></td>
            <td>${esc(registeredPlate)}</td>
            <td>${esc(actualPlate)}</td>
            <td>${esc(inspectorName)}</td>
            <td>${esc(createdAt)}</td>
            <td class="actions">
                <button class="btn btn-sm btn-default" onclick="viewReport('${reportId}')" title="查看">查看</button>
                <button class="btn btn-sm btn-primary" onclick="handleReport('${reportId}')" title="处理">处理</button>
            </td>
        </tr>
    `}).join('');
}

// 模拟异常上报数据
function getMockReportsData() {
    return [
        { id: 1, space: 'A-015', type: 'facility_damage', desc: '车位锁损坏，无法正常升降', inspector: '王巡检', time: '2024-01-15 10:00', status: 'pending' },
        { id: 2, space: 'C-008', type: 'illegal_parking', desc: '非租户车辆停放，车牌号辽D12345', inspector: '李巡检', time: '2024-01-15 09:30', status: 'processing' },
        { id: 3, space: 'B-012', type: 'other', desc: '车位地面有油污，需要清洁', inspector: '王巡检', time: '2024-01-14 16:00', status: 'resolved' }
    ];
}

// 加载客户数据
async function loadCustomersData() {
    const tbody = document.getElementById('customers-list');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="6" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        // 获取搜索参数
        const searchKeyword = document.getElementById('customer-search')?.value?.trim() || '';
        const pagination = state.pagination.customers;
        
        // 构建请求参数
        const params = {
            page: pagination.page,
            pageSize: pagination.pageSize
        };
        if (searchKeyword) params.keyword = searchKeyword;
        
        // 调用真实API获取客户数据
        const result = await api.get('/admin/customers', params);
        
        if (api.isSuccess(result)) {
            state.dataCache.customers = result.data?.list || [];
            const total = result.data?.pagination?.total || state.dataCache.customers.length;
            renderCustomersList(state.dataCache.customers);
            updatePagination('customers', pagination.page, pagination.pageSize, total);
        } else {
            Toast.show(result.message || '加载失败', 'error');
            tbody.innerHTML = '<tr><td colspan="6" class="text-center">加载失败</td></tr>';
        }
    } catch (error) {
        console.error('加载客户数据失败:', error);
        Toast.show('加载失败，请检查网络连接', 'error');
        tbody.innerHTML = '<tr><td colspan="6" class="text-center">加载失败</td></tr>';
    }
}

// 渲染客户列表
function renderCustomersList(customers) {
    const tbody = document.getElementById('customers-list');
    if (!tbody) return;
    
    if (!customers || customers.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center">暂无数据</td></tr>';
        return;
    }
    
    tbody.innerHTML = customers.map(item => {
        // 适配真实API数据结构
        const name = item.name || '-';
        const phone = item.phone || '-';
        const plates = item.plate_numbers?.join(', ') || item.plates || '-';
        const spaces = item.spaces?.map(s => s.space_no || s).join(', ') || item.spaces || '-';
        const createdAt = item.created_at || item.time || '-';
        
        return `
        <tr data-id="${item.id}">
            <td><a href="#" onclick="viewCustomer('${item.id}'); return false;" style="color: #1890ff; text-decoration: none;">${name}</a></td>
            <td>${esc(phone)}</td>
            <td>${plates}</td>
            <td>${spaces}</td>
            <td>${esc(createdAt)}</td>
            <td class="actions">
                <button class="btn btn-sm btn-primary" onclick="editCustomer('${item.id}')" title="编辑">编辑</button>
                <button class="btn btn-sm btn-default" onclick="viewCustomer('${item.id}')" title="查看">查看</button>
                <button class="btn btn-sm btn-warning" onclick="resetCustomerPassword('${item.id}', '${esc(item.name || '')}')" title="重置密码">重置密码</button>
            </td>
        </tr>
    `}).join('');
}

// 模拟客户数据
function getMockCustomersData() {
    return [
        { id: 1, name: '张三', phone: '138****0001', plates: '辽 A · 12345', spaces: 'A-001', time: '2024-01-01' },
        { id: 2, name: '李四', phone: '139****0002', plates: '辽 A · 54321', spaces: 'A-003', time: '2023-06-01' },
        { id: 3, name: '王五', phone: '137****0003', plates: '辽 B · 67890', spaces: 'B-001', time: '2023-01-01' }
    ];
}

// 加载巡检员数据
async function loadInspectorsData() {
    const tbody = document.getElementById('inspectors-list');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="7" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    
    try {
        // 获取搜索参数
        const searchKeyword = document.getElementById('inspector-search')?.value?.trim() || '';
        const pagination = state.pagination.inspectors;
        
        // 构建请求参数
        const params = {
            page: pagination.page,
            pageSize: pagination.pageSize
        };
        if (searchKeyword) params.keyword = searchKeyword;
        
        // 调用真实API获取巡检员数据
        const result = await api.get('/admin/inspectors', params);
        
        if (api.isSuccess(result)) {
            state.dataCache.inspectors = result.data?.list || [];
            const total = result.data?.pagination?.total || state.dataCache.inspectors.length;
            renderInspectorsList(state.dataCache.inspectors);
            updatePagination('inspectors', pagination.page, pagination.pageSize, total);
        } else {
            Toast.show(result.message || '加载失败', 'error');
            tbody.innerHTML = '<tr><td colspan="7" class="text-center">加载失败</td></tr>';
        }
    } catch (error) {
        console.error('加载巡检员数据失败:', error);
        Toast.show('加载失败，请检查网络连接', 'error');
        tbody.innerHTML = '<tr><td colspan="7" class="text-center">加载失败</td></tr>';
    }
}

// 渲染巡检员列表
function renderInspectorsList(inspectors) {
    const tbody = document.getElementById('inspectors-list');
    if (!tbody) return;
    
    if (!inspectors || inspectors.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center">暂无数据</td></tr>';
        return;
    }
    
    tbody.innerHTML = inspectors.map(item => {
        // 适配真实API数据结构
        const name = item.name || '-';
        const phone = item.phone || '-';
        const employeeNo = item.employee_no || item.no || '-';
        const role = item.role === 'admin' ? '管理员' : '巡检员';
        const status = item.status || 'active';
        const todayCount = item.today_inspections || item.today || 0;
        
        return `
        <tr data-id="${item.id}">
            <td>${esc(name)}</td>
            <td>${esc(phone)}</td>
            <td>${employeeNo}</td>
            <td>${role}</td>
            <td><span class="tag ${status === 'active' ? 'tag-success' : 'tag-default'}">${status === 'active' ? '在职' : '离职'}</span></td>
            <td>${todayCount}</td>
            <td class="actions">
                <button class="btn btn-sm btn-primary" onclick="editInspector('${item.id}')" title="编辑">编辑</button>
                <button class="btn btn-sm btn-warning" onclick="resetInspectorPassword('${item.id}')" title="重置密码">重置密码</button>
                <button class="btn btn-sm btn-danger" onclick="deleteInspector('${item.id}')" title="删除">删除</button>
            </td>
        </tr>
    `}).join('');
}

// 模拟巡检员数据
function getMockInspectorsData() {
    return [
        { id: 1, name: '王巡检', phone: '138****1001', no: 'INS001', role: 'inspector', status: 'active', today: 25 },
        { id: 2, name: '李巡检', phone: '139****1002', no: 'INS002', role: 'inspector', status: 'active', today: 20 },
        { id: 3, name: '张巡检', phone: '137****1003', no: 'INS003', role: 'inspector', status: 'inactive', today: 0 }
    ];
}

// 更新分页
function updatePagination(type, currentPage, pageSize, total) {
    state.pagination[type] = { page: currentPage, pageSize, total };
    
    const totalPages = Math.ceil(total / pageSize);
    const container = document.getElementById(`${type}-pagination`);
    if (!container) return;
    
    container.innerHTML = Pagination.render(currentPage, totalPages, total, (page) => {
        state.pagination[type].page = page;
        // 重新加载数据
        const loadFn = {
            areas: loadAreasData,
            spaces: loadSpacesData,
            leases: loadLeasesData,
            inspections: loadInspectionsData,
            reports: loadReportsData,
            customers: loadCustomersData,
            inspectors: loadInspectorsData
        };
        if (loadFn[type]) {
            loadFn[type]();
        }
    });
}

// ==================== 闲置申报 ====================

async function loadLeaveRequestsData() {
    const tbody = document.getElementById('leave-requests-list');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="11" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    const status = document.getElementById('leave-status-filter')?.value || '';
    const reporterType = document.getElementById('leave-reporter-filter')?.value || '';
    try {
        const qs = [];
        if (status) qs.push('status=' + encodeURIComponent(status));
        if (reporterType) qs.push('reporter_type=' + encodeURIComponent(reporterType));
        const url = '/admin/leave-requests' + (qs.length ? '?' + qs.join('&') : '');
        const result = await api.get(url);
        if (!api.isSuccess(result)) { tbody.innerHTML = '<tr><td colspan="11" class="text-center">加载失败</td></tr>'; return; }
        const list = result.data || [];
        if (list.length === 0) { tbody.innerHTML = '<tr><td colspan="11" class="text-center">暂无数据</td></tr>'; return; }
        const statusText = { pending: '待审批', approved: '已批准', rejected: '已驳回', cancelled: '已撤销' };
        const statusClass = { pending: 'tag-warning', approved: 'tag-success', rejected: 'tag-error', cancelled: 'tag-default' };
        tbody.innerHTML = list.map(r => `
            <tr>
                <td>${esc(r.request_id)}</td>
                <td><span class="tag ${r.reporter_type === 'inspector' ? 'tag-info' : r.reporter_type === 'system' ? 'tag-warning' : 'tag-default'}">${esc(r.reporter_type_text || r.reporter_type || '-')}</span></td>
                <td>${esc(r.reporter_name || '-')}</td>
                <td>${esc(r.customer?.name || r.customer_id)}<br><small>${esc(r.customer?.phone || '')}</small></td>
                <td>${esc(r.space_id)}</td>
                <td>${esc(formatDate(r.start_date))}</td>
                <td>${esc(formatDate(r.end_date))}</td>
                <td>${esc(r.evidence || r.reason || '-')}</td>
                <td><span class="tag ${statusClass[r.status] || ''}">${statusText[r.status] || r.status}</span></td>
                <td>${esc(r.review_note || '-')}</td>
                <td>${r.status === 'pending' ? `
                    <button class="btn btn-sm btn-success" onclick="approveLeaveRequest('${r.request_id}')">批准</button>
                    <button class="btn btn-sm btn-danger" onclick="rejectLeaveRequest('${r.request_id}')">驳回</button>
                ` : '-'}</td>
            </tr>
        `).join('');
    } catch (e) { console.error('加载闲置申报失败', e); tbody.innerHTML = '<tr><td colspan="11" class="text-center">加载失败</td></tr>'; }
}

function approveLeaveRequest(id) {
    const note = prompt('审批备注（可空）：', '同意');
    if (note === null) return;
    // P1-2/B-14: 授权车牌必填（空车牌等于任意车牌免检免扣费，已禁止）
    const platesInput = prompt('授权车牌号（必填，多个用逗号分隔）：', '');
    if (platesInput === null) return;
    const plates = (platesInput || '').split(',').map(p => p.trim()).filter(Boolean);
    if (!plates.length) {
        Toast.show('必须填写授权车牌号', 'error');
        return;
    }
    const payload = { review_note: note, plate_numbers: plates };
    api.post(`/admin/leave-requests/${id}/approve`, payload)
        .then(r => { if (api.isSuccess(r)) { Toast.show('已批准，已生成临时出租窗口', 'success'); loadLeaveRequestsData(); } else { Toast.show(r.message || '操作失败', 'error'); } })
        .catch(e => { console.error(e); Toast.show('操作失败', 'error'); });
}

function rejectLeaveRequest(id) {
    const note = prompt('驳回原因：', '');
    if (!note) return;
    api.post(`/admin/leave-requests/${id}/reject`, { review_note: note })
        .then(r => { if (api.isSuccess(r)) { Toast.show('已驳回', 'success'); loadLeaveRequestsData(); } else { Toast.show(r.message || '操作失败', 'error'); } })
        .catch(e => { console.error(e); Toast.show('操作失败', 'error'); });
}

// ==================== 临时出租 ====================

async function loadTemporaryRentalsData() {
    const tbody = document.getElementById('temporary-rentals-list');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="9" class="text-center"><i class="fas fa-spinner fa-spin"></i> 加载中...</td></tr>';
    try {
        const result = await api.get('/admin/temporary-rentals');
        if (!api.isSuccess(result)) { tbody.innerHTML = '<tr><td colspan="9" class="text-center">加载失败</td></tr>'; return; }
        const list = result.data || [];
        if (list.length === 0) { tbody.innerHTML = '<tr><td colspan="9" class="text-center">暂无数据</td></tr>'; return; }
        const statusText = { active: '进行中', cancelled: '已取消' };
        const statusClass = { active: 'tag-success', cancelled: 'tag-default' };
        tbody.innerHTML = list.map(r => {
            const plates = Array.isArray(r.plate_numbers) ? r.plate_numbers.join(', ') : (r.plate_numbers || '-');
            return `
            <tr>
                <td>${esc(r.rental_id)}</td>
                <td>${esc(r.space_id)}</td>
                <td>${esc(formatDate(r.start_date))} ~ ${esc(formatDate(r.end_date))}</td>
                <td>${esc(plates)}</td>
                <td>${esc(r.temp_customer_name || '-')}</td>
                <td>${esc(r.temp_customer_phone || '-')}</td>
                <td><span class="tag ${statusClass[r.status] || ''}">${statusText[r.status] || r.status}</span></td>
                <td>${esc(r.remark || '-')}</td>
                <td>${r.status === 'active' ? `<button class="btn btn-sm btn-danger" onclick="cancelRental('${r.rental_id}')">取消</button>` : '-'}</td>
            </tr>
        `;}).join('');
    } catch (e) { console.error('加载临时出租失败', e); tbody.innerHTML = '<tr><td colspan="9" class="text-center">加载失败</td></tr>'; }
}

function cancelRental(id) {
    Confirm.show('确定要取消这个临时出租窗口吗？', async () => {
        const r = await api.post(`/admin/temporary-rentals/${id}/cancel`);
        if (api.isSuccess(r)) { Toast.show('已取消', 'success'); loadTemporaryRentalsData(); }
        else { Toast.show(r.message || '取消失败', 'error'); }
    });
}

function showCreateRentalModal() {
    const content = `
        <div class="form-group">
            <label>车位编号 *</label>
            <input type="text" id="rental-space-id" placeholder="如 A-001" class="form-input">
        </div>
        <div class="form-row">
            <div class="form-group">
                <label>开始日期 *</label>
                <input type="date" id="rental-start" class="form-input">
            </div>
            <div class="form-group">
                <label>结束日期 *</label>
                <input type="date" id="rental-end" class="form-input">
            </div>
        </div>
        <div class="form-group">
            <label>授权车牌（多个用逗号分隔）</label>
            <input type="text" id="rental-plates" placeholder="如 辽A12345, 辽B67890（留空表示任意车牌）" class="form-input">
        </div>
        <div class="form-row">
            <div class="form-group">
                <label>临时租客姓名</label>
                <input type="text" id="rental-name" class="form-input">
            </div>
            <div class="form-group">
                <label>临时租客电话</label>
                <input type="text" id="rental-phone" class="form-input">
            </div>
        </div>
        <div class="form-group">
            <label>备注</label>
            <textarea id="rental-remark" class="form-input" rows="2"></textarea>
        </div>
    `;
    Modal.show('新建临时出租', content, {
        confirmText: '创建',
        onConfirm: async () => {
            const space_id = document.getElementById('rental-space-id').value.trim();
            const start_date = document.getElementById('rental-start').value;
            const end_date = document.getElementById('rental-end').value;
            const plates = document.getElementById('rental-plates').value.trim();
            const temp_customer_name = document.getElementById('rental-name').value.trim();
            const temp_customer_phone = document.getElementById('rental-phone').value.trim();
            const remark = document.getElementById('rental-remark').value.trim();
            if (!space_id || !start_date || !end_date) { Toast.show('请填写车位和日期', 'error'); return false; }
            const body = { space_id, start_date, end_date, remark };
            if (plates) body.plate_numbers = plates.split(/[,,]?\s*/).filter(s => s);
            if (temp_customer_name) body.temp_customer_name = temp_customer_name;
            if (temp_customer_phone) body.temp_customer_phone = temp_customer_phone;
            const r = await api.post('/admin/temporary-rentals', body);
            if (api.isSuccess(r)) { Toast.show('创建成功', 'success'); loadTemporaryRentalsData(); }
            else { Toast.show(r.message || '创建失败', 'error'); }
        }
    });
}

// ==================== 搜索和筛选函数 ====================

function searchSpaces() {
    loadSpacesData();
}

function filterSpaces() {
    loadSpacesData();
}

function searchLeases() {
    loadLeasesData();
}

function filterLeases() {
    loadLeasesData();
}

function searchInspections() {
    loadInspectionsData();
}

function filterInspections() {
    loadInspectionsData();
}

function searchReports() {
    loadReportsData();
}

function filterReports() {
    loadReportsData();
}

function searchCustomers() {
    loadCustomersData();
}

function searchInspectors() {
    loadInspectorsData();
}

// ==================== Modal 表单函数 ====================

// 显示添加区域模态框
function showAddAreaModal() {
    const content = `
        <div class="form-group">
            <label>区域名称 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="area-name" placeholder="如：A区">
            <div class="form-error" id="area-name-error"></div>
        </div>
    `;
    
    Modal.show('添加区域', content, {
        confirmText: '保存',
        onConfirm: async () => {
            // 表单验证
            const name = document.getElementById('area-name').value.trim();
            
            let hasError = false;
            
            if (!name) {
                document.getElementById('area-name-error').textContent = '请输入区域名称';
                hasError = true;
            } else {
                document.getElementById('area-name-error').textContent = '';
            }
            
            if (hasError) return;
            
            // 使用区域名称作为code（保持兼容性）
            const code = name;
            
            try {
                // 调用API保存数据
                const result = await spaceAdminApi.createArea?.({ code, name });

                if (result && api.isSuccess(result)) {
                    Toast.show('区域添加成功', 'success');
                    loadAreasData();
                } else {
                    Toast.show((result && result.message) || '添加失败', 'error');
                }
            } catch (error) {
                console.error('添加区域失败:', error);
                Toast.show(error.message || '区域添加失败', 'error');
            }
        }
    });
}

// 显示编辑区域模态框
function showEditAreaModal(areaId) {
    const area = state.dataCache.areas.find(a => a.id == areaId);
    if (!area) {
        Toast.show('区域不存在', 'error');
        return;
    }
    
    const content = `
        <div class="form-group">
            <label>区域名称 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="area-name" value="${area.name || ''}" placeholder="如：A区">
            <div class="form-error" id="area-name-error"></div>
        </div>
    `;
    
    Modal.show('编辑区域', content, {
        confirmText: '保存',
        onConfirm: async () => {
            const name = document.getElementById('area-name').value.trim();
            
            let hasError = false;
            
            if (!name) {
                document.getElementById('area-name-error').textContent = '请输入区域名称';
                hasError = true;
            } else {
                document.getElementById('area-name-error').textContent = '';
            }
            
            if (hasError) return;
            
            // 使用区域名称作为code（保持兼容性）
            const code = name;
            
            try {
                const result = await spaceAdminApi.updateArea?.(areaId, { code, name });

                if (result && api.isSuccess(result)) {
                    Toast.show('区域更新成功', 'success');
                    loadAreasData();
                } else {
                    Toast.show((result && result.message) || '更新失败', 'error');
                }
            } catch (error) {
                console.error('更新区域失败:', error);
                Toast.show(error.message || '区域更新失败', 'error');
            }
        }
    });
}

// 显示添加车位模态框
function showAddSpaceModal() {
    const content = `
        <div class="form-group">
            <label>区域 <span style="color: #f5222d;">*</span></label>
            <select id="space-area">
                <option value="">请选择</option>
                <option value="A">A区</option>
                <option value="B">B区</option>
                <option value="C">C区</option>
            </select>
            <div class="form-error" id="space-area-error"></div>
        </div>
        <div class="form-group">
            <label>车位编号 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="space-no" placeholder="如：A-001">
            <div class="form-error" id="space-no-error"></div>
        </div>
    `;
    
    Modal.show('添加车位', content, {
        confirmText: '保存',
        onConfirm: () => {
            // 表单验证
            const area = document.getElementById('space-area').value;
            const no = document.getElementById('space-no').value.trim();
            
            let hasError = false;
            
            if (!area) {
                document.getElementById('space-area-error').textContent = '请选择区域';
                hasError = true;
            } else {
                document.getElementById('space-area-error').textContent = '';
            }
            
            if (!no) {
                document.getElementById('space-no-error').textContent = '请输入车位编号';
                hasError = true;
            } else {
                document.getElementById('space-no-error').textContent = '';
            }
            
            if (hasError) return;
            
            // 保存数据
            Toast.show('车位添加成功', 'success');
            loadSpacesData();
        }
    });
}

// 显示添加租赁模态框
function showAddLeaseModal() {
    const today = new Date().toISOString().split('T')[0];
    
    // 获取区域数据
    let areas = state.dataCache.areas || [];
    if (areas.length === 0) {
        areas = getMockAreasData();
    }
    
    const content = `
        <div class="form-row">
            <div class="form-group">
                <label>客户姓名 <span style="color: #f5222d;">*</span></label>
                <input type="text" id="lease-customer" placeholder="请输入客户姓名">
                <div class="form-error" id="lease-customer-error"></div>
            </div>
            <div class="form-group">
                <label>手机号 <span style="color: #f5222d;">*</span></label>
                <input type="text" id="lease-phone" placeholder="请输入手机号">
                <div class="form-error" id="lease-phone-error"></div>
            </div>
        </div>
        
        <!-- 租赁时间选择（优先） -->
        <div class="form-row" style="background: #f0f7ff; padding: 16px; border-radius: 8px; margin-bottom: 20px;">
            <div class="form-group" style="margin-bottom: 0;">
                <label style="color: #1890ff;">开始日期 <span style="color: #f5222d;">*</span></label>
                <input type="date" id="lease-start" value="${esc(today)}" onchange="onLeaseDateChange()">
                <div class="form-error" id="lease-start-error"></div>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
                <label style="color: #1890ff;">结束日期 <span style="color: #f5222d;">*</span></label>
                <input type="date" id="lease-end" onchange="onLeaseDateChange()">
                <div class="form-error" id="lease-end-error"></div>
            </div>
            <div class="form-group" style="display: flex; align-items: flex-end; margin-bottom: 0;">
                <div style="text-align: center; padding: 8px 12px;">
                    <div style="color: #1890ff; font-size: 12px;">签约天数</div>
                    <div id="lease-days-display" style="font-size: 18px; font-weight: 600; color: #1890ff;">-</div>
                </div>
                <button type="button" class="btn btn-primary" id="btn-query-spaces" onclick="queryAndRenderSpaces()" disabled style="width: 100%;">
                    <i class="fas fa-search"></i> 查询可用车位
                </button>
            </div>
        </div>

        <!-- 合同金额（签约 N 天使用额度的总价） -->
        <div class="form-row">
            <div class="form-group">
                <label>合同金额（元，可选）</label>
                <input type="number" id="lease-total-amount" placeholder="如 1800" min="0" step="0.01" class="form-input">
                <div class="form-tip" style="color: #999; font-size: 12px;">签约 N 天使用额度可跨不连续日期使用，到期以"使用天数用尽"为准</div>
            </div>
        </div>
        
        <!-- 车位选择区域（初始隐藏，查询后显示） -->
        <div class="form-group" id="space-selection-section" style="display: none;">
            <label>选择车位 <span style="color: #f5222d;">*</span></label>
            <div class="space-selector" id="space-selector">
                <div class="area-filter" id="area-filter">
                    <button type="button" class="area-filter-btn active" data-area="all">全部</button>
                    ${areas.map(area => `<button type="button" class="area-filter-btn" data-area="${area.name || area.code}">${area.name || area.code}</button>`).join('')}
                </div>
                <div id="spaces-container">
                    <div style="text-align: center; padding: 40px; color: #999;">
                        <i class="fas fa-calendar-alt" style="font-size: 48px; margin-bottom: 16px; display: block;"></i>
                        请先选择租赁时间并点击"查询可用车位"
                    </div>
                </div>
            </div>
            <div class="selected-spaces-display" id="selected-spaces-display"></div>
            <div class="form-error" id="lease-space-error"></div>
        </div>
        
        <!-- 多车牌号输入 -->
        <div class="form-group">
            <label>车牌号 <span style="color: #f5222d;">*</span></label>
            <div class="plate-input-container" id="plate-input-container">
                <div id="plate-inputs">
                    <div class="plate-input-row">
                        <input type="text" class="plate-input" placeholder="如：辽A12345" maxlength="8">
                    </div>
                </div>
                <button type="button" class="btn-add-plate" onclick="addPlateInput()">
                    <i class="fas fa-plus"></i> 添加车牌
                </button>
                <div class="plate-batch-import">
                    <label style="font-size: 12px; color: var(--text-muted); margin-bottom: 6px; display: block;">批量导入（每行一个车牌号）</label>
                    <textarea id="batch-plates" placeholder="辽A12345&#10;辽B67890" onblur="importBatchPlates()"></textarea>
                </div>
            </div>
            <div class="form-error" id="lease-plate-error"></div>
        </div>
        
        <div class="form-row" style="display: none;">
            <div class="form-group">
                <label>开始日期 <span style="color: #f5222d;">*</span></label>
                <input type="date" id="lease-start" value="${esc(today)}">
                <div class="form-error" id="lease-start-error"></div>
            </div>
            <div class="form-group">
                <label>结束日期 <span style="color: #f5222d;">*</span></label>
                <input type="date" id="lease-end">
                <div class="form-error" id="lease-end-error"></div>
            </div>
        </div>
    `;
    
    Modal.show('新增租赁', content, {
        confirmText: '保存',
        onConfirm: async () => {
            // 表单验证
            const customer = document.getElementById('lease-customer').value.trim();
            const phone = document.getElementById('lease-phone').value.trim();
            const start = document.getElementById('lease-start').value;
            const end = document.getElementById('lease-end').value;
            
            // 获取选中的车位
            const selectedSpaces = window.selectedLeaseSpaces || [];
            
            // 获取车牌号
            const plateInputs = document.querySelectorAll('.plate-input');
            const plates = Array.from(plateInputs)
                .map(input => input.value.trim().toUpperCase())
                .filter(plate => plate);
            
            let hasError = false;
            
            if (!customer) {
                document.getElementById('lease-customer-error').textContent = '请输入客户姓名';
                hasError = true;
            } else {
                document.getElementById('lease-customer-error').textContent = '';
            }
            
            if (!phone) {
                document.getElementById('lease-phone-error').textContent = '请输入手机号';
                hasError = true;
            } else {
                document.getElementById('lease-phone-error').textContent = '';
            }
            
            if (selectedSpaces.length === 0) {
                document.getElementById('lease-space-error').textContent = '请至少选择一个车位';
                hasError = true;
            } else {
                document.getElementById('lease-space-error').textContent = '';
            }
            
            if (plates.length === 0) {
                document.getElementById('lease-plate-error').textContent = '请至少输入一个车牌号';
                hasError = true;
            } else {
                document.getElementById('lease-plate-error').textContent = '';
            }
            
            if (!start) {
                document.getElementById('lease-start-error').textContent = '请选择开始日期';
                hasError = true;
            } else {
                document.getElementById('lease-start-error').textContent = '';
            }
            
            if (!end) {
                document.getElementById('lease-end-error').textContent = '请选择结束日期';
                hasError = true;
            } else {
                document.getElementById('lease-end-error').textContent = '';
            }
            
            if (hasError) return;
            
            try {
                const amount = document.getElementById('lease-total-amount')?.value;
                const body = {
                    customer_name: customer,
                    phone: phone,
                    space_ids: selectedSpaces.map(s => s.id),
                    plate_numbers: plates,
                    lease_start_date: start,
                    lease_end_date: end
                };
                if (amount && Number(amount) > 0) body.total_amount = Number(amount);
                const result = await api.post('/admin/leases', body);

                if (api.isSuccess(result)) {
                    Toast.show('租赁创建成功', 'success');
                    loadLeasesData();
                } else {
                    Toast.show(result.message || '创建失败', 'error');
                }
            } catch (error) {
                console.error('创建租赁失败:', error);
                Toast.show('创建失败，请检查网络连接', 'error');
            }
        }
    });
    
    // 初始化选中车位数组
    window.selectedLeaseSpaces = [];
    
    // 绑定区域筛选事件
    setTimeout(() => {
        bindAreaFilterEvents();
    }, 0);
}

// 租赁日期变更处理
function onLeaseDateChange() {
    const startDate = document.getElementById('lease-start').value;
    const endDate = document.getElementById('lease-end').value;
    const btnQuery = document.getElementById('btn-query-spaces');
    const daysDisplay = document.getElementById('lease-days-display');

    if (startDate && endDate) {
        // 验证日期范围
        if (startDate > endDate) {
            Toast.show('开始日期不能晚于结束日期', 'error');
            btnQuery.disabled = true;
            if (daysDisplay) daysDisplay.textContent = '';
            return;
        }
        // 计算并显示天数（按天计：跨日期天数 = end - start + 1，与合同总天数同口径）
        const d1 = new Date(startDate), d2 = new Date(endDate);
        const days = Math.round((d2 - d1) / 86400000) + 1;
        if (daysDisplay) daysDisplay.textContent = days + ' 天';
        btnQuery.disabled = false;
        btnQuery.innerHTML = '<i class="fas fa-search"></i> 查询可用车位';
    } else {
        btnQuery.disabled = true;
        if (daysDisplay) daysDisplay.textContent = '';
    }
}

// 查询并渲染车位
async function queryAndRenderSpaces() {
    const startDate = document.getElementById('lease-start').value;
    const endDate = document.getElementById('lease-end').value;
    
    if (!startDate || !endDate) {
        Toast.show('请先选择租赁时间范围', 'error');
        return;
    }
    
    const btnQuery = document.getElementById('btn-query-spaces');
    btnQuery.disabled = true;
    btnQuery.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 查询中...';
    
    try {
        // 查询车位可用状态
        const spaces = await querySpacesAvailability(startDate, endDate);
        
        // 按区域分组
        let areas = state.dataCache.areas || [];
        if (areas.length === 0) {
            areas = getMockAreasData();
        }
        const spacesByArea = {};
        
        // 初始化所有区域
        areas.forEach(area => {
            const areaName = area.name || area.code;
            spacesByArea[areaName] = [];
        });
        
        // 分配车位到各区域
        spaces.forEach(space => {
            const areaName = space.area || '未知区域';
            if (!spacesByArea[areaName]) {
                spacesByArea[areaName] = [];
            }
            spacesByArea[areaName].push(space);
        });
        
        // 生成HTML
        const spacesHtml = Object.entries(spacesByArea)
            .filter(([_, areaSpaces]) => areaSpaces.length > 0)
            .map(([areaName, areaSpaces]) => {
                return `
                    <div class="area-group" data-area="${areaName}">
                        <div class="area-group-title">${esc(areaName)} (${areaSpaces.length}个车位)</div>
                        <div class="space-grid">
                            ${areaSpaces.map(space => {
                                const spaceId = space.space_id || space.id;
                                const spaceNo = space.space_no || space.number;
                                const status = space.availabilityStatus; // available, occupied, conflict
                                const conflictInfo = space.conflictInfo;
                                
                                let statusClass = '';
                                let statusText = '';
                                let clickAction = '';
                                let tooltip = '';
                                
                                if (status === 'available') {
                                    statusClass = '';
                                    statusText = '可租赁';
                                    clickAction = `toggleSpaceSelection(this, '${spaceId}', '${esc(spaceNo)}')`;
                                } else if (status === 'self') {
                                    statusClass = 'self-occupied';
                                    statusText = '本租约在用';
                                    clickAction = `toggleSpaceSelection(this, '${spaceId}', '${esc(spaceNo)}')`;
                                    tooltip = `title="本租约当前占用，可继续保留"`;
                                } else if (status === 'occupied') {
                                    statusClass = 'occupied';
                                    statusText = '不可用';
                                    tooltip = `title="${conflictInfo ? '租赁给：' + esc(conflictInfo.customer) : '已占用'}\n时间：${conflictInfo ? esc(conflictInfo.startDate) + ' 至 ' + esc(conflictInfo.endDate) : ''}"`;
                                } else if (status === 'conflict') {
                                    statusClass = 'occupied';
                                    statusText = '不可用';
                                    tooltip = `title="${conflictInfo ? '租赁给：' + esc(conflictInfo.customer) : '时间冲突'}\n时间：${conflictInfo ? esc(conflictInfo.startDate) + ' 至 ' + esc(conflictInfo.endDate) : ''}"`;
                                }
                                
                                return `
                                    <div class="space-item ${statusClass}" 
                                         data-space-id="${spaceId}" 
                                         data-space-no="${esc(spaceNo)}"
                                         ${tooltip}
                                         onclick="${clickAction}">
                                        <div class="space-no">${esc(spaceNo)}</div>
                                        <div class="space-status" style="${status === 'conflict' ? 'color: #faad14;' : ''}">${esc(statusText)}</div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;
            }).join('');
        
        // 更新DOM
        const container = document.getElementById('spaces-container');
        if (container) {
            container.innerHTML = spacesHtml || '<div style="text-align: center; padding: 40px; color: #999;">暂无可用车位</div>';
        }
        
        // 显示车位选择区域
        const section = document.getElementById('space-selection-section');
        if (section) {
            section.style.display = 'block';
        }
        
        // 重新绑定筛选事件
        bindAreaFilterEvents();
        
        Toast.show('车位状态查询完成', 'success');
        
    } catch (error) {
        console.error('查询车位失败:', error);
        Toast.show('查询车位失败，请稍后重试', 'error');
    } finally {
        btnQuery.disabled = false;
        btnQuery.innerHTML = '<i class="fas fa-search"></i> 查询可用车位';
    }
}

// 切换车位选择
function toggleSpaceSelection(element, spaceId, spaceNo) {
    if (!window.selectedLeaseSpaces) {
        window.selectedLeaseSpaces = [];
    }
    
    const index = window.selectedLeaseSpaces.findIndex(s => s.id === spaceId);
    
    if (index > -1) {
        // 取消选择
        window.selectedLeaseSpaces.splice(index, 1);
        element.classList.remove('selected');
    } else {
        // 添加选择
        window.selectedLeaseSpaces.push({ id: spaceId, no: spaceNo });
        element.classList.add('selected');
    }
    
    // 更新已选车位显示
    updateSelectedSpacesDisplay();
}

// 更新已选车位显示
function updateSelectedSpacesDisplay() {
    const display = document.getElementById('selected-spaces-display');
    if (!display) return;
    
    if (window.selectedLeaseSpaces.length === 0) {
        display.innerHTML = '';
        return;
    }
    
    display.innerHTML = window.selectedLeaseSpaces.map(space => `
        <span class="selected-space-tag">
            ${space.no}
            <i class="fas fa-times remove-btn" onclick="removeSelectedSpace('${space.id}')"></i>
        </span>
    `).join('');
}

// 移除已选车位
function removeSelectedSpace(spaceId) {
    if (!window.selectedLeaseSpaces) return;
    
    const index = window.selectedLeaseSpaces.findIndex(s => s.id === spaceId);
    if (index > -1) {
        window.selectedLeaseSpaces.splice(index, 1);
        
        // 更新UI
        const element = document.querySelector(`.space-item[data-space-id="${spaceId}"]`);
        if (element) {
            element.classList.remove('selected');
        }
        
        updateSelectedSpacesDisplay();
    }
}

// 绑定区域筛选事件
function bindAreaFilterEvents() {
    const filterButtons = document.querySelectorAll('.area-filter-btn');
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            // 更新按钮状态
            filterButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            // 筛选显示
            const area = btn.dataset.area;
            const groups = document.querySelectorAll('.area-group');
            
            groups.forEach(group => {
                if (area === 'all' || group.dataset.area === area) {
                    group.style.display = 'block';
                } else {
                    group.style.display = 'none';
                }
            });
        });
    });
}

// 添加车牌输入框
function addPlateInput(value = '') {
    const container = document.getElementById('plate-inputs');
    if (!container) return;
    
    const row = document.createElement('div');
    row.className = 'plate-input-row';
    row.innerHTML = `
        <input type="text" class="plate-input" placeholder="如：辽A12345" maxlength="8" value="${esc(value)}">
        <button type="button" class="btn-remove-plate" onclick="this.parentElement.remove()">
            <i class="fas fa-trash"></i>
        </button>
    `;
    container.appendChild(row);
}

// 批量导入车牌
function importBatchPlates() {
    const textarea = document.getElementById('batch-plates');
    if (!textarea) return;
    
    const plates = textarea.value
        .split('\n')
        .map(p => p.trim().toUpperCase())
        .filter(p => p);
    
    if (plates.length === 0) return;
    
    // 清空现有输入
    const container = document.getElementById('plate-inputs');
    if (container) {
        container.innerHTML = '';
    }
    
    // 添加导入的车牌
    plates.forEach(plate => {
        addPlateInput(plate);
    });
    
    // 清空批量导入框
    textarea.value = '';
}

// 显示添加客户模态框
function showAddCustomerModal() {
    const content = `
        <div class="form-group">
            <label>客户姓名 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="customer-name" placeholder="请输入客户姓名">
            <div class="form-error" id="customer-name-error"></div>
        </div>
        <div class="form-group">
            <label>手机号 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="customer-phone" placeholder="请输入手机号">
            <div class="form-error" id="customer-phone-error"></div>
        </div>
        <div class="form-group">
            <label>微信号</label>
            <input type="text" id="customer-wechat" placeholder="请输入微信号（选填）">
        </div>
    `;
    
    Modal.show('添加客户', content, {
        confirmText: '保存',
        onConfirm: async () => {
            const name = document.getElementById('customer-name').value.trim();
            const phone = document.getElementById('customer-phone').value.trim();
            const wechat = document.getElementById('customer-wechat').value.trim();
            
            let hasError = false;
            
            if (!name) {
                document.getElementById('customer-name-error').textContent = '请输入客户姓名';
                hasError = true;
            } else {
                document.getElementById('customer-name-error').textContent = '';
            }
            
            if (!phone) {
                document.getElementById('customer-phone-error').textContent = '请输入手机号';
                hasError = true;
            } else {
                document.getElementById('customer-phone-error').textContent = '';
            }
            
            if (hasError) return;
            
            try {
                const result = await api.post('/admin/customers', {
                    name: name,
                    phone: phone,
                    wechat: wechat || null
                });
                
                if (api.isSuccess(result)) {
                    Toast.show('客户添加成功', 'success');
                    loadCustomersData();
                } else {
                    Toast.show(result.message || '添加失败', 'error');
                }
            } catch (error) {
                console.error('添加客户失败:', error);
                Toast.show('添加失败，请检查网络连接', 'error');
            }
        }
    });
}

// 显示添加巡检员模态框
// ==================== 巡检员分配表单（新建/编辑共用） ====================

// 拉取全量车位（pageSize 上限 100，翻页拼合），带内存缓存避免重复请求
window._inspectorSpaceOptionsCache = null;
async function fetchAllSpacesForInspector(force = false) {
    if (!force && window._inspectorSpaceOptionsCache && window._inspectorSpaceOptionsCache.length) {
        return window._inspectorSpaceOptionsCache;
    }
    const all = [];
    let page = 1;
    const pageSize = 100;
    // 最多拉 20 页（2000 车位）防死循环
    while (page <= 20) {
        const result = await spaceAdminApi.getList({ page, pageSize });
        if (!api.isSuccess(result)) {
            if (all.length === 0) throw new Error(result.message || '车位数据加载失败');
            break;
        }
        const list = result.data?.list || [];
        all.push(...list);
        if (list.length < pageSize) break;
        page++;
    }
    window._inspectorSpaceOptionsCache = all;
    return all;
}

// 生成管辖模式 + 负责区域 + 负责车位的表单 HTML
// prefix: DOM id 前缀；inspector: 可空（编辑时预填），需含 assignment_mode/assigned_areas/assigned_spaces
function buildAssignmentFieldsHtml(prefix, inspector) {
    const areasCache = state.dataCache.areas || [];
    const areaOptions = areasCache.length
        ? areasCache.map(a => {
            const name = a.name || a.code || a.area_id || a.id;
            return `<option value="${esc(name)}">${esc(name)}</option>`;
        }).join('')
        : '<option value="A区">A区</option><option value="B区">B区</option><option value="C区">C区</option>';

    const mode = inspector?.assignment_mode || 'whole_areas';
    const assignedAreas = Array.isArray(inspector?.assigned_areas) ? inspector.assigned_areas : [];
    // assigned_spaces 结构: [{area, space_id}]（兼容字符串数组）
    const assignedSpaceIds = (Array.isArray(inspector?.assigned_spaces) ? inspector.assigned_spaces : [])
        .map(item => (typeof item === 'string' ? item : (item?.space_id || '')))
        .filter(Boolean);

    return `
        <div class="form-group">
            <label>管辖模式</label>
            <select id="${prefix}-assignment-mode" onchange="onAssignmentModeChange('${prefix}')">
                <option value="whole_areas" ${mode === 'whole_areas' ? 'selected' : ''}>按区域管辖（负责所选整个区域）</option>
                <option value="area_spaces" ${mode === 'area_spaces' ? 'selected' : ''}>按车位管辖（区域内指定车位）</option>
                <option value="cross_spaces" ${mode === 'cross_spaces' ? 'selected' : ''}>跨区域车位管辖（指定具体车位）</option>
            </select>
        </div>
        <div class="form-group" id="${prefix}-areas-group" style="${mode === 'whole_areas' ? '' : 'display:none;'}">
            <label>负责区域</label>
            <select id="${prefix}-areas" multiple style="height: 80px;">
                ${areaOptions}
            </select>
            <small style="color: #8c8c8c;">按住Ctrl可多选</small>
        </div>
        <div class="form-group" id="${prefix}-spaces-group" style="${mode === 'whole_areas' ? 'display:none;' : ''}">
            <label>负责车位 <span id="${prefix}-spaces-loading" style="color:#8c8c8c;font-size:12px;">（车位加载中...）</span></label>
            <select id="${prefix}-spaces" multiple style="height: 120px;" disabled>
                <option value="">车位数据加载中</option>
            </select>
            <small style="color: #8c8c8c;">按住Ctrl可多选；已被其他巡检员负责的车位保存时会提示，可确认后自动改派</small>
        </div>
        <input type="hidden" id="${prefix}-assigned-space-ids" value="${esc(JSON.stringify(assignedSpaceIds))}">
    `;
}

// 弹窗打开后手动执行区域预选（innerHTML 注入的 script 不会执行）
function applyAssignmentAreaPrefill(prefix, inspector) {
    const sel = document.getElementById(`${prefix}-areas`);
    if (!sel) return;
    const assigned = Array.isArray(inspector?.assigned_areas) ? inspector.assigned_areas : [];
    Array.from(sel.options).forEach(opt => {
        if (assigned.indexOf(opt.value) !== -1) opt.selected = true;
    });
}

// 模式切换显隐
function onAssignmentModeChange(prefix) {
    const mode = document.getElementById(`${prefix}-assignment-mode`)?.value || 'whole_areas';
    const areaGroup = document.getElementById(`${prefix}-areas-group`);
    const spaceGroup = document.getElementById(`${prefix}-spaces-group`);
    if (areaGroup) areaGroup.style.display = mode === 'whole_areas' ? '' : 'none';
    if (spaceGroup) spaceGroup.style.display = mode === 'whole_areas' ? 'none' : '';
}

// 异步填充车位多选框（按区域分组），并回显已选车位
function fillInspectorSpacesSelect(prefix, spaces, selectedIds) {
    const select = document.getElementById(`${prefix}-spaces`);
    const loadingEl = document.getElementById(`${prefix}-spaces-loading`);
    if (!select) return;

    const selected = Array.isArray(selectedIds) ? selectedIds : [];
    const byArea = {};
    (spaces || []).forEach(s => {
        const area = s.area || s.area_name || '未分区';
        if (!byArea[area]) byArea[area] = [];
        byArea[area].push(s);
    });

    const areaNames = Object.keys(byArea).sort();
    select.innerHTML = areaNames.map(area => {
        const opts = byArea[area].map(s => {
            const sid = s.space_id || s.id;
            const label = s.space_no || s.number || sid;
            const mark = selected.indexOf(String(sid)) !== -1 ? ' selected' : '';
            return `<option value="${esc(String(sid))}"${mark}>${esc(label)}</option>`;
        }).join('');
        return `<optgroup label="${esc(area)}">${opts}</optgroup>`;
    }).join('') || '<option value="">暂无车位数据</option>';
    select.disabled = false;

    if (loadingEl) loadingEl.textContent = `（共 ${(spaces || []).length} 个车位）`;
}

// 收集分配字段，返回 { assignment_mode, assigned_areas, assigned_spaces } 或 null（模式未就绪）
function collectAssignmentData(prefix) {
    const mode = document.getElementById(`${prefix}-assignment-mode`)?.value || 'whole_areas';
    if (mode === 'whole_areas') {
        const areasSelect = document.getElementById(`${prefix}-areas`);
        const areas = areasSelect ? Array.from(areasSelect.selectedOptions).map(opt => opt.value) : [];
        return { assignment_mode: mode, assigned_areas: areas, assigned_spaces: [] };
    }
    const spacesSelect = document.getElementById(`${prefix}-spaces`);
    if (!spacesSelect || spacesSelect.disabled) return null; // 车位数据未就绪
    const spaceIds = Array.from(spacesSelect.selectedOptions).map(opt => opt.value);
    // 组装为后端消费结构 [{area, space_id}]，area 从 optgroup 取
    const assignedSpaces = spaceIds.map(sid => {
        const opt = spacesSelect.querySelector(`option[value="${CSS.escape(sid)}"]`);
        const area = opt?.closest('optgroup')?.label || '';
        return { area, space_id: sid };
    });
    return { assignment_mode: mode, assigned_areas: [], assigned_spaces: assignedSpaces };
}

function showAddInspectorModal() {
    // 重置头像数据
    window.inspectorAvatarData = null;

    // 区域选项：优先用真实区域数据（值为区域名称，后端权限校验按名称匹配），无数据时兜底
    const areasCache = state.dataCache.areas || [];
    const areaOptions = areasCache.length
        ? areasCache.map(a => {
            const name = a.name || a.code || a.area_id || a.id;
            return `<option value="${esc(name)}">${esc(name)}</option>`;
        }).join('')
        : '<option value="A区">A区</option><option value="B区">B区</option><option value="C区">C区</option>';

    const content = `
        <div class="form-row">
            <div class="form-group" style="flex: 0 0 140px;">
                <label>头像</label>
                <div class="avatar-upload">
                    <div class="avatar-preview" id="avatar-preview" onclick="document.getElementById('inspector-avatar').click()">
                        <div class="avatar-placeholder">
                            <i class="fas fa-user"></i>
                            <span>点击上传</span>
                        </div>
                    </div>
                    <input type="file" id="inspector-avatar" accept="image/jpeg,image/png,image/jpg" onchange="handleAvatarUpload(this)">
                    <span class="avatar-upload-hint">支持 JPG、PNG 格式</span>
                </div>
            </div>
            <div style="flex: 1;">
                <div class="form-group">
                    <label>姓名 <span style="color: #f5222d;">*</span></label>
                    <input type="text" id="inspector-name" placeholder="请输入姓名">
                    <div class="form-error" id="inspector-name-error"></div>
                </div>
                <div class="form-group">
                    <label>手机号 <span style="color: #f5222d;">*</span></label>
                    <input type="text" id="inspector-phone" placeholder="请输入手机号">
                    <div class="form-error" id="inspector-phone-error"></div>
                </div>
            </div>
        </div>
        <div class="form-group">
            <label>初始密码 <span style="color: #f5222d;">*</span></label>
            <input type="password" id="inspector-password" placeholder="请输入初始密码">
            <div class="form-error" id="inspector-password-error"></div>
        </div>
        ${buildAssignmentFieldsHtml('inspector', null)}
    `;

    Modal.show('添加巡检员', content, {
        confirmText: '保存',
        onConfirm: async () => {
            const name = document.getElementById('inspector-name').value.trim();
            const phone = document.getElementById('inspector-phone').value.trim();
            const password = document.getElementById('inspector-password').value;

            let hasError = false;

            if (!name) {
                document.getElementById('inspector-name-error').textContent = '请输入姓名';
                hasError = true;
            } else {
                document.getElementById('inspector-name-error').textContent = '';
            }

            if (!phone) {
                document.getElementById('inspector-phone-error').textContent = '请输入手机号';
                hasError = true;
            } else {
                document.getElementById('inspector-phone-error').textContent = '';
            }

            if (!password) {
                document.getElementById('inspector-password-error').textContent = '请输入初始密码';
                hasError = true;
            } else {
                document.getElementById('inspector-password-error').textContent = '';
            }

            if (hasError) return;

            // 收集分配数据（车位模式下车位数据未就绪时阻止提交）
            const assignment = collectAssignmentData('inspector');
            if (!assignment) {
                Toast.show('车位数据尚未加载完成，请稍候再试', 'error');
                return;
            }

            try {
                // 准备请求数据
                // 注意字段名：后端接收 assignment_mode / assigned_areas
                //（历史 bug：误传 areas 且未传 assignment_mode，导致 422 且区域静默丢失）
                const requestData = {
                    name: name,
                    phone: phone,
                    password: password,
                    ...assignment
                };

                // 如果有头像数据，添加到请求中
                if (window.inspectorAvatarData) {
                    requestData.avatar_base64 = window.inspectorAvatarData;
                }

                const result = await api.post('/admin/inspectors', requestData);

                if (api.isSuccess(result)) {
                    Toast.show('巡检员添加成功', 'success');
                    loadInspectorsData();
                } else {
                    Toast.show(result.message || '添加失败', 'error');
                }
            } catch (error) {
                console.error('添加巡检员失败:', error);
                Toast.show('添加失败，请检查网络连接', 'error');
            }
        }
    });

    // 异步加载车位选项（失败不阻断弹窗，车位模式下保存会被拦截提示）
    applyAssignmentAreaPrefill('inspector', null);
    fetchAllSpacesForInspector().then(spaces => {
        fillInspectorSpacesSelect('inspector', spaces, []);
    }).catch(err => {
        console.error('车位数据加载失败:', err);
        const loadingEl = document.getElementById('inspector-spaces-loading');
        if (loadingEl) loadingEl.textContent = '（加载失败，请关闭弹窗重试）';
    });
}

// 处理头像上传
function handleAvatarUpload(input) {
    const file = input.files[0];
    if (!file) return;
    
    // 验证文件类型
    const validTypes = ['image/jpeg', 'image/png', 'image/jpg'];
    if (!validTypes.includes(file.type)) {
        Toast.show('请上传 JPG 或 PNG 格式的图片', 'error');
        return;
    }
    
    // 验证文件大小（最大2MB）
    if (file.size > 2 * 1024 * 1024) {
        Toast.show('图片大小不能超过2MB', 'error');
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        const preview = document.getElementById('avatar-preview');
        if (preview) {
            preview.innerHTML = `<img src="${e.target.result}" alt="头像预览">`;
        }
        // 保存base64数据（去掉前缀）
        window.inspectorAvatarData = e.target.result.split(',')[1];
    };
    reader.readAsDataURL(file);
}

// ==================== 区域操作函数 ====================

function editArea(id) {
    showEditAreaModal(id);
}

async function deleteArea(id) {
    const area = state.dataCache.areas.find(a => a.id === id);
    const areaName = area ? area.name : id;
    
    Confirm.show(`确定要删除区域「${areaName}」吗？若该区域下仍有车位或存在业务数据，删除将被拒绝。`, async () => {
        try {
            const result = await spaceAdminApi.deleteArea?.(id);

            if (result && api.isSuccess(result)) {
                Toast.show('区域删除成功', 'success');
                loadAreasData();
            } else {
                Toast.show((result && result.message) || '删除失败', 'error');
            }
        } catch (error) {
            console.error('删除区域失败:', error);
            Toast.show(error.message || '删除失败，请检查网络或联系管理员', 'error');
        }
    });
}

// ==================== 车位操作函数 ====================

function editSpace(id) {
    const space = state.dataCache.spaces.find(s => s.id == id);
    if (!space) {
        Toast.show('车位不存在', 'error');
        return;
    }
    
    const content = `
        <div class="form-group">
            <label>区域 <span style="color: #f5222d;">*</span></label>
            <select id="edit-space-area">
                <option value="">请选择</option>
                <option value="A" ${space.area === 'A区' || space.area === 'A' ? 'selected' : ''}>A区</option>
                <option value="B" ${space.area === 'B区' || space.area === 'B' ? 'selected' : ''}>B区</option>
                <option value="C" ${space.area === 'C区' || space.area === 'C' ? 'selected' : ''}>C区</option>
            </select>
            <div class="form-error" id="edit-space-area-error"></div>
        </div>
        <div class="form-group">
            <label>车位编号 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="edit-space-no" value="${esc(space.space_no || '')}" placeholder="如：A-001">
            <div class="form-error" id="edit-space-no-error"></div>
        </div>
    `;
    
    Modal.show('编辑车位', content, {
        confirmText: '保存',
        onConfirm: async () => {
            const no = document.getElementById('edit-space-no').value.trim();
            const area = document.getElementById('edit-space-area').value;
            
            let hasError = false;
            
            if (!area) {
                document.getElementById('edit-space-area-error').textContent = '请选择区域';
                hasError = true;
            } else {
                document.getElementById('edit-space-area-error').textContent = '';
            }
            
            if (!no) {
                document.getElementById('edit-space-no-error').textContent = '请输入车位编号';
                hasError = true;
            } else {
                document.getElementById('edit-space-no-error').textContent = '';
            }
            
            if (hasError) return;
            
            try {
                const result = await spaceAdminApi.update?.(id, { space_no: no, area });

                if (result && api.isSuccess(result)) {
                    Toast.show('车位更新成功', 'success');
                    loadSpacesData();
                } else {
                    Toast.show(result.message || '更新失败', 'error');
                }
            } catch (error) {
                console.error('更新车位失败:', error);
                Toast.show(error.message || '车位更新失败', 'error');
            }
        }
    });
}

async function deleteSpace(id) {
    const space = state.dataCache.spaces.find(s => s.id == id);
    const spaceNo = space ? space.space_no : id;
    
    Confirm.show(`确定要删除车位「${spaceNo}」吗？若该车位存在历史租约或巡检记录，删除将被拒绝。`, async () => {
        try {
            const result = await spaceAdminApi.delete?.(id);

            if (result && api.isSuccess(result)) {
                Toast.show('车位删除成功', 'success');
                loadSpacesData();
            } else {
                Toast.show((result && result.message) || '删除失败', 'error');
            }
        } catch (error) {
            console.error('删除车位失败:', error);
            Toast.show(error.message || '删除失败，请检查网络或联系管理员', 'error');
        }
    });
}

// ==================== 租赁操作函数 ====================

function editLease(id) {
    const lease = state.dataCache.leases.find(l => l.id == id);
    if (!lease) {
        Toast.show('租赁记录不存在', 'error');
        return;
    }
    
    // 适配真实API数据结构
    const customerName = lease.customer?.name || lease.customer_name || lease.customer || '';
    const phone = lease.customer?.phone || lease.phone || '';
    const plateNumbers = lease.plate_numbers || (lease.plate_number ? [lease.plate_number] : []);
    const spaces = lease.spaces || (lease.space ? [lease.space] : []);
    const startDate = lease.start_date || lease.start || '';
    const endDate = lease.end_date || lease.end || '';

    // 获取所有区域和车位数据，如果没有则使用模拟数据
    let areas = state.dataCache.areas || [];
    let allSpaces = state.dataCache.spaces || [];

    // 如果数据为空，使用模拟数据
    if (areas.length === 0) {
        areas = getMockAreasData();
    }
    if (allSpaces.length === 0) {
        allSpaces = getMockSpacesData();
    }

    // 按区域分组车位
    const spacesByArea = {};
    areas.forEach(area => {
        spacesByArea[area.name || area.code] = allSpaces.filter(s => {
            const spaceArea = s.area?.name || s.area_name || s.area;
            return spaceArea === (area.name || area.code);
        });
    });
    
    const content = `
        <div class="form-row">
            <div class="form-group">
                <label>客户姓名 <span style="color: #f5222d;">*</span></label>
                <input type="text" id="edit-lease-customer" value="${esc(customerName)}">
                <div class="form-error" id="edit-lease-customer-error"></div>
            </div>
            <div class="form-group">
                <label>手机号 <span style="color: #f5222d;">*</span></label>
                <input type="text" id="edit-lease-phone" value="${esc(phone)}">
                <div class="form-error" id="edit-lease-phone-error"></div>
            </div>
        </div>
        
        <!-- 租赁时间选择（优先） -->
        <div class="form-row" style="background: #f0f7ff; padding: 16px; border-radius: 8px; margin-bottom: 20px;">
            <div class="form-group" style="margin-bottom: 0;">
                <label style="color: #1890ff;">开始日期 <span style="color: #f5222d;">*</span></label>
                <input type="date" id="edit-lease-start" value="${esc(startDate)}" onchange="onEditLeaseDateChange()">
                <div class="form-error" id="edit-lease-start-error"></div>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
                <label style="color: #1890ff;">结束日期 <span style="color: #f5222d;">*</span></label>
                <input type="date" id="edit-lease-end" value="${esc(endDate)}" onchange="onEditLeaseDateChange()">
                <div class="form-error" id="edit-lease-end-error"></div>
            </div>
            <div class="form-group" style="display: flex; align-items: flex-end; margin-bottom: 0;">
                <button type="button" class="btn btn-primary" id="btn-edit-query-spaces" onclick="queryAndRenderEditSpaces('${id}')" style="width: 100%;">
                    <i class="fas fa-search"></i> 查询可用车位
                </button>
            </div>
        </div>
        
        <!-- 车位选择区域（初始显示当前车位） -->
        <div class="form-group" id="edit-space-selection-section">
            <label>选择车位 <span style="color: #f5222d;">*</span></label>
            <div class="space-selector" id="edit-space-selector">
                <div class="area-filter" id="edit-area-filter">
                    <button type="button" class="area-filter-btn active" data-area="all">全部</button>
                    ${areas.map(area => `<button type="button" class="area-filter-btn" data-area="${area.name || area.code}">${area.name || area.code}</button>`).join('')}
                </div>
                <div id="edit-spaces-container">
                    <div style="text-align: center; padding: 20px; color: #1890ff;">
                        <i class="fas fa-info-circle"></i> 点击"查询可用车位"查看当前时间范围内的车位状态
                    </div>
                </div>
            </div>
            <div class="selected-spaces-display" id="edit-selected-spaces-display"></div>
            <div class="form-error" id="edit-lease-space-error"></div>
        </div>
        
        <!-- 多车牌号输入 -->
        <div class="form-group">
            <label>车牌号 <span style="color: #f5222d;">*</span></label>
            <div class="plate-input-container" id="edit-plate-input-container">
                <div id="edit-plate-inputs">
                    ${plateNumbers.length > 0 ? plateNumbers.map(plate => `
                        <div class="plate-input-row">
                            <input type="text" class="plate-input" placeholder="如：辽A12345" maxlength="8" value="${plate}">
                            <button type="button" class="btn-remove-plate" onclick="this.parentElement.remove()">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    `).join('') : `
                        <div class="plate-input-row">
                            <input type="text" class="plate-input" placeholder="如：辽A12345" maxlength="8">
                        </div>
                    `}
                </div>
                <button type="button" class="btn-add-plate" onclick="addEditPlateInput()">
                    <i class="fas fa-plus"></i> 添加车牌
                </button>
            </div>
            <div class="form-error" id="edit-lease-plate-error"></div>
        </div>
    `;
    
    Modal.show('编辑租赁', content, {
        confirmText: '保存',
        onConfirm: async () => {
            const customer = document.getElementById('edit-lease-customer').value.trim();
            const phone = document.getElementById('edit-lease-phone').value.trim();
            const start = document.getElementById('edit-lease-start').value;
            const end = document.getElementById('edit-lease-end').value;
            
            // 获取选中的车位
            const selectedSpaces = window.editSelectedLeaseSpaces || [];
            
            // 获取车牌号
            const plateInputs = document.querySelectorAll('#edit-plate-inputs .plate-input');
            const plates = Array.from(plateInputs)
                .map(input => input.value.trim().toUpperCase())
                .filter(plate => plate);
            
            let hasError = false;
            
            if (!customer) {
                document.getElementById('edit-lease-customer-error').textContent = '请输入客户姓名';
                hasError = true;
            } else {
                document.getElementById('edit-lease-customer-error').textContent = '';
            }
            
            if (!phone) {
                document.getElementById('edit-lease-phone-error').textContent = '请输入手机号';
                hasError = true;
            } else {
                document.getElementById('edit-lease-phone-error').textContent = '';
            }
            
            if (selectedSpaces.length === 0) {
                document.getElementById('edit-lease-space-error').textContent = '请至少选择一个车位';
                hasError = true;
            } else {
                document.getElementById('edit-lease-space-error').textContent = '';
            }
            
            if (plates.length === 0) {
                document.getElementById('edit-lease-plate-error').textContent = '请至少输入一个车牌号';
                hasError = true;
            } else {
                document.getElementById('edit-lease-plate-error').textContent = '';
            }
            
            if (!start) {
                document.getElementById('edit-lease-start-error').textContent = '请选择开始日期';
                hasError = true;
            } else {
                document.getElementById('edit-lease-start-error').textContent = '';
            }
            
            if (!end) {
                document.getElementById('edit-lease-end-error').textContent = '请选择结束日期';
                hasError = true;
            } else {
                document.getElementById('edit-lease-end-error').textContent = '';
            }
            
            if (hasError) return;
            
            try {
                const body = {
                    customer_name: customer,
                    phone: phone,
                    space_ids: selectedSpaces.map(s => s.id),
                    plate_numbers: plates,
                    lease_start_date: start,
                    lease_end_date: end
                };
                const amount = document.getElementById('lease-total-amount')?.value;
                if (amount && Number(amount) >= 0) body.total_amount = Number(amount);
                const result = await api.put(`/admin/leases/${id}`, body);
                
                if (api.isSuccess(result)) {
                    Toast.show('租赁更新成功', 'success');
                    loadLeasesData();
                } else {
                    Toast.show(result.message || '更新失败', 'error');
                }
            } catch (error) {
                console.error('更新租赁失败:', error);
                Toast.show('更新失败，请检查网络连接', 'error');
            }
        }
    });
    
    // 初始化选中车位数组
    window.editSelectedLeaseSpaces = spaces.map(s => ({ 
        id: s.space_id || s.id, 
        no: s.space_no || s.number || s.space 
    }));
    
    // 更新已选车位显示
    setTimeout(() => {
        updateEditSelectedSpacesDisplay();
        bindEditAreaFilterEvents();
    }, 0);
}

// 编辑租赁 - 切换车位选择
function toggleEditSpaceSelection(element, spaceId, spaceNo) {
    if (!window.editSelectedLeaseSpaces) {
        window.editSelectedLeaseSpaces = [];
    }
    
    const index = window.editSelectedLeaseSpaces.findIndex(s => s.id === spaceId);
    
    if (index > -1) {
        window.editSelectedLeaseSpaces.splice(index, 1);
        element.classList.remove('selected');
    } else {
        window.editSelectedLeaseSpaces.push({ id: spaceId, no: spaceNo });
        element.classList.add('selected');
    }
    
    updateEditSelectedSpacesDisplay();
}

// 编辑租赁 - 更新已选车位显示
function updateEditSelectedSpacesDisplay() {
    const display = document.getElementById('edit-selected-spaces-display');
    if (!display) return;
    
    if (!window.editSelectedLeaseSpaces || window.editSelectedLeaseSpaces.length === 0) {
        display.innerHTML = '';
        return;
    }
    
    display.innerHTML = window.editSelectedLeaseSpaces.map(space => `
        <span class="selected-space-tag">
            ${space.no}
            <i class="fas fa-times remove-btn" onclick="removeEditSelectedSpace('${space.id}')"></i>
        </span>
    `).join('');
}

// 编辑租赁 - 移除已选车位
function removeEditSelectedSpace(spaceId) {
    if (!window.editSelectedLeaseSpaces) return;
    
    const index = window.editSelectedLeaseSpaces.findIndex(s => s.id === spaceId);
    if (index > -1) {
        window.editSelectedLeaseSpaces.splice(index, 1);
        
        const element = document.querySelector(`#edit-space-selector .space-item[data-space-id="${spaceId}"]`);
        if (element) {
            element.classList.remove('selected');
        }
        
        updateEditSelectedSpacesDisplay();
    }
}

// 编辑租赁 - 日期变更处理
function onEditLeaseDateChange() {
    const startDate = document.getElementById('edit-lease-start').value;
    const endDate = document.getElementById('edit-lease-end').value;
    
    if (startDate && endDate && startDate > endDate) {
        Toast.show('开始日期不能晚于结束日期', 'error');
    }
}

// 编辑租赁 - 查询并渲染车位
async function queryAndRenderEditSpaces(leaseId) {
    const startDate = document.getElementById('edit-lease-start').value;
    const endDate = document.getElementById('edit-lease-end').value;
    
    if (!startDate || !endDate) {
        Toast.show('请先选择租赁时间范围', 'error');
        return;
    }
    
    const btnQuery = document.getElementById('btn-edit-query-spaces');
    btnQuery.disabled = true;
    btnQuery.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 查询中...';
    
    try {
        // 查询车位可用状态（排除当前租赁）
        const spaces = await querySpacesAvailability(startDate, endDate, leaseId);
        
        // 按区域分组
        let areas = state.dataCache.areas || [];
        if (areas.length === 0) {
            areas = getMockAreasData();
        }
        const spacesByArea = {};
        
        // 初始化所有区域
        areas.forEach(area => {
            const areaName = area.name || area.code;
            spacesByArea[areaName] = [];
        });
        
        // 分配车位到各区域
        spaces.forEach(space => {
            const areaName = space.area || '未知区域';
            if (!spacesByArea[areaName]) {
                spacesByArea[areaName] = [];
            }
            spacesByArea[areaName].push(space);
        });
        
        // 生成HTML
        const spacesHtml = Object.entries(spacesByArea)
            .filter(([_, areaSpaces]) => areaSpaces.length > 0)
            .map(([areaName, areaSpaces]) => {
                return `
                    <div class="area-group" data-area="${areaName}">
                        <div class="area-group-title">${esc(areaName)} (${areaSpaces.length}个车位)</div>
                        <div class="space-grid">
                            ${areaSpaces.map(space => {
                                const spaceId = space.space_id || space.id;
                                const spaceNo = space.space_no || space.number;
                                const status = space.availabilityStatus;
                                const conflictInfo = space.conflictInfo;
                                
                                let statusClass = '';
                                let statusText = '';
                                let clickAction = '';
                                let tooltip = '';
                                
                                if (status === 'available') {
                                    statusClass = '';
                                    statusText = '可租赁';
                                    clickAction = `toggleEditSpaceSelection(this, '${spaceId}', '${esc(spaceNo)}')`;
                                } else if (status === 'self') {
                                    statusClass = 'self-occupied';
                                    statusText = '本租约在用';
                                    clickAction = `toggleEditSpaceSelection(this, '${spaceId}', '${esc(spaceNo)}')`;
                                    tooltip = `title="本租约当前占用，可继续保留"`;
                                } else if (status === 'occupied') {
                                    statusClass = 'occupied';
                                    statusText = '不可用';
                                    tooltip = `title="${conflictInfo ? '租赁给：' + esc(conflictInfo.customer) : '已占用'}\n时间：${conflictInfo ? esc(conflictInfo.startDate) + ' 至 ' + esc(conflictInfo.endDate) : ''}"`;
                                } else if (status === 'conflict') {
                                    statusClass = 'occupied';
                                    statusText = '不可用';
                                    tooltip = `title="${conflictInfo ? '租赁给：' + esc(conflictInfo.customer) : '时间冲突'}\n时间：${conflictInfo ? esc(conflictInfo.startDate) + ' 至 ' + esc(conflictInfo.endDate) : ''}"`;
                                }
                                
                                return `
                                    <div class="space-item ${statusClass}" 
                                         data-space-id="${spaceId}" 
                                         data-space-no="${esc(spaceNo)}"
                                         ${tooltip}
                                         onclick="${clickAction}">
                                        <div class="space-no">${esc(spaceNo)}</div>
                                        <div class="space-status" style="${status === 'conflict' ? 'color: #faad14;' : ''}">${esc(statusText)}</div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;
            }).join('');
        
        // 更新DOM
        const container = document.getElementById('edit-spaces-container');
        if (container) {
            container.innerHTML = spacesHtml || '<div style="text-align: center; padding: 40px; color: #999;">暂无可用车位</div>';
        }
        
        // 重新绑定筛选事件
        bindEditAreaFilterEvents();
        
        Toast.show('车位状态查询完成', 'success');
        
    } catch (error) {
        console.error('查询车位失败:', error);
        Toast.show('查询车位失败，请稍后重试', 'error');
    } finally {
        btnQuery.disabled = false;
        btnQuery.innerHTML = '<i class="fas fa-search"></i> 查询可用车位';
    }
}

// 编辑租赁 - 绑定区域筛选事件
function bindEditAreaFilterEvents() {
    const filterButtons = document.querySelectorAll('#edit-area-filter .area-filter-btn');
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            filterButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const area = btn.dataset.area;
            const groups = document.querySelectorAll('#edit-spaces-container .area-group');
            
            groups.forEach(group => {
                if (area === 'all' || group.dataset.area === area) {
                    group.style.display = 'block';
                } else {
                    group.style.display = 'none';
                }
            });
        });
    });
}

// 编辑租赁 - 添加车牌输入框
function addEditPlateInput(value = '') {
    const container = document.getElementById('edit-plate-inputs');
    if (!container) return;
    
    const row = document.createElement('div');
    row.className = 'plate-input-row';
    row.innerHTML = `
        <input type="text" class="plate-input" placeholder="如：辽A12345" maxlength="8" value="${esc(value)}">
        <button type="button" class="btn-remove-plate" onclick="this.parentElement.remove()">
            <i class="fas fa-trash"></i>
        </button>
    `;
    container.appendChild(row);
}

function renewLease(id) {
    const lease = state.dataCache.leases.find(l => l.id == id);
    if (!lease) {
        Toast.show('租赁记录不存在', 'error');
        return;
    }
    
    const endDate = lease.end_date || lease.end || '-';
    // 默认新的结束日期为当前到期日期后延一个月
    const defaultNewEndDate = new Date();
    defaultNewEndDate.setMonth(defaultNewEndDate.getMonth() + 1);
    const defaultEndDateStr = defaultNewEndDate.toISOString().split('T')[0];
    
    const content = `
        <div class="form-group">
            <label>当前到期日期</label>
            <input type="text" value="${esc(endDate)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>新的结束日期 <span style="color: #f5222d;">*</span></label>
            <input type="date" id="renew-end-date" value="${defaultEndDateStr}">
            <div class="form-error" id="renew-end-date-error"></div>
        </div>
    `;
    
    Modal.show('续租', content, {
        confirmText: '确认续租',
        onConfirm: async () => {
            const newEndDate = document.getElementById('renew-end-date').value;
            
            if (!newEndDate) {
                document.getElementById('renew-end-date-error').textContent = '请选择新的结束日期';
                return;
            }
            
            // 验证新的结束日期必须晚于当前到期日期
            if (newEndDate <= endDate) {
                document.getElementById('renew-end-date-error').textContent = '新的结束日期必须晚于当前到期日期';
                return;
            }
            
            document.getElementById('renew-end-date-error').textContent = '';
            
            try {
                const result = await api.put(`/admin/leases/${id}/renew`, {
                    new_end_date: newEndDate
                });
                
                if (api.isSuccess(result)) {
                    Toast.show('续租成功', 'success');
                    loadLeasesData();
                } else {
                    Toast.show(result.message || '续租失败', 'error');
                }
            } catch (error) {
                console.error('续租失败:', error);
                Toast.show('续租失败，请检查网络连接', 'error');
            }
        }
    });
}

async function terminateLease(id) {
    const lease = state.dataCache.leases.find(l => l.id == id);
    const customerName = lease ? (lease.customer?.name || lease.customer_name || lease.customer) : id;
    
    Confirm.show(`确定要退租「${customerName}」的租赁吗？退租后车位将变为空闲状态。`, async () => {
        try {
            const result = await api.put(`/admin/leases/${id}/terminate`);
            
            if (api.isSuccess(result)) {
                Toast.show('退租成功', 'success');
                loadLeasesData();
            } else {
                Toast.show(result.message || '退租失败', 'error');
            }
        } catch (error) {
            console.error('退租失败:', error);
            Toast.show('退租失败，请检查网络连接', 'error');
        }
    });
}

// ==================== 巡检记录操作函数 ====================

function viewInspection(id) {
    const inspection = state.dataCache.inspections.find(i => (i.inspection_id || i.id) == id);
    if (!inspection) {
        Toast.show('巡检记录不存在', 'error');
        return;
    }
    
    // 生成照片区域HTML
    let photoSection;
    if (inspection.photo_url) {
        photoSection = `
            <div class="inspection-photo-section">
                <div class="inspection-photo-large" onclick="window.open('${inspection.photo_url}', '_blank')" title="点击打开原图">
                    <img src="${esc(inspection.photo_url)}" 
                         alt="巡检照片" 
                         onerror="this.onerror=null; this.parentElement.innerHTML='<div class=\\'photo-error-large\\'><i class=\\'fas fa-exclamation-triangle\\'></i><span>照片加载失败</span></div>';"
                         onload="this.classList.add('loaded')">
                    <div class="photo-loading">
                        <i class="fas fa-spinner fa-spin"></i>
                        <span>加载中...</span>
                    </div>
                    <div class="photo-overlay">
                        <i class="fas fa-external-link-alt"></i>
                        <span>查看原图</span>
                    </div>
                </div>
                <div class="inspection-photo-info">
                    <div class="photo-info-item">
                        <i class="fas fa-clock"></i>
                        <span>拍摄时间：${inspection.time || '-'}</span>
                    </div>
                    <div class="photo-info-item">
                        <i class="fas fa-map-marker-alt"></i>
                        <span>拍摄位置：${esc(inspection.area || '-')} ${esc(inspection.space || '-')}${inspection.location ? ' (' + inspection.location + ')' : ''}</span>
                    </div>
                </div>
            </div>
        `;
    } else {
        photoSection = `
            <div class="inspection-photo-section no-photo">
                <div class="photo-placeholder-large">
                    <i class="fas fa-camera-slash"></i>
                    <span>未上传巡检照片</span>
                </div>
            </div>
        `;
    }
    
    const content = `
        ${photoSection}
        <div class="inspection-detail-info">
            <div class="form-row">
                <div class="form-group">
                    <label>车位编号</label>
                    <input type="text" value="${esc(inspection.space || '-')}" readonly style="background: #f5f5f5;">
                </div>
                <div class="form-group">
                    <label>所属区域</label>
                    <input type="text" value="${esc(inspection.area || '-')}" readonly style="background: #f5f5f5;">
                </div>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label>识别车牌号</label>
                    <input type="text" value="${esc(inspection.plate || inspection.plate_number || '-')}" readonly style="background: #f5f5f5;">
                </div>
                <div class="form-group">
                    <label>预期车牌号</label>
                    <input type="text" value="${esc(inspection.expected_plate || inspection.expected || '-')}" readonly style="background: #f5f5f5;">
                </div>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label>巡检结果</label>
                    <input type="text" value="${inspection.result === 'normal' ? '✓ 正常' : '✗ 错配'}" readonly style="background: #f5f5f5; color: ${inspection.result === 'normal' ? '#52c41a' : '#f5222d'}; font-weight: 600;">
                </div>
                <div class="form-group">
                    <label>巡检员</label>
                    <input type="text" value="${inspection.inspector || '-'}" readonly style="background: #f5f5f5;">
                </div>
            </div>
            ${inspection.mismatch_reason ? `
            <div class="form-group">
                <label>错配原因</label>
                <input type="text" value="${esc(inspection.mismatch_reason)}" readonly style="background: #fff2f0; color: #f5222d; border-color: #ffccc7;">
            </div>
            ` : ''}
        </div>
    `;
    
    Modal.show('巡检详情', content, {
        confirmText: '关闭',
        showCancel: false
    });
}

// ==================== 异常上报操作函数 ====================

function handleReport(id) {
    const report = state.dataCache.reports.find(r => (r.id || r.report_id) == id);
    if (!report) {
        Toast.show('上报记录不存在', 'error');
        return;
    }
    
    // 适配真实API数据结构（Report 模型：space / inspector / type / type_text / description / status / created_at）
    const spaceNo = report.space?.space_no || report.space_id || '-';
    const reportType = report.type || 'other';
    const description = report.description || '-';
    const currentStatus = report.status || 'pending';
    
    const typeMap = {
        'occupied': '车辆信息与登记不符',
        'damaged': '设施损坏',
        'other': '其他'
    };
    
    const statusOptions = [
        { value: 'pending', text: '待处理' },
        { value: 'processing', text: '处理中' },
        { value: 'resolved', text: '已解决' },
    ];
    
    const content = `
        <div class="form-group">
            <label>车位编号</label>
            <input type="text" value="${esc(spaceNo)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>异常类型</label>
            <input type="text" value="${esc(typeMap[reportType] || reportType)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>异常描述</label>
            <textarea readonly style="background: #f5f5f5; min-height: 60px;">${esc(description)}</textarea>
        </div>
        <div class="form-group">
            <label>处理状态 <span style="color: #f5222d;">*</span></label>
            <select id="report-status">
                ${statusOptions.map(opt => `<option value="${opt.value}" ${currentStatus === opt.value ? 'selected' : ''}>${opt.text}</option>`).join('')}
            </select>
        </div>
        <div class="form-group">
            <label>处理备注</label>
            <textarea id="report-note" placeholder="请输入处理备注..."></textarea>
        </div>
    `;
    
    Modal.show('处理异常上报', content, {
        confirmText: '提交',
        onConfirm: async () => {
            const status = document.getElementById('report-status').value;
            const note = document.getElementById('report-note').value.trim();
            
            try {
                const result = await api.put(`/admin/reports/${id}/handle`, {
                    status: status,
                    handle_note: note
                });
                
                if (api.isSuccess(result)) {
                    Toast.show('处理成功', 'success');
                    loadReportsData();
                } else {
                    Toast.show(result.message || '处理失败', 'error');
                }
            } catch (error) {
                console.error('处理异常上报失败:', error);
                Toast.show('处理失败，请检查网络连接', 'error');
            }
        }
    });
}

function viewReport(id) {
    const report = state.dataCache.reports.find(r => (r.id || r.report_id) == id);
    if (!report) {
        Toast.show('上报记录不存在', 'error');
        return;
    }
    
    // 适配真实API数据结构（Report 模型字段）
    const spaceNo = report.space?.space_no || report.space_id || '-';
    const typeText = report.type_text || report.type || '其他';
    const description = report.description || '-';
    const inspectorName = report.inspector?.name || '-';
    const createdAt = report.created_at || '-';
    const statusMap = {
        'pending': '待处理',
        'processing': '处理中',
        'resolved': '已解决',
        'rejected': '已驳回'
    };
    const statusText = statusMap[report.status] || report.status || '-';
    
    const content = `
        <div class="form-group">
            <label>车位编号</label>
            <input type="text" value="${esc(spaceNo)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>异常类型</label>
            <input type="text" value="${esc(typeText)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>异常描述</label>
            <textarea readonly style="background: #f5f5f5; min-height: 80px;">${esc(description)}</textarea>
        </div>
        <div class="form-group">
            <label>上报人</label>
            <input type="text" value="${esc(inspectorName)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>上报时间</label>
            <input type="text" value="${esc(createdAt)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>处理状态</label>
            <input type="text" value="${esc(statusText)}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>处理备注</label>
            <textarea readonly style="background: #f5f5f5; min-height: 60px;">${esc(report.handle_note || '-')}</textarea>
        </div>
    `;
    
    Modal.show('异常上报详情', content, {
        confirmText: '关闭',
        hideCancel: true,
        onConfirm: () => {}
    });
}

// ==================== 客户操作函数 ====================

function editCustomer(id) {
    const customer = state.dataCache.customers.find(c => c.id === id);
    if (!customer) {
        Toast.show('客户不存在', 'error');
        return;
    }
    
    const content = `
        <div class="form-group">
            <label>客户姓名 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="edit-customer-name" value="${customer.name || ''}">
            <div class="form-error" id="edit-customer-name-error"></div>
        </div>
        <div class="form-group">
            <label>手机号 <span style="color: #f5222d;">*</span></label>
            <input type="text" id="edit-customer-phone" value="${customer.phone || ''}">
            <div class="form-error" id="edit-customer-phone-error"></div>
        </div>
        <div class="form-group">
            <label>微信号</label>
            <input type="text" id="edit-customer-wechat" value="${customer.wechat || ''}">
        </div>
    `;
    
    Modal.show('编辑客户', content, {
        confirmText: '保存',
        onConfirm: async () => {
            const name = document.getElementById('edit-customer-name').value.trim();
            const phone = document.getElementById('edit-customer-phone').value.trim();
            const wechat = document.getElementById('edit-customer-wechat').value.trim();
            
            let hasError = false;
            
            if (!name) {
                document.getElementById('edit-customer-name-error').textContent = '请输入客户姓名';
                hasError = true;
            } else {
                document.getElementById('edit-customer-name-error').textContent = '';
            }
            
            if (!phone) {
                document.getElementById('edit-customer-phone-error').textContent = '请输入手机号';
                hasError = true;
            } else {
                document.getElementById('edit-customer-phone-error').textContent = '';
            }
            
            if (hasError) return;
            
            try {
                const result = await api.put(`/admin/customers/${id}`, { 
                    name: name, 
                    phone: phone, 
                    wechat: wechat || null 
                });
                
                if (api.isSuccess(result)) {
                    Toast.show('客户更新成功', 'success');
                    loadCustomersData();
                } else {
                    Toast.show(result.message || '更新失败', 'error');
                }
            } catch (error) {
                console.error('更新客户失败:', error);
                Toast.show('更新失败，请检查网络连接', 'error');
            }
        }
    });
}

function viewCustomer(id) {
    const customer = state.dataCache.customers.find(c => c.id == id);
    if (!customer) {
        Toast.show('客户不存在', 'error');
        return;
    }
    
    const content = `
        <div class="form-group">
            <label>客户姓名</label>
            <input type="text" value="${customer.name || '-'}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>手机号</label>
            <input type="text" value="${customer.phone || '-'}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>车牌号</label>
            <input type="text" value="${customer.plates || '-'}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>租赁车位</label>
            <input type="text" value="${customer.spaces || '-'}" readonly style="background: #f5f5f5;">
        </div>
        <div class="form-group">
            <label>注册时间</label>
            <input type="text" value="${customer.time || '-'}" readonly style="background: #f5f5f5;">
        </div>
    `;
    
    Modal.show('客户详情', content, {
        confirmText: '关闭',
        showCancel: false
    });
}

// ==================== 巡检员操作函数 ====================

function editInspector(id) {
    const inspector = state.dataCache.inspectors.find(i => i.id == id);
    if (!inspector) {
        Toast.show('巡检员不存在', 'error');
        return;
    }
    
    // 重置头像数据
    window.editInspectorAvatarData = null;
    window.editInspectorAvatarChanged = false;
    
    const avatarUrl = inspector.avatar_url || '';
    
    const content = `
        <div class="form-row">
            <div class="form-group" style="flex: 0 0 140px;">
                <label>头像</label>
                <div class="avatar-upload">
                    <div class="avatar-preview" id="edit-avatar-preview" onclick="document.getElementById('edit-inspector-avatar').click()">
                        ${avatarUrl ? `<img src="${avatarUrl}" alt="头像">` : `
                            <div class="avatar-placeholder">
                                <i class="fas fa-user"></i>
                                <span>点击上传</span>
                            </div>
                        `}
                    </div>
                    <input type="file" id="edit-inspector-avatar" accept="image/jpeg,image/png,image/jpg" onchange="handleEditAvatarUpload(this)">
                    <span class="avatar-upload-hint">点击更换头像</span>
                </div>
            </div>
            <div style="flex: 1;">
                <div class="form-group">
                    <label>姓名 <span style="color: #f5222d;">*</span></label>
                    <input type="text" id="edit-inspector-name" value="${inspector.name || ''}">
                    <div class="form-error" id="edit-inspector-name-error"></div>
                </div>
                <div class="form-group">
                    <label>手机号 <span style="color: #f5222d;">*</span></label>
                    <input type="text" id="edit-inspector-phone" value="${inspector.phone || ''}">
                    <div class="form-error" id="edit-inspector-phone-error"></div>
                </div>
            </div>
        </div>
        <div class="form-group">
            <label>状态</label>
            <select id="edit-inspector-status">
                <option value="active" ${inspector.status === 'active' ? 'selected' : ''}>在职</option>
                <option value="inactive" ${inspector.status === 'inactive' ? 'selected' : ''}>离职</option>
            </select>
        </div>
        ${buildAssignmentFieldsHtml('edit-inspector', inspector)}
    `;

    Modal.show('编辑巡检员', content, {
        confirmText: '保存',
        onConfirm: async () => {
            const name = document.getElementById('edit-inspector-name').value.trim();
            const phone = document.getElementById('edit-inspector-phone').value.trim();
            const status = document.getElementById('edit-inspector-status').value;

            let hasError = false;

            if (!name) {
                document.getElementById('edit-inspector-name-error').textContent = '请输入姓名';
                hasError = true;
            } else {
                document.getElementById('edit-inspector-name-error').textContent = '';
            }

            if (!phone) {
                document.getElementById('edit-inspector-phone-error').textContent = '请输入手机号';
                hasError = true;
            } else {
                document.getElementById('edit-inspector-phone-error').textContent = '';
            }

            if (hasError) return;

            // 收集分配数据（车位模式下车位数据未就绪时阻止提交）
            const assignment = collectAssignmentData('edit-inspector');
            if (!assignment) {
                Toast.show('车位数据尚未加载完成，请稍候再试', 'error');
                return;
            }

            const doSave = async (extra = {}) => {
                const requestData = {
                    name: name,
                    phone: phone,
                    status: status,
                    ...assignment,
                    ...extra
                };

                // 如果头像有更改，添加头像数据
                if (window.editInspectorAvatarChanged && window.editInspectorAvatarData) {
                    requestData.avatar_base64 = window.editInspectorAvatarData;
                }

                return await api.put(`/admin/inspectors/${id}`, requestData);
            };

            try {
                let result = await doSave();

                // 409 车位冲突：给出改派确认（原子改派：原巡检员解绑 + 本巡检员绑定）
                if (!api.isSuccess(result) && Array.isArray(result.conflicts) && result.conflicts.length > 0) {
                    const confirmed = await new Promise(resolve => {
                        Confirm.show(`${esc(result.message || '部分车位已被其他巡检员负责')}。是否从原巡检员处改派？`, () => resolve(true), () => resolve(false));
                    });
                    if (!confirmed) return;
                    result = await doSave({ force_reassign: true });
                }

                if (api.isSuccess(result)) {
                    Toast.show(result.message || '巡检员更新成功', 'success');
                    loadInspectorsData();
                } else {
                    Toast.show(result.message || '更新失败', 'error');
                }
            } catch (error) {
                console.error('更新巡检员失败:', error);
                Toast.show('更新失败，请检查网络连接', 'error');
            }
        }
    });

    // 弹窗打开后：预选区域 + 异步加载车位并回显已选
    applyAssignmentAreaPrefill('edit-inspector', inspector);
    fetchAllSpacesForInspector().then(spaces => {
        const preselected = (Array.isArray(inspector.assigned_spaces) ? inspector.assigned_spaces : [])
            .map(item => (typeof item === 'string' ? item : (item?.space_id || '')))
            .filter(Boolean);
        fillInspectorSpacesSelect('edit-inspector', spaces, preselected);
    }).catch(err => {
        console.error('车位数据加载失败:', err);
        const loadingEl = document.getElementById('edit-inspector-spaces-loading');
        if (loadingEl) loadingEl.textContent = '（加载失败，请关闭弹窗重试）';
    });
}

// 处理编辑头像上传
function handleEditAvatarUpload(input) {
    const file = input.files[0];
    if (!file) return;
    
    // 验证文件类型
    const validTypes = ['image/jpeg', 'image/png', 'image/jpg'];
    if (!validTypes.includes(file.type)) {
        Toast.show('请上传 JPG 或 PNG 格式的图片', 'error');
        return;
    }
    
    // 验证文件大小（最大2MB）
    if (file.size > 2 * 1024 * 1024) {
        Toast.show('图片大小不能超过2MB', 'error');
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        const preview = document.getElementById('edit-avatar-preview');
        if (preview) {
            preview.innerHTML = `<img src="${e.target.result}" alt="头像预览">`;
        }
        // 保存base64数据（去掉前缀）
        window.editInspectorAvatarData = e.target.result.split(',')[1];
        window.editInspectorAvatarChanged = true;
    };
    reader.readAsDataURL(file);
}

async function resetInspectorPassword(id) {
    const inspector = state.dataCache.inspectors.find(i => i.id == id);
    const inspectorName = inspector ? inspector.name : id;

    Confirm.show(`确定要重置巡检员「${esc(inspectorName)}」的密码吗？`, async () => {
        try {
            const result = await api.post(`/admin/inspectors/${id}/reset-password`);

            if (api.isSuccess(result)) {
                // 后端返回字段为 default_password（随机强密码，绝不回退到 123456 弱口令）
                const newPassword = result.data?.default_password;
                Toast.show(`密码重置成功，新密码为：${newPassword || '请查看接口返回'}`, 'success', 8000);
            } else {
                Toast.show(result.message || '重置失败', 'error');
            }
        } catch (error) {
            console.error('重置密码失败:', error);
            Toast.show('重置失败，请检查网络连接', 'error');
        }
    });
}

async function resetCustomerPassword(id, name) {
    Confirm.show(`确定要重置客户「${name || id}」的密码吗？重置后将生成随机初始密码，客户首次登录需修改。`, async () => {
        try {
            const result = await api.post(`/admin/customers/${id}/reset-password`);

            if (api.isSuccess(result)) {
                const newPassword = result.data?.default_password;
                Toast.show(`密码重置成功，初始密码为：${newPassword || '请查看接口返回'}`, 'success', 8000);
            } else {
                Toast.show(result.message || '重置失败', 'error');
            }
        } catch (error) {
            console.error('重置客户密码失败:', error);
            Toast.show('重置失败，请检查网络连接', 'error');
        }
    });
}

async function deleteInspector(id) {
    const inspector = state.dataCache.inspectors.find(i => i.id == id);
    const inspectorName = inspector ? inspector.name : id;
    
    Confirm.show(`确定要删除巡检员「${inspectorName}」吗？此操作不可恢复！`, async () => {
        try {
            const result = await api.delete(`/admin/inspectors/${id}`);
            
            if (api.isSuccess(result)) {
                Toast.show('巡检员删除成功', 'success');
                loadInspectorsData();
            } else {
                Toast.show(result.message || '删除失败', 'error');
            }
        } catch (error) {
            console.error('删除巡检员失败:', error);
            Toast.show('删除失败，请检查网络连接', 'error');
        }
    });
}

// ==================== 消息通知中心 ====================

// 消息轮询定时器
let messagePollingTimer = null;

// 绑定消息通知事件
function bindMessageEvents() {
    // 点击铃铛按钮切换下拉框
    elements.messageToggle?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleMessageDropdown();
    });

    // 点击下拉框外部关闭
    document.addEventListener('click', (e) => {
        if (elements.messageDropdown && !elements.messageDropdown.contains(e.target) &&
            elements.messageToggle && !elements.messageToggle.contains(e.target)) {
            hideMessageDropdown();
        }
    });

    // 全部已读按钮
    elements.markAllReadBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        markAllMessagesAsRead();
    });

    // 消息列表滚动加载更多
    elements.messageList?.addEventListener('scroll', debounce(handleMessageScroll, 200));
}

// 切换消息下拉框显示/隐藏
function toggleMessageDropdown() {
    if (!elements.messageDropdown) return;

    const isVisible = elements.messageDropdown.classList.contains('show');
    if (isVisible) {
        hideMessageDropdown();
    } else {
        showMessageDropdown();
    }
}

// 显示消息下拉框
function showMessageDropdown() {
    if (!elements.messageDropdown) return;

    elements.messageDropdown.classList.add('show');
    // 重置分页并加载消息
    state.messages.page = 1;
    state.messages.hasMore = true;
    loadMessages();
}

// 隐藏消息下拉框
function hideMessageDropdown() {
    if (!elements.messageDropdown) return;
    elements.messageDropdown.classList.remove('show');
}

// 开始消息轮询
function startMessagePolling() {
    // 每30秒刷新一次未读消息数
    messagePollingTimer = setInterval(() => {
        if (state.token) {
            loadUnreadMessageCount();
        }
    }, 30000);
}

// 停止消息轮询
function stopMessagePolling() {
    if (messagePollingTimer) {
        clearInterval(messagePollingTimer);
        messagePollingTimer = null;
    }
}

// 加载未读消息数
async function loadUnreadMessageCount() {
    try {
        const result = await messageAdminApi.getUnreadCount();
        if (api.isSuccess(result)) {
            state.messages.unreadCount = result.data?.count || 0;
            updateMessageBadge();
        }
    } catch (error) {
        console.error('加载未读消息数失败:', error);
    }
}

// 更新消息角标
function updateMessageBadge() {
    if (!elements.messageBadge) return;

    const count = state.messages.unreadCount;
    if (count > 0) {
        elements.messageBadge.textContent = count > 99 ? '99+' : count;
        elements.messageBadge.classList.remove('hidden');
    } else {
        elements.messageBadge.classList.add('hidden');
    }
}

// 加载消息列表
async function loadMessages() {
    if (!elements.messageList) return;

    // 第一页显示加载中
    if (state.messages.page === 1) {
        elements.messageList.innerHTML = '<div class="message-loading"><i class="fas fa-spinner fa-spin"></i> 加载中...</div>';
    }

    try {
        const result = await messageAdminApi.getList({
            page: state.messages.page,
            pageSize: state.messages.pageSize
        });

        if (api.isSuccess(result)) {
            // 后端返回的是 message_id，前端渲染与点击标记已读统一用 id
            const messages = (result.data?.list || []).map(m => ({ ...m, id: m.id ?? m.message_id }));
            // 分页总数在 pagination 信封里（老版本在顶层 total，兼容保留）
            const total = result.data?.pagination?.total || result.data?.total || 0;

            // 更新是否有更多数据
            state.messages.hasMore = messages.length === state.messages.pageSize;

            if (state.messages.page === 1) {
                state.messages.list = messages;
            } else {
                state.messages.list = [...state.messages.list, ...messages];
            }

            renderMessageList();
        } else {
            if (state.messages.page === 1) {
                elements.messageList.innerHTML = '<div class="message-empty">加载失败</div>';
            }
        }
    } catch (error) {
        console.error('加载消息列表失败:', error);
        if (state.messages.page === 1) {
            elements.messageList.innerHTML = '<div class="message-empty">加载失败</div>';
        }
    }
}

// 渲染消息列表
function renderMessageList() {
    if (!elements.messageList) return;

    const messages = state.messages.list;

    if (messages.length === 0) {
        elements.messageList.innerHTML = '<div class="message-empty"><i class="fas fa-inbox"></i><p>暂无消息</p></div>';
        return;
    }

    const html = messages.map(msg => `
        <div class="message-item ${msg.is_read ? '' : 'unread'}" data-id="${msg.id}" onclick="handleMessageClick(${msg.id})">
            <div class="message-icon ${msg.type || 'info'}">
                <i class="fas ${getMessageIcon(msg.type)}"></i>
            </div>
            <div class="message-content">
                <div class="message-title">${esc(msg.title || '系统通知')}</div>
                <div class="message-desc">${esc(msg.content || '')}</div>
                <div class="message-time">${formatMessageTime(msg.created_at)}</div>
            </div>
            ${!msg.is_read ? '<span class="message-unread-dot"></span>' : ''}
        </div>
    `).join('');

    const loadMoreHtml = state.messages.hasMore ?
        '<div class="message-load-more"><i class="fas fa-spinner fa-spin"></i> 加载更多...</div>' : '';

    elements.messageList.innerHTML = html + loadMoreHtml;
}

// 获取消息类型图标
function getMessageIcon(type) {
    const iconMap = {
        'inspection': 'fa-clipboard-check',
        'report': 'fa-exclamation-triangle',
        'lease': 'fa-file-contract',
        'system': 'fa-bell',
        'warning': 'fa-exclamation-circle',
        'success': 'fa-check-circle'
    };
    return iconMap[type] || 'fa-bell';
}

// 格式化消息时间
function formatMessageTime(time) {
    if (!time) return '-';
    const date = new Date(time);
    const now = new Date();
    const diff = now - date;

    // 小于1分钟
    if (diff < 60000) return '刚刚';
    // 小于1小时
    if (diff < 3600000) return `${Math.floor(diff / 60000)}分钟前`;
    // 小于24小时
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}小时前`;
    // 小于7天
    if (diff < 604800000) return `${Math.floor(diff / 86400000)}天前`;

    return date.toLocaleDateString('zh-CN');
}

// 处理消息点击
async function handleMessageClick(messageId) {
    const message = state.messages.list.find(m => m.id === messageId);
    if (!message) return;

    // 标记为已读
    if (!message.is_read) {
        await markMessageAsRead(messageId);
    }

    // 根据消息类型跳转
    if (message.link) {
        // 如果有链接，解析并跳转
        const link = message.link;
        if (link.startsWith('#')) {
            const page = link.substring(1);
            navigateTo(page);
            hideMessageDropdown();
        } else {
            window.open(link, '_blank');
        }
    } else if (message.type === 'inspection') {
        navigateTo('inspections');
        hideMessageDropdown();
    } else if (message.type === 'report') {
        navigateTo('reports');
        hideMessageDropdown();
    } else if (message.type === 'lease') {
        navigateTo('leases');
        hideMessageDropdown();
    }
}

// 标记单条消息为已读
async function markMessageAsRead(messageId) {
    try {
        const result = await messageAdminApi.markAsRead(messageId);
        if (api.isSuccess(result)) {
            // 更新本地状态
            const message = state.messages.list.find(m => m.id === messageId);
            if (message && !message.is_read) {
                message.is_read = true;
                state.messages.unreadCount = Math.max(0, state.messages.unreadCount - 1);
                updateMessageBadge();
                renderMessageList();
            }
        }
    } catch (error) {
        console.error('标记消息已读失败:', error);
    }
}

// 标记所有消息为已读
async function markAllMessagesAsRead() {
    try {
        const result = await messageAdminApi.markAllAsRead();
        if (api.isSuccess(result)) {
            // 更新本地状态
            state.messages.list.forEach(msg => msg.is_read = true);
            state.messages.unreadCount = 0;
            updateMessageBadge();
            renderMessageList();
            Toast.show('已全部标记为已读', 'success');
        } else {
            Toast.show(result.message || '操作失败', 'error');
        }
    } catch (error) {
        console.error('标记全部已读失败:', error);
        Toast.show('操作失败，请重试', 'error');
    }
}

// 处理消息列表滚动
function handleMessageScroll() {
    if (!elements.messageList) return;

    const { scrollTop, scrollHeight, clientHeight } = elements.messageList;
    // 距离底部50px时加载更多
    if (scrollHeight - scrollTop - clientHeight < 50 && state.messages.hasMore) {
        state.messages.page++;
        loadMessages();
    }
}

// 导出函数到全局
window.editArea = editArea;
window.deleteArea = deleteArea;
window.editSpace = editSpace;
window.deleteSpace = deleteSpace;
window.editLease = editLease;
window.renewLease = renewLease;
window.terminateLease = terminateLease;
window.viewInspection = viewInspection;
window.handleReport = handleReport;
window.viewReport = viewReport;
window.editCustomer = editCustomer;
window.viewCustomer = viewCustomer;
window.editInspector = editInspector;
window.resetInspectorPassword = resetInspectorPassword;
// 全局暴露：所有 onclick 使用的函数必须挂到 window，否则 inline onclick 找不到
window.resetCustomerPassword = resetCustomerPassword;
window.bindEditAreaFilterEvents = bindEditAreaFilterEvents;
window.approveLeaveRequest = approveLeaveRequest;
window.rejectLeaveRequest = rejectLeaveRequest;
window.cancelRental = cancelRental;
window.showCreateRentalModal = showCreateRentalModal;
window.renewLease = renewLease;
window.terminateLease = terminateLease;
window.viewInspection = viewInspection;
window.handleReport = handleReport;
window.viewReport = viewReport;
window.editCustomer = editCustomer;
window.viewCustomer = viewCustomer;
window.editInspector = editInspector;
window.resetInspectorPassword = resetInspectorPassword;
window.deleteInspector = deleteInspector;
window.bindMessageEvents = bindMessageEvents;
window.toggleMessageDropdown = toggleMessageDropdown;
window.showMessageDropdown = showMessageDropdown;
window.hideMessageDropdown = hideMessageDropdown;
window.startMessagePolling = startMessagePolling;
window.stopMessagePolling = stopMessagePolling;
window.loadUnreadMessageCount = loadUnreadMessageCount;
window.updateMessageBadge = updateMessageBadge;
window.loadMessages = loadMessages;
window.renderMessageList = renderMessageList;
window.markMessageAsRead = markMessageAsRead;
window.markAllMessagesAsRead = markAllMessagesAsRead;
window.handleMessageClick = handleMessageClick;
window.handleMessageScroll = handleMessageScroll;
window.onAssignmentModeChange = onAssignmentModeChange;
window.deleteInspector = deleteInspector;
window.handleMessageClick = handleMessageClick;
