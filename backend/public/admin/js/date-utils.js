// 日期工具（后台管理端统一入口）
//
// 历史坑：多处用 new Date().toISOString().split('T')[0] 取「今天」。
// toISOString() 返回的是 UTC 日，东八区在 08:00 之前会算成前一天，
// 表现为「新增租赁的开始日期默认值差一天」「导出区间漏掉当天」。
// 统一改用本地时区拼串，与后端 Asia/Shanghai 口径一致。

/**
 * 取本地日期串 YYYY-MM-DD
 * @param {number} offsetDays - 相对基准日偏移天数（可为负）
 * @param {Date} baseDate - 基准日期，默认当前时间
 * @returns {string} 如 '2026-09-11'
 */
function getLocalDateStr(offsetDays = 0, baseDate = new Date()) {
    const d = new Date(baseDate.getTime());
    d.setDate(d.getDate() + (Number(offsetDays) || 0));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * 校验日期区间
 * @param {string} start - 开始日期（YYYY-MM-DD）
 * @param {string} end - 结束日期（YYYY-MM-DD）
 * @param {number} maxDays - 区间最长天数，默认 366
 * @returns {string|null} 合法返回 null，否则返回错误文案
 */
function validateDateRange(start, end, maxDays = 366) {
    if (!start || !end) {
        return '请选择完整的日期区间';
    }
    if (start > end) {
        return '开始日期不能晚于结束日期';
    }
    const s = new Date(`${start}T00:00:00`);
    const e = new Date(`${end}T00:00:00`);
    if (isNaN(s.getTime()) || isNaN(e.getTime())) {
        return '日期格式不正确';
    }
    const days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
    if (days > maxDays) {
        return `日期区间不能超过 ${maxDays} 天`;
    }
    return null;
}

window.getLocalDateStr = getLocalDateStr;
window.validateDateRange = validateDateRange;
