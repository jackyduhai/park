// UI 组件库

// Toast 提示组件
const Toast = {
    show(message, type = 'success', duration = 3000) {
        const toast = document.getElementById('toast');
        const icon = toast.querySelector('i');
        const msg = document.getElementById('toast-message');
        
        // 设置图标
        const icons = {
            success: 'fa-check-circle',
            error: 'fa-times-circle',
            warning: 'fa-exclamation-triangle',
            info: 'fa-info-circle'
        };
        
        const colors = {
            success: '#52c41a',
            error: '#f5222d',
            warning: '#faad14',
            info: '#1890ff'
        };
        
        icon.className = `fas ${icons[type]}`;
        icon.style.color = colors[type];
        msg.textContent = message;
        
        toast.classList.remove('hidden');
        toast.classList.add('show');
        
        setTimeout(() => {
            toast.classList.add('hidden');
            toast.classList.remove('show');
        }, duration);
    }
};

// Modal 模态框组件
const Modal = {
    show(title, content, options = {}) {
        const modal = document.getElementById('modal');
        const titleEl = document.getElementById('modal-title');
        const bodyEl = document.getElementById('modal-body');
        const confirmBtn = document.getElementById('modal-confirm');
        const cancelBtn = document.getElementById('modal-cancel');
        const closeBtn = modal.querySelector('.modal-close');
        const overlay = modal.querySelector('.modal-overlay');
        
        titleEl.textContent = title;
        bodyEl.innerHTML = content;
        
        // 配置按钮
        if (options.showCancel === false) {
            cancelBtn.style.display = 'none';
        } else {
            cancelBtn.style.display = 'inline-flex';
        }
        
        if (options.confirmText) {
            confirmBtn.textContent = options.confirmText;
        } else {
            confirmBtn.textContent = '确定';
        }

        // 每次打开重置确认按钮状态，避免上一次的「提交中」文案与 busy 标记残留
        confirmBtn.dataset.busy = '';
        confirmBtn.disabled = false;
        
        modal.classList.remove('hidden');
        modal.classList.add('show');
        
        // 绑定确认事件
        confirmBtn.onclick = async () => {
            // 防连点：onConfirm 基本是异步请求，双击会重复提交（如重复创建租赁）
            if (confirmBtn.dataset.busy === '1') return;

            if (options.onConfirm) {
                confirmBtn.dataset.busy = '1';
                const originalText = confirmBtn.textContent;
                confirmBtn.disabled = true;
                confirmBtn.textContent = options.loadingText || '处理中...';

                try {
                    // 如果 onConfirm 返回 false，则不关闭弹窗
                    const result = await options.onConfirm();
                    if (result === false) {
                        return; // 不关闭弹窗
                    }
                } catch (err) {
                    // 异常时不关闭弹窗，让用户看到当前状态并重试
                    console.error('[Modal] onConfirm 执行失败:', err);
                    return;
                } finally {
                    confirmBtn.dataset.busy = '';
                    confirmBtn.disabled = false;
                    confirmBtn.textContent = originalText;
                }
            }
            if (options.autoClose !== false) {
                this.hide();
            }
        };
        
        // 绑定取消事件
        cancelBtn.onclick = () => {
            if (options.onCancel) {
                options.onCancel();
            }
            this.hide();
        };
        
        // 绑定关闭按钮事件
        if (closeBtn) {
            closeBtn.onclick = () => {
                if (options.onCancel) {
                    options.onCancel();
                }
                this.hide();
            };
        }
        
        // 绑定点击遮罩关闭事件
        if (overlay) {
            overlay.onclick = () => {
                if (options.onCancel) {
                    options.onCancel();
                }
                this.hide();
            };
        }
    },
    
    hide() {
        const modal = document.getElementById('modal');
        modal.classList.add('hidden');
        modal.classList.remove('show');
    }
};

// Loading 加载组件
const Loading = {
    show(container = document.body) {
        let loadingEl = container.querySelector('.loading-overlay');
        
        if (!loadingEl) {
            loadingEl = document.createElement('div');
            loadingEl.className = 'loading-overlay';
            loadingEl.innerHTML = `
                <div class="loading-spinner">
                    <i class="fas fa-spinner fa-spin"></i>
                    <span>加载中...</span>
                </div>
            `;
            container.appendChild(loadingEl);
        }
        
        loadingEl.style.display = 'flex';
    },
    
    hide(container = document.body) {
        const loadingEl = container.querySelector('.loading-overlay');
        if (loadingEl) {
            loadingEl.style.display = 'none';
        }
    }
};

// Confirm 确认对话框
const Confirm = {
    show(message, onConfirm, onCancel) {
        const content = `
            <div class="confirm-content">
                <i class="fas fa-question-circle" style="font-size: 48px; color: #faad14; margin-bottom: 16px;"></i>
                <p style="font-size: 16px; color: #262626;">${message}</p>
            </div>
        `;
        
        Modal.show('确认操作', content, {
            confirmText: '确定',
            onConfirm: () => {
                if (onConfirm) onConfirm();
            },
            onCancel: () => {
                if (onCancel) onCancel();
            }
        });
    }
};

// Empty 空状态组件
const Empty = {
    render(message = '暂无数据', subMessage = '') {
        return `
            <div class="empty-state">
                <i class="fas fa-inbox"></i>
                <p>${message}</p>
                ${subMessage ? `<p style="color: #8c8c8c; font-size: 14px;">${subMessage}</p>` : ''}
            </div>
        `;
    }
};

// Pagination 分页组件
const Pagination = {
    // 存储当前分页的回调函数
    callbacks: {},
    
    render(currentPage, totalPages, totalItems, onPageChange, type = 'default') {
        if (totalPages <= 1) return '';
        
        // 存储回调函数，使用类型作为key
        this.callbacks[type] = onPageChange;
        
        let html = '<div class="pagination" data-type="' + type + '">';
        
        // 上一页
        html += `
            <button ${currentPage === 1 ? 'disabled' : ''} data-page="${currentPage - 1}">
                <i class="fas fa-chevron-left"></i>
            </button>
        `;
        
        // 页码
        const maxButtons = 5;
        let startPage = Math.max(1, currentPage - Math.floor(maxButtons / 2));
        let endPage = Math.min(totalPages, startPage + maxButtons - 1);
        
        if (endPage - startPage < maxButtons - 1) {
            startPage = Math.max(1, endPage - maxButtons + 1);
        }
        
        if (startPage > 1) {
            html += `<button data-page="1">1</button>`;
            if (startPage > 2) {
                html += `<span>...</span>`;
            }
        }
        
        for (let i = startPage; i <= endPage; i++) {
            html += `
                <button class="${i === currentPage ? 'active' : ''}" data-page="${i}">
                    ${i}
                </button>
            `;
        }
        
        if (endPage < totalPages) {
            if (endPage < totalPages - 1) {
                html += `<span>...</span>`;
            }
            html += `<button data-page="${totalPages}">${totalPages}</button>`;
        }
        
        // 下一页
        html += `
            <button ${currentPage === totalPages ? 'disabled' : ''} data-page="${currentPage + 1}">
                <i class="fas fa-chevron-right"></i>
            </button>
        `;
        
        html += `<span class="pagination-info">共 ${totalItems} 条</span>`;
        html += '</div>';
        
        // 使用 setTimeout 确保DOM渲染后绑定事件
        setTimeout(() => this.bindEvents(type), 0);
        
        return html;
    },
    
    bindEvents(type) {
        const container = document.querySelector(`.pagination[data-type="${type}"]`);
        if (!container) return;
        
        container.addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (!button || button.disabled) return;
            
            const page = parseInt(button.dataset.page);
            if (page && this.callbacks[type]) {
                this.callbacks[type](page);
            }
        });
    },
    
    goTo(page, callback) {
        if (callback && typeof callback === 'function') {
            callback(page);
        }
    }
};

// Form 表单验证
const FormValidator = {
    validate(formData, rules) {
        const errors = {};
        
        for (const field in rules) {
            const value = formData[field];
            const fieldRules = rules[field];
            
            for (const rule of fieldRules) {
                const error = this.checkRule(field, value, rule);
                if (error) {
                    errors[field] = error;
                    break;
                }
            }
        }
        
        return {
            valid: Object.keys(errors).length === 0,
            errors
        };
    },
    
    checkRule(field, value, rule) {
        switch (rule.type) {
            case 'required':
                if (!value || value.trim() === '') {
                    return rule.message || '此项必填';
                }
                break;
            case 'phone':
                if (value && !/^1[3-9]\d{9}$/.test(value)) {
                    return rule.message || '手机号格式不正确';
                }
                break;
            case 'email':
                if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
                    return rule.message || '邮箱格式不正确';
                }
                break;
            case 'min':
                if (value && value.length < rule.value) {
                    return rule.message || `最少${rule.value}个字符`;
                }
                break;
            case 'max':
                if (value && value.length > rule.value) {
                    return rule.message || `最多${rule.value}个字符`;
                }
                break;
            case 'pattern':
                if (value && !rule.value.test(value)) {
                    return rule.message || '格式不正确';
                }
                break;
        }
        return null;
    }
};

// 导出组件
window.Toast = Toast;
window.Modal = Modal;
window.Loading = Loading;
window.Confirm = Confirm;
window.Empty = Empty;
window.Pagination = Pagination;
window.FormValidator = FormValidator;
