// 数据导出模块
const ExportModule = {
    // 导出loading状态
    isExporting: false,

    // API基础URL
    apiBaseUrl: '/api/admin',

    // 构造带鉴权的请求头
    // 关键：导出接口受 admin 中间件保护，不带 Bearer token 会 401，
    // 前端只看到「导出失败: Unauthorized」，排查成本很高。
    buildHeaders: function(format) {
        const headers = {
            'Accept': format === 'csv'
                ? 'text/csv'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        };
        const token = localStorage.getItem('token');
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }
        return headers;
    },

    // 导出巡检记录
    exportInspections: async function(options = {}) {
        if (this.isExporting) {
            Toast.show('正在导出中，请稍候...', 'warning');
            return;
        }

        const {
            filename = '巡检记录',
            dateRange = null,
            format = 'excel'
        } = options;

        this.isExporting = true;
        Toast.show('正在准备导出...', 'info');

        try {
            // 构建查询参数
            const params = new URLSearchParams();
            if (dateRange) {
                // 后端 InspectionController@export 校验的字段名是 start_date / end_date
                params.append('start_date', dateRange.start);
                params.append('end_date', dateRange.end);
            }

            // 调用后端导出API
            const response = await fetch(`${this.apiBaseUrl}/inspections/export?${params.toString()}`, {
                method: 'GET',
                headers: this.buildHeaders(format)
            });

            if (!response.ok) {
                throw new Error(`导出失败: ${response.statusText}`);
            }

            // 获取文件Blob
            const blob = await response.blob();

            // 处理文件下载
            this.downloadBlob(blob, filename, format);

            Toast.show('导出成功', 'success');
        } catch (error) {
            console.error('导出巡检记录失败:', error);
            Toast.show('导出失败: ' + error.message, 'error');
        } finally {
            this.isExporting = false;
        }
    },

    // 导出客户数据
    exportCustomers: async function(options = {}) {
        if (this.isExporting) {
            Toast.show('正在导出中，请稍候...', 'warning');
            return;
        }

        const {
            filename = '客户列表',
            format = 'excel'
        } = options;

        this.isExporting = true;
        Toast.show('正在准备导出...', 'info');

        try {
            // 构建查询参数
            const params = new URLSearchParams();

            // 调用后端导出API
            const response = await fetch(`${this.apiBaseUrl}/customers/export?${params.toString()}`, {
                method: 'GET',
                headers: this.buildHeaders(format)
            });

            if (!response.ok) {
                throw new Error(`导出失败: ${response.statusText}`);
            }

            // 获取文件Blob
            const blob = await response.blob();

            // 处理文件下载
            this.downloadBlob(blob, filename, format);

            Toast.show('导出成功', 'success');
        } catch (error) {
            console.error('导出客户数据失败:', error);
            Toast.show('导出失败: ' + error.message, 'error');
        } finally {
            this.isExporting = false;
        }
    },

    // 导出车位数据
    exportSpaces: async function(options = {}) {
        if (this.isExporting) {
            Toast.show('正在导出中，请稍候...', 'warning');
            return;
        }

        const {
            filename = '车位列表',
            format = 'excel'
        } = options;

        this.isExporting = true;
        Toast.show('正在准备导出...', 'info');

        try {
            // 构建查询参数
            const params = new URLSearchParams();

            // 调用后端导出API
            const response = await fetch(`${this.apiBaseUrl}/spaces/export?${params.toString()}`, {
                method: 'GET',
                headers: this.buildHeaders(format)
            });

            if (!response.ok) {
                throw new Error(`导出失败: ${response.statusText}`);
            }

            // 获取文件Blob
            const blob = await response.blob();

            // 处理文件下载
            this.downloadBlob(blob, filename, format);

            Toast.show('导出成功', 'success');
        } catch (error) {
            console.error('导出车位数据失败:', error);
            Toast.show('导出失败: ' + error.message, 'error');
        } finally {
            this.isExporting = false;
        }
    },

    // 处理Blob文件下载
    downloadBlob: function(blob, filename, format) {
        // 确定文件扩展名和MIME类型
        const ext = format === 'csv' ? 'csv' : 'xlsx';
        const mimeType = format === 'csv'
            ? 'text/csv;charset=utf-8;'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

        // 创建Blob对象
        const fileBlob = new Blob([blob], { type: mimeType });

        // 创建下载链接
        const url = URL.createObjectURL(fileBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${filename}_${this.getCurrentDate()}.${ext}`;

        // 触发下载
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        // 释放URL对象
        URL.revokeObjectURL(url);
    },

    // 获取当前日期字符串
    getCurrentDate: function() {
        const now = new Date();
        return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    },

    // 显示导出选项Modal
    showExportModal: function(type, data) {
        const typeMap = {
            inspections: { title: '导出巡检记录', handler: this.exportInspections.bind(this) },
            customers: { title: '导出客户数据', handler: this.exportCustomers.bind(this) },
            spaces: { title: '导出车位数据', handler: this.exportSpaces.bind(this) }
        };

        const config = typeMap[type];
        if (!config) return;

        const today = new Date();
        const lastMonth = new Date(today);
        lastMonth.setDate(lastMonth.getDate() - 30);

        const content = `
            <div class="form-group">
                <label>导出格式</label>
                <div class="radio-group">
                    <label class="radio-label">
                        <input type="radio" name="export-format" value="excel" checked>
                        <span>Excel (.xlsx)</span>
                    </label>
                    <label class="radio-label">
                        <input type="radio" name="export-format" value="csv">
                        <span>CSV (.csv)</span>
                    </label>
                </div>
            </div>
            ${type === 'inspections' ? `
            <div class="form-group">
                <label>日期范围（可选）</label>
                <div class="form-row">
                    <input type="date" id="export-start-date" value="${getLocalDateStr(0, lastMonth)}">
                    <span style="padding: 0 8px;">至</span>
                    <input type="date" id="export-end-date" value="${getLocalDateStr(0, today)}">
                </div>
            </div>
            ` : ''}
            <div class="form-group">
                <label>数据量</label>
                <p class="form-text">共 ${data ? data.length : '全部'} 条记录</p>
            </div>
        `;

        Modal.show(config.title, content, {
            confirmText: '导出',
            onConfirm: () => {
                const format = document.querySelector('input[name="export-format"]:checked').value;
                const options = { format };

                if (type === 'inspections') {
                    const startDate = document.getElementById('export-start-date')?.value;
                    const endDate = document.getElementById('export-end-date')?.value;
                    // 前端先校验区间（起止顺序 + 长度上限），避免把必然 422 的请求发出去
                    const rangeError = validateDateRange(startDate, endDate);
                    if (rangeError) {
                        Toast.show(rangeError, 'error');
                        return false;
                    }
                    options.dateRange = { start: startDate, end: endDate };
                }

                config.handler(options);
            }
        });
    }
};

// 导出到全局
window.ExportModule = ExportModule;
