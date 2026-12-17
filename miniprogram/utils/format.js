/**
 * 格式化工具函数
 *
 * 2026-09-17 收敛：原 16 个导出中 11 个（formatRelativeTime / formatAmount /
 * formatPhone / hidePhone / formatFileSize / formatDuration / formatPercent /
 * formatStatus / formatAddress / truncate / stripHtml）全仓库零调用，已删除。
 * 这些是「照模板搭的工具箱」遗留物：先建了通用函数，业务却没长成那样。
 * 需要时按实际展示需求再加，避免又堆一批没人用的分支和正则。
 *
 * 保留 4 个真实使用中的能力 + 1 个内部依赖（toDate）。
 * 日期展示口径提醒：服务端返回 UTC，凡是要展示给人看的都用 formatBeijing，
 * 不要用 formatDate（它按设备本地时区换算，跨时区会与后台不一致）。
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
 * 安全解析日期（内部工具，不对外导出）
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
    const ymd = date.split('-').map(Number);
    const y = ymd[0];
    const m = ymd[1];
    const d = ymd[2];
    const parsed = new Date(y, m - 1, d);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(date);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 格式化日期（按设备本地时区）
 *
 * 注意：只有在「输入就是本地时间语义」时才用它。
 * 服务端返回的 UTC 时间串请用 formatBeijing，否则跨时区会与后台显示不一致。
 *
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
 * 按格式模板渲染（内部工具，不对外导出）。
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

module.exports = {
  formatPlateNumber,
  validatePlateNumber,
  formatDate,
  formatBeijing
};
