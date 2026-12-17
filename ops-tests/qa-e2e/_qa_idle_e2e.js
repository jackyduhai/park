/**
 * 闲置申报兜底确认链路 —— 全链路端到端验证（本地 sqlite）
 *
 * 覆盖：
 *  1. 管理员审批时空授权车牌（纯闲置登记）→ 成功
 *  2. 窗口内登记车牌停放首次提交 → need_confirm（不落库）
 *  3. 携带 confirm_idle 重提 → 落库 + idle_notice
 *  4. 租赁额度正常扣减（used_days 0 → 1）
 *  5. 空名单下非登记车牌 → 错配（白名单后门已关闭）
 *  6. 车主端巡检记录 idle_period 标记
 *  7. 管理后台巡检记录 idle_period / idle_until 字段
 *  8. 管理后台 result=idle 筛选只返回闲置停放记录
 *  9. 管理后台 result=mismatch 筛选不误纳闲置停放记录
 */
const BASE = process.env.QA_BASE || 'http://127.0.0.1:8090/api';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
    if (cond) { pass++; console.log(`  ✅ ${name}${extra ? ' | ' + extra : ''}`); }
    else { fail++; console.log(`  ❌ ${name}${extra ? ' | ' + extra : ''}`); }
};

const api = async (method, path, body, token) => {
    const r = await fetch(BASE + path, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let j = {};
    try { j = await r.json(); } catch { /* 非 JSON 响应 */ }
    return { j, http: r.status };
};

const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const plusDays = (n) => {
    const d = new Date(Date.now() + n * 864e5);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

(async () => {
    // ---- 登录（每角色一次，规避 5 次/分钟限流）----
    const owner = (await api('POST', '/auth/customer/login', { phone: '13900139001', password: 'Cust@123456' })).j.data?.token;
    const insp = (await api('POST', '/auth/inspector/login', { phone: '13800138001', password: 'Insp@123456' })).j.data?.token;
    const admin = (await api('POST', '/auth/admin/login', { username: 'admin', password: 'Admin@123456' })).j.data?.token;
    if (!owner || !insp || !admin) {
        console.log('❌ 登录失败，无法继续：', { owner: !!owner, insp: !!insp, admin: !!admin });
        process.exit(1);
    }
    console.log('\n=== 登录 OK（车主 / 巡检员 / 管理员）===\n');

    // ---- 0. 基线：A区-001 无今日巡检 ----
    console.log('[0] 基线核查');
    const leaseBefore = (await api('GET', '/leases/my', undefined, owner)).j.data || [];
    const a = leaseBefore.find((l) => l.space_no === 'A区-001');
    ok('A区-001 租约存在且 used_days=0', !!a && Number(a.used_days) === 0, `used=${a?.used_days}`);

    // ---- 1. 车主申报闲置（今天 ~ +2）----
    console.log('\n[1] 车主申报闲置（窗口覆盖今天）');
    const sub = await api('POST', '/leave-requests', {
        space_id: 'A区-001', start_date: today(), end_date: plusDays(2), reason: 'E2E 闲置兜底验证',
    }, owner);
    ok('申报提交成功', sub.j.code === 200, sub.j.message);

    const list = (await api('GET', '/leave-requests?page=1&pageSize=20', undefined, owner)).j.data;
    const rows = Array.isArray(list) ? list : (list?.list || []);
    const target = rows.find((x) => x.space_id === 'A区-001' && x.status === 'pending');
    ok('申报出现在待审列表', !!target, target?.request_id);

    // ---- 2. 管理员审批：空授权车牌（纯闲置登记）----
    console.log('\n[2] 管理员审批（空授权车牌 = 纯闲置登记）');
    const ap = await api('POST', `/admin/leave-requests/${target.request_id}/approve`, { review_note: '同意', plate_numbers: [] }, admin);
    ok('空车牌审批通过', ap.j.code === 200, ap.j.message);

    // ---- 3. 巡检端首次提交 → need_confirm ----
    console.log('\n[3] 巡检端提交（窗口内登记车牌停放）');
    const r3 = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345' }, insp);
    ok('首次提交返回 need_confirm（未落库）', r3.j.data?.need_confirm === true, `idle_until=${r3.j.data?.idle_until}`);

    // ---- 4. 确认后重提 → 落库 + idle_notice ----
    console.log('\n[4] 巡检员确认后重提');
    const r4 = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345', confirm_idle: 1 }, insp);
    ok('落库成功并返回 idle_notice', r4.j.code === 200 && !!r4.j.data?.idle_notice, `id=${String(r4.j.data?.id || '').slice(0, 10)}`);
    ok('巡检记录标记为非错配', r4.j.data?.is_mismatch === false);

    // ---- 5. 额度扣减 ----
    console.log('\n[5] 租赁额度扣减');
    const leaseAfter = (await api('GET', '/leases/my', undefined, owner)).j.data || [];
    const a2 = leaseAfter.find((l) => l.space_no === 'A区-001');
    ok('used_days 0 → 1', Number(a2?.used_days) === 1, `used=${a2?.used_days}`);

    // ---- 6. 空名单下非登记车 → 错配（后门已关）----
    console.log('\n[6] 空名单下非登记车牌（白名单后门验证）');
    const r6 = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽Z00000' }, insp);
    ok('非登记车牌判为错配（不再任意免检）', r6.j.data?.is_mismatch === true, `is_mismatch=${r6.j.data?.is_mismatch}`);

    // ---- 7. 车主端 idle_period 标记 ----
    console.log('\n[7] 车主端巡检记录标记');
    const r7 = await api('GET', `/user/inspections?space_id=${encodeURIComponent('A区-001')}&page=1&pageSize=10`, undefined, owner);
    const marked = (r7.j.data?.list || []).find((x) => x.idle_period === true);
    ok('存在 idle_period=true 的记录', !!marked, marked?.inspect_time);
    const notMarked = (r7.j.data?.list || []).find((x) => x.plate_number === '辽Z00000');
    ok('错配记录不带 idle_period', !!notMarked && notMarked.idle_period === false);

    // ---- 8. 后台巡检记录字段 ----
    console.log('\n[8] 管理后台巡检记录字段');
    const r8 = await api('GET', `/admin/inspections?keyword=${encodeURIComponent('A区-001')}&page=1&pageSize=20`, undefined, admin);
    const arows = r8.j.data?.list || [];
    const idleRow = arows.find((x) => x.idle_period === true);
    ok('后台返回 idle_period=true', !!idleRow, `idle_until=${idleRow?.idle_until}`);
    ok('后台 idle_until 为窗口结束日', idleRow?.idle_until === plusDays(2), `${idleRow?.idle_until} vs ${plusDays(2)}`);

    // ---- 9. 后台 result 筛选（原为死契约）----
    console.log('\n[9] 管理后台「结果」筛选');
    const rIdle = await api('GET', '/admin/inspections?result=idle&page=1&pageSize=50', undefined, admin);
    const idleList = rIdle.j.data?.list || [];
    ok('result=idle 只返回闲置停放记录', idleList.length > 0 && idleList.every((x) => x.idle_period === true),
        `命中 ${idleList.length} 条`);

    const rMis = await api('GET', '/admin/inspections?result=mismatch&page=1&pageSize=50', undefined, admin);
    const misList = rMis.j.data?.list || [];
    ok('result=mismatch 全部为错配', misList.length > 0 && misList.every((x) => x.is_mismatch === true),
        `命中 ${misList.length} 条`);
    ok('result=mismatch 不含闲置停放记录', !misList.some((x) => x.idle_period === true));

    const rNorm = await api('GET', '/admin/inspections?result=normal&page=1&pageSize=50', undefined, admin);
    const normList = rNorm.j.data?.list || [];
    ok('result=normal 全部非错配', normList.length > 0 && normList.every((x) => x.is_mismatch === false),
        `命中 ${normList.length} 条`);

    // ---- 10. 审批时填登记车牌 → 明确拒绝（登记车辆不参与豁免）----
    console.log('\n[10] 审批拒绝登记车牌');
    const r10 = await api('POST', '/admin/leave-requests/LR-SEED-1/approve', {
        review_note: '同意',
        plate_numbers: ['辽A12345'],
    }, admin);
    ok('审批填登记车牌被拒', r10.j.code === 400, r10.j.message);

    const stillPending = await api('GET', '/admin/leave-requests?status=pending&page=1&pageSize=20', undefined, admin);
    const pendingRows = stillPending.j.data?.list || [];
    ok('被拒后申报仍为待审批', pendingRows.some((x) => x.request_id === 'LR-SEED-1'));

    // ---- 11. 手动新建临时出租填登记车牌 → 明确拒绝 ----
    console.log('\n[11] 手动新建临时出租拒绝登记车牌');
    const r11 = await api('POST', '/admin/temporary-rentals', {
        space_id: 'A区-001',
        lease_id: 'L-NORM',
        start_date: today(),
        end_date: plusDays(2),
        plate_numbers: ['辽A12345'],
    }, admin);
    ok('手动新建填登记车牌被拒', r11.j.code === 400, r11.j.message);

    console.log(`\n===== 结果：${pass} 通过 / ${fail} 失败 =====`);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error('脚本异常：', e);
    process.exit(1);
});
