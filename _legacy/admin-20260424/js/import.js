// 数据导入模块
const ImportModule = {
    // 导入状态
    isImporting: false,

    // API基础URL
    apiBaseUrl: '/api/admin',

    // 导入模板定义
    templates: {
        spaces: {
            name: '车位导入模板',
            filename: '车位导入模板.xlsx',
            headers: ['车位号', '区域', '位置描述', '状态'],
            example: [
                ['A-001', 'A区', 'A区入口第1个', '空闲'],
                ['A-002', 'A区', 'A区入口第2个', '已租赁'],
                ['B-001', 'B区', 'B区中间位置', '空闲']
            ],
            required: ['车位号', '区域'],
            validations: {
                '状态': (val) => ['空闲', '已租赁', '维修中', '停用'].includes(val)
            },
            apiEndpoint: '/spaces/batch-import'
        },
        customers: {
            name: '客户导入模板',
            filename: '客户导入模板.xlsx',
            headers: ['姓名', '手机号', '车牌号', '车位号', '签约天数', '开始日期'],
            example: [
                ['张三', '13800138000', '辽A12345', 'A-001', '365', '2024-01-01'],
                ['李四', '13900139000', '辽B67890', 'B-002', '180', '2024-01-15']
            ],
            required: ['姓名', '手机号', '车位号', '签约天数'],
            validations: {
                '手机号': (val) => /^1[3-9]\d{9}$/.test(val),
                '签约天数': (val) => parseInt(val) > 0,
                '开始日期': (val) => /^\d{4}-\d{2}-\d{2}$/.test(val)
            },
            apiEndpoint: '/customers/batch-import'
        }
    },

    // 下载导入模板
    downloadTemplate: function(type) {
        const template = this.templates[type];
        if (!template) {
            Toast.show('模板类型不存在', 'error');
            return;
        }

        // 创建CSV内容
        let csvContent = '\uFEFF';

        // 添加说明行
        csvContent += '# ' + template.name + '\n';
        csvContent += '# 必填字段: ' + template.required.join(', ') + '\n';
        csvContent += '# 填写说明:\n';
        if (type === 'spaces') {
            csvContent += '# - 状态可选值: 空闲, 已租赁, 维修中, 停用\n';
        } else if (type === 'customers') {
            csvContent += '# - 手机号必须是11位数字\n';
            csvContent += '# - 签约天数必须是正整数\n';
            csvContent += '# - 开始日期格式: YYYY-MM-DD\n';
        }
        csvContent += '\n';

        // 表头
        csvContent += template.headers.join(',') + '\n';

        // 示例数据
        template.example.forEach(row => {
            csvContent += row.join(',') + '\n';
        });

        // 下载文件
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = template.filename.replace('.xlsx', '.csv');
        link.click();

        Toast.show('模板下载成功', 'success');
    },

    // 解析CSV文件
    parseCSV: function(content) {
        const lines = content.split('\n');
        const data = [];
        let headers = [];

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            // 跳过空行和注释行
            if (!line || line.startsWith('#')) continue;

            // 解析CSV行（处理引号内的逗号）
            const row = this.parseCSVLine(line);

            if (headers.length === 0) {
                headers = row;
            } else {
                const obj = {};
                headers.forEach((header, index) => {
                    obj[header] = row[index] || '';
                });
                data.push(obj);
            }
        }

        return { headers, data };
    },

    // 解析CSV行
    parseCSVLine: function(line) {
        const result = [];
        let current = '';
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const char = line[i];

            if (char === '"') {
                if (inQuotes && line[i + 1] === '"') {
                    current += '"';
                    i++; // 跳过下一个引号
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                result.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }

        result.push(current.trim());
        return result;
    },

    // 验证数据
    validateData: function(type, data) {
        const template = this.templates[type];
        const errors = [];
        const validData = [];

        data.forEach((row, index) => {
            const rowErrors = [];

            // 检查必填字段
            template.required.forEach(field => {
                if (!row[field] || row[field].toString().trim() === '') {
                    rowErrors.push(`第${index + 1}行: ${field} 为必填项`);
                }
            });

            // 执行字段验证
            Object.keys(template.validations).forEach(field => {
                if (row[field] && !template.validations[field](row[field])) {
                    rowErrors.push(`第${index + 1}行: ${field} 格式不正确`);
                }
            });

            if (rowErrors.length > 0) {
                errors.push(...rowErrors);
            } else {
                validData.push(row);
            }
        });

        return { valid: errors.length === 0, errors, validData };
    },

    // 显示导入Modal
    showImportModal: function(type) {
        const template = this.templates[type];
        if (!template) return;

        const content = `
            <div class="import-steps">
                <div class="import-step">
                    <div class="step-number">1</div>
                    <div class="step-content">
                        <div class="step-title">下载模板</div>
                        <div class="step-desc">下载标准模板，按照格式填写数据</div>
                        <button class="btn btn-secondary btn-sm" onclick="ImportModule.downloadTemplate('${type}')">
                            <i class="fas fa-download"></i> 下载${template.name}
                        </button>
                    </div>
                </div>

                <div class="import-step">
                    <div class="step-number">2</div>
                    <div class="step-content">
                        <div class="step-title">填写数据</div>
                        <div class="step-desc">必填字段: ${template.required.join(', ')}</div>
                    </div>
                </div>

                <div class="import-step">
                    <div class="step-number">3</div>
                    <div class="step-content">
                        <div class="step-title">上传文件</div>
                        <div class="upload-area" id="upload-area">
                            <i class="fas fa-cloud-upload-alt"></i>
                            <p>拖拽文件到此处，或 <span class="upload-link">点击上传</span></p>
                            <p class="upload-hint">支持 .csv 格式文件</p>
                            <input type="file" id="import-file" accept=".csv" style="display: none;">
                        </div>
                    </div>
                </div>
            </div>

            <div id="import-preview" class="import-preview" style="display: none;">
                <div class="preview-header">
                    <h4>数据预览</h4>
                    <span class="preview-count" id="preview-count"></span>
                </div>
                <div class="preview-table-wrapper">
                    <table class="table preview-table" id="preview-table">
                        <thead></thead>
                        <tbody></tbody>
                    </table>
                </div>
                <div class="preview-result" id="preview-result"></div>
            </div>
        `;

        Modal.show('批量导入', content, {
            confirmText: '确认导入',
            showCancel: true,
            onConfirm: () => {
                const previewDiv = document.getElementById('import-preview');
                if (previewDiv.style.display === 'none') {
                    Toast.show('请先上传文件', 'error');
                    return false;
                }

                // 执行导入
                this.executeImport(type);
                return false; // 阻止Modal自动关闭，等待导入完成
            }
        });

        // 绑定上传事件
        setTimeout(() => {
            this.bindUploadEvents(type);
        }, 100);
    },

    // 绑定上传事件
    bindUploadEvents: function(type) {
        const uploadArea = document.getElementById('upload-area');
        const fileInput = document.getElementById('import-file');

        if (!uploadArea || !fileInput) return;

        // 点击上传
        uploadArea.addEventListener('click', (e) => {
            if (e.target.tagName !== 'INPUT') {
                fileInput.click();
            }
        });

        // 文件选择
        fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                this.handleFileUpload(type, file);
            }
        });

        // 拖拽上传
        uploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadArea.classList.add('dragover');
        });

        uploadArea.addEventListener('dragleave', () => {
            uploadArea.classList.remove('dragover');
        });

        uploadArea.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadArea.classList.remove('dragover');
            const file = e.dataTransfer.files[0];
            if (file && file.name.endsWith('.csv')) {
                this.handleFileUpload(type, file);
            } else {
                Toast.show('请上传CSV格式文件', 'error');
            }
        });
    },

    // 处理文件上传
    handleFileUpload: function(type, file) {
        const reader = new FileReader();

        reader.onload = (e) => {
            const content = e.target.result;
            const { headers, data } = this.parseCSV(content);

            // 验证数据
            const validation = this.validateData(type, data);

            // 显示预览
            this.showPreview(headers, data, validation);

            // 存储待导入数据
            this.pendingData = validation.validData;
            this.pendingType = type;
            this.pendingFile = file;
        };

        reader.readAsText(file, 'UTF-8');
    },

    // 显示预览
    showPreview: function(headers, data, validation) {
        const previewDiv = document.getElementById('import-preview');
        const countSpan = document.getElementById('preview-count');
        const table = document.getElementById('preview-table');
        const resultDiv = document.getElementById('preview-result');

        previewDiv.style.display = 'block';
        countSpan.textContent = `共 ${data.length} 条数据`;

        // 渲染表头
        table.querySelector('thead').innerHTML = `
            <tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>
        `;

        // 渲染数据（最多显示5行）
        const displayData = data.slice(0, 5);
        table.querySelector('tbody').innerHTML = displayData.map(row => `
            <tr>${headers.map(h => `<td>${row[h] || '-'}</td>`).join('')}</tr>
        `).join('');

        if (data.length > 5) {
            table.querySelector('tbody').innerHTML += `
                <tr><td colspan="${headers.length}" class="text-center" style="color: #999;">...还有 ${data.length - 5} 条数据</td></tr>
            `;
        }

        // 显示验证结果
        if (validation.valid) {
            resultDiv.innerHTML = `
                <div class="result-success">
                    <i class="fas fa-check-circle"></i>
                    <span>验证通过，可导入 ${validation.validData.length} 条数据</span>
                </div>
            `;
        } else {
            resultDiv.innerHTML = `
                <div class="result-error">
                    <div class="error-title">
                        <i class="fas fa-exclamation-triangle"></i>
                        <span>验证失败，发现 ${validation.errors.length} 个问题</span>
                    </div>
                    <div class="error-list">
                        ${validation.errors.slice(0, 5).map(e => `<div class="error-item">${e}</div>`).join('')}
                        ${validation.errors.length > 5 ? `<div class="error-more">...还有 ${validation.errors.length - 5} 个问题</div>` : ''}
                    </div>
                </div>
            `;
        }
    },

    // 执行导入
    executeImport: async function(type) {
        if (this.isImporting) {
            Toast.show('正在导入中，请稍候...', 'warning');
            return;
        }

        if (!this.pendingData || this.pendingData.length === 0) {
            Toast.show('没有可导入的数据', 'error');
            return;
        }

        const template = this.templates[type];
        if (!template) {
            Toast.show('导入类型不存在', 'error');
            return;
        }

        this.isImporting = true;
        Toast.show(`正在导入 ${this.pendingData.length} 条数据...`, 'info');

        try {
            // 创建FormData对象
            const formData = new FormData();

            // 添加文件
            if (this.pendingFile) {
                formData.append('file', this.pendingFile);
            }

            // 添加JSON数据
            formData.append('data', JSON.stringify(this.pendingData));

            // 调用后端导入API
            const response = await fetch(`${this.apiBaseUrl}${template.apiEndpoint}`, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                throw new Error(`导入失败: ${response.statusText}`);
            }

            const result = await response.json();

            // 显示导入结果
            this.showImportResult(result);

            // 根据类型刷新对应列表
            if (type === 'spaces' && typeof loadSpacesData === 'function') {
                loadSpacesData();
            } else if (type === 'customers' && typeof loadCustomersData === 'function') {
                loadCustomersData();
            }

        } catch (error) {
            console.error('导入失败:', error);
            Toast.show('导入失败: ' + error.message, 'error');
        } finally {
            this.isImporting = false;
        }
    },

    // 显示导入结果
    showImportResult: function(result) {
        const { success = 0, failed = 0, total = 0, errors = [] } = result;

        let content = `
            <div class="import-result">
                <div class="result-summary">
                    <div class="result-item success">
                        <span class="result-label">成功导入:</span>
                        <span class="result-value">${success} 条</span>
                    </div>
                    <div class="result-item ${failed > 0 ? 'error' : ''}">
                        <span class="result-label">导入失败:</span>
                        <span class="result-value">${failed} 条</span>
                    </div>
                    <div class="result-item">
                        <span class="result-label">总计:</span>
                        <span class="result-value">${total} 条</span>
                    </div>
                </div>
        `;

        if (errors.length > 0) {
            content += `
                <div class="error-details">
                    <h4>错误详情:</h4>
                    <div class="error-list">
                        ${errors.slice(0, 10).map(err => `
                            <div class="error-item">
                                <span class="error-row">第 ${err.row || '-'} 行:</span>
                                <span class="error-message">${err.message || err}</span>
                            </div>
                        `).join('')}
                        ${errors.length > 10 ? `<div class="error-more">...还有 ${errors.length - 10} 个错误</div>` : ''}
                    </div>
                </div>
            `;
        }

        content += '</div>';

        Modal.show('导入结果', content, {
            confirmText: '确定',
            onConfirm: () => {
                // 清空待导入数据
                this.pendingData = null;
                this.pendingType = null;
                this.pendingFile = null;
                Modal.hide();
            }
        });

        if (failed === 0) {
            Toast.show(`成功导入 ${success} 条数据`, 'success');
        } else {
            Toast.show(`导入完成，成功 ${success} 条，失败 ${failed} 条`, 'warning');
        }
    }
};

// 导出到全局
window.ImportModule = ImportModule;
