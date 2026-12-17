/**
 * 格式化工具函数
 * 提供日期、车牌号、金额等格式化功能
 */

/**
 * 格式化车牌号
 * 支持普通车牌、新能源车牌、港澳车牌等
 * @param {string} plate - 原始车牌号
 * @returns {string} 格式化后的车牌号
 */
function formatPlateNumber(plate) {
  if (!plate) return '';
  
  // 移除所有空格和特殊字符
  plate = plate.toUpperCase().replace(/[^A-Z0-9\u4e00-\u9fa5]/g, '');
  
  // 普通蓝牌/黄牌：省份简称 + 城市代码 + 5位号码
  // 新能源绿牌：省份简称 + 城市代码 + 6位号码
  // 港澳车牌：特殊格式
  
  const provinceMatch = plate.match(/^([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼])([A-Z])/);
  
  if (provinceMatch) {
    const province = provinceMatch[1];
    const city = provinceMatch[2];
    const number = plate.substring(2);
    
    // 移除所有空格和点号，返回紧凑格式
    return `${province}${city}${number}`;
  }
  
  // 港澳车牌
  if (plate.includes('港') || plate.includes('澳')) {
    return plate;
  }
  
  return plate;
}

/**
 * 验证车牌号格式
 * @param {string} plate - 车牌号
 * @returns {boolean} 是否有效
 */
function validatePlateNumber(plate) {
  if (!plate) return false;
  
  plate = plate.toUpperCase().replace(/\s/g, '');
  
  const normalPlate = /^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-HJ-NP-Z0-9]{4}[A-HJ-NP-Z0-9挂学警港澳]$/;
  const newEnergyPlate = /^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z]([DF]|[A-HJ-NP-Z0-9])[A-HJ-NP-Z0-9]{4}[A-HJ-NP-Z0-9]$/;
  const wujingPlate = /^WJ[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼]?[0-9]{4}[TDSXBJ]$/;
  const junChePlate = /^[A-Z]{2}[0-9]{5}$/;
  
  return normalPlate.test(plate) || 
         newEnergyPlate.test(plate) || 
         wujingPlate.test(plate) || 
         junChePlate.test(plate);
}

/**
 * 安全解析日期
 *
 * 统一日期解析口径，避免两个历史坑：
 * 1. iOS 会把 '2026-09-12' 这种 date-only 串按 UTC 解析，东八区显示会差一天
 *    → 手动 split 解析
 * 2. 无效输入返回 Invalid Date → 统一返回 null，由调用方决定回退策略
 *
 * @param {Date|string|number} date
 * @returns {Date|null}
 */
function toDate(date) {
  if (date === null || date === undefined || date === '') return null;

  if (date instanceof Date) {
    return isNaN(date.getTime()) ? null : date;
  }

  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, d] = date.split('-').map(Number);
    const parsed = new Date(y, m - 1, d);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(date);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 格式化日期
 * @param {Date|string|number} date - 日期
 * @param {string} format - 格式模板（占位符：YYYY MM M DD D HH mm ss）
 * @returns {string} 格式化后的日期字符串
 */
function formatDate(date, format = 'YYYY-MM-DD HH:mm') {
  const d = toDate(date);
  if (!d) return '';

  return applyFormat(d, format);
}

/**
 * 按北京时间（Asia/Shanghai）格式化日期
 *
 * 服务器返回的是 UTC 时间串，直接用设备本地时区展示，在跨时区或跨零点时会出现
 * 与后台不一致的显示。统一在这里折算到北京时间。
 *
 * @param {Date|string|number} date
 * @param {string} format - 占位符：YYYY MM M DD D HH mm ss
 * @returns {string} 无效输入返回空串
 */
function formatBeijing(date, format = 'YYYY-MM-DD HH:mm') {
  const d = toDate(date);
  if (!d) return '';

  // 把 UTC 时刻换算成北京时间挂钟读数，再用本地 getter 取值
  const shifted = new Date(d.getTime() + 8 * 60 * 60 * 1000);

  return applyFormat({
    getFullYear: () => shifted.getUTCFullYear(),
    getMonth: () => shifted.getUTCMonth(),
    getDate: () => shifted.getUTCDate(),
    getHours: () => shifted.getUTCHours(),
    getMinutes: () => shifted.getUTCMinutes(),
    getSeconds: () => shifted.getUTCSeconds(),
  }, format);
}

/**
 * 按格式模板渲染。
 * YYYY / MM / DD / HH / mm / ss 补零，M / D 不补零（用于「4月19日」这类展示）。
 */
function applyFormat(d, format) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const seconds = String(d.getSeconds()).padStart(2, '0');

  return format
    .replace('YYYY', year)
    .replace('MM', month)
    .replace('M', String(parseInt(month, 10)))
    .replace('DD', day)
    .replace('D', String(parseInt(day, 10)))
    .replace('HH', hours)
    .replace('mm', minutes)
    .replace('ss', seconds);
}

/**
 * 格式化日期为相对时间
 * @param {Date|string|number} date - 日期
 * @returns {string} 相对时间描述
 */
function formatRelativeTime(date) {
  const d = toDate(date);
  if (!d) return '';
  
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const week = 7 * day;
  const month = 30 * day;
  
  if (diff < minute) {
    return '刚刚';
  } else if (diff < hour) {
    return Math.floor(diff / minute) + '分钟前';
  } else if (diff < day) {
    return Math.floor(diff / hour) + '小时前';
  } else if (diff < week) {
    return Math.floor(diff / day) + '天前';
  } else if (diff < month) {
    return Math.floor(diff / week) + '周前';
  } else {
    return formatDate(date, 'YYYY-MM-DD');
  }
}

/**
 * 格式化金额
 * @param {number} amount - 金额
 * @param {number} decimals - 小数位数
 * @returns {string} 格式化后的金额
 */
function formatAmount(amount, decimals = 2) {
  if (amount === null || amount === undefined) return '0.00';
  
  const num = parseFloat(amount);
  if (isNaN(num)) return '0.00';
  
  return num.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 格式化手机号
 * @param {string} phone - 手机号
 * @returns {string} 格式化后的手机号
 */
function formatPhone(phone) {
  if (!phone) return '';
  
  phone = String(phone).replace(/\D/g, '');
  
  if (phone.length === 11) {
    return phone.replace(/(\d{3})(\d{4})(\d{4})/, '$1 $2 $3');
  }
  
  return phone;
}

/**
 * 隐藏手机号中间四位
 * @param {string} phone - 手机号
 * @returns {string} 隐藏后的手机号
 */
function hidePhone(phone) {
  if (!phone) return '';
  
  phone = String(phone).replace(/\D/g, '');
  
  if (phone.length === 11) {
    return phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2');
  }
  
  return phone;
}

/**
 * 格式化文件大小
 * @param {number} bytes - 字节数
 * @returns {string} 格式化后的大小
 */
function formatFileSize(bytes) {
  if (bytes === 0) return '0 B';
  
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * 格式化持续时间
 * @param {number} minutes - 分钟数
 * @returns {string} 格式化后的时间
 */
function formatDuration(minutes) {
  if (!minutes || minutes <= 0) return '0分钟';
  
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  
  if (hours === 0) {
    return `${mins}分钟`;
  } else if (mins === 0) {
    return `${hours}小时`;
  } else {
    return `${hours}小时${mins}分钟`;
  }
}

/**
 * 格式化百分比
 * @param {number} value - 数值（0-1或0-100）
 * @param {number} decimals - 小数位数
 * @returns {string} 格式化后的百分比
 */
function formatPercent(value, decimals = 1) {
  if (value === null || value === undefined) return '0%';
  
  let num = parseFloat(value);
  if (isNaN(num)) return '0%';
  
  if (num < 1) {
    num = num * 100;
  }
  
  return num.toFixed(decimals) + '%';
}

/**
 * 格式化状态文本
 * @param {string|number} status - 状态码
 * @param {Object} statusMap - 状态映射表
 * @returns {string} 状态文本
 */
function formatStatus(status, statusMap) {
  return statusMap[status] || '未知状态';
}

/**
 * 格式化地址
 * @param {Object} address - 地址对象
 * @returns {string} 格式化后的地址
 */
function formatAddress(address) {
  if (!address) return '';
  
  const { province, city, district, detail } = address;
  const parts = [province, city, district, detail].filter(Boolean);
  
  return parts.join('');
}

/**
 * 截取字符串
 * @param {string} str - 字符串
 * @param {number} length - 最大长度
 * @param {string} suffix - 后缀
 * @returns {string} 截取后的字符串
 */
function truncate(str, length = 20, suffix = '...') {
  if (!str) return '';
  
  if (str.length <= length) {
    return str;
  }
  
  return str.substring(0, length) + suffix;
}

/**
 * 去除字符串中的HTML标签
 * @param {string} html - HTML字符串
 * @returns {string} 纯文本
 */
function stripHtml(html) {
  if (!html) return '';
  return html.replace(/<[^>]+>/g, '');
}

module.exports = {
  formatPlateNumber,
  validatePlateNumber,
  toDate,
  formatDate,
  formatBeijing,
  formatRelativeTime,
  formatAmount,
  formatPhone,
  hidePhone,
  formatFileSize,
  formatDuration,
  formatPercent,
  formatStatus,
  formatAddress,
  truncate,
  stripHtml
};
