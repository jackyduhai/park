/* QA Part5: 状态机终态守卫全扫描（扩散排查动态验证） */
const BASE = 'http://127.0.0.1:8090/api';
const R = [];
function chk(id, name, cond, detail) {
  R.push({ id, name, ok: !!cond, detail: detail || '' });
  if (!cond) console.log(`  ✗ FAIL [${id}] ${name} ${detail ? '| ' + JSON.stringify(detail).slice(0, 280) : ''}`);
  else console.log(`  ✓ [${id}] ${name}`);
}
async function api(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { json = {}; }
  return { json, http: res.status };
}
const q = s => encodeURIComponent(s);

(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const login = async (p, b) => { const r = await api('POST', p, b); return r.json.data?.token; };
  const ownerB = await login('/auth/customer/login', { phone: '13900139001', password: 'Cust@123456' });
  const insp1 = await login('/auth/inspector/login', { phone: '13800138001', password: 'Insp@123456' });
  await sleep(1500);
  const admin = await login('/auth/admin/login', { username: 'admin', password: 'Admin@123456' });

  /* ===== P5-1 终态/非法态守卫扩散：续租 ===== */
  console.log('\n== P5-1 续租非法态 ==');
  let r = await api('POST', '/admin/leases/L-TERM/renew', { additional_days: 5 }, admin);
  chk('P5-1a', `terminated 租约续租被拒(${r.json.code})`, r.json.code !== 200, r.json);
  r = await api('POST', '/admin/leases/NO-SUCH/renew', { additional_days: 5 }, admin);
  chk('P5-1b', `续租不存在租约→404带文案(${r.json.code})`, r.json.code === 404 && !!r.json.message, r.json);

  /* ===== P5-2 终态守卫扩散：退租不存在的租约（BUG-001 同类修复回归） ===== */
  console.log('\n== P5-2 退租不存在ID ==');
  r = await api('POST', '/admin/leases/NO-SUCH/terminate', undefined, admin);
  chk('P5-2', `退租不存在ID→404带文案(${r.json.code} ${r.json.message})`, r.json.code === 404 && !!r.json.message, r.json);

  /* ===== P5-3 临时出租取消守卫 ===== */
  console.log('\n== P5-3 临时出租取消守卫 ==');
  r = await api('POST', '/admin/temporary-rentals/NO-SUCH/cancel', undefined, admin);
  chk('P5-3a', `取消不存在→404带文案(${r.json.code})`, r.json.code === 404 && !!r.json.message, r.json);
  // TR-SEED-1（C区-001 active）取消两次
  r = await api('POST', '/admin/temporary-rentals/TR-SEED-1/cancel', undefined, admin);
  chk('P5-3b', '取消active临时出租', r.json.code === 200, r.json);
  r = await api('POST', '/admin/temporary-rentals/TR-SEED-1/cancel', undefined, admin);
  chk('P5-3c', `重复取消→400带文案(${r.json.code})`, r.json.code === 400 && !!r.json.message, r.json);

  /* ===== P5-4 租约删除时的 pending 申报孤儿检查 ===== */
  console.log('\n== P5-4 租约删除孤儿申报 ==');
  // 用 D区-001（L-MULTI 附加车位，额度充足且无其它申报冲突）
  const t1 = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  const t2 = new Date(Date.now() + 22 * 864e5).toISOString().slice(0, 10);
  r = await api('POST', '/leave-requests', { space_id: 'D区-001', start_date: t1, end_date: t2, reason: '孤儿测试' }, ownerB);
  const leaveId = r.json.data?.request_id;
  chk('P5-4a', '建立 pending 申报', r.json.code === 200 && !!leaveId, r.json);
  // 删除租约 L-NORM（无活跃临时出租，B-12 守卫不拦 pending 申报？）
  r = await api('DELETE', '/admin/leases/L-NORM', undefined, admin);
  const delOk = r.json.code === 200;
  console.log(`  [INFO] 删除有 pending 申报的租约: code=${r.json.code} msg=${r.json.message}`);
  // 新守卫（BUG-012）：有 pending 申报的租约禁止删除
  const delResp = await api('DELETE', '/admin/leases/L-MULTI', undefined, admin);
  // 孤儿检查：车主的申报列表里这笔申报还在吗？管理端还能审批吗？
  r = await api('GET', '/leave-requests?page=1&pageSize=50', undefined, ownerB);
  const orphan = (r.json.data?.list || []).find(x => (x.request_id || x.id) === leaveId);
  console.log(`  [INFO] 申报仍在车主列表: ${!!orphan}, 状态: ${orphan?.status}`);
  if (orphan) {
    r = await api('POST', `/admin/leave-requests/${leaveId}/approve`, { plate_numbers: ['辽Q11111'] }, admin);
    console.log(`  [INFO] 审批孤儿申报: code=${r.json.code} msg=${r.json.message} rental=${r.json.data?.rental_id || '-'}`);
    // 若生成了临时出租 → 检查其 lease_id 指向已删除租约
    const rid = r.json.data?.rental_id;
    if (rid) {
      const trs = await api('GET', '/admin/temporary-rentals?page=1&pageSize=50', undefined, admin);
      const tr = (trs.json.data?.list || []).find(x => x.rental_id === rid);
      console.log(`  [INFO] 孤儿临时出租 lease_id=${tr?.lease_id}（租约已删除！）`);
    }
  }
  // 新守卫：有 pending 申报的租约禁止删除（BUG-012 修复回归）
  chk('P5-4b', '有pending申报的租约删除被拦截(400带文案)', delResp.json.code === 400 && !!delResp.json.message, delResp.json);

  /* ===== P5-5 审批指向已消失租约的申报（若无孤儿则跳过行为一致） ===== */
  console.log('\n== P5-5 上报终态守卫快速回归 ==');
  r = await api('POST', '/reports', { space_id: 'C区-001', type: 'other', description: 'P5终态回归' }, insp1);
  const repId = r.json.data?.id;
  r = await api('PUT', `/admin/reports/${repId}/handle`, { status: 'resolved' }, admin);
  chk('P5-5a', '上报→resolved', r.json.code === 200, r.json);
  r = await api('PUT', `/admin/reports/${repId}/handle`, { status: 'rejected' }, admin);
  chk('P5-5b', `resolved终态拒绝再变更(${r.json.code})`, r.json.code === 400 && !!r.json.message, r.json);

  /* ===== P5-6 路由修复回归：全角色 /api/user 与 logout ===== */
  console.log('\n== P5-6 路由修复回归 ==');
  r = await api('GET', '/user', undefined, ownerB);
  chk('P5-6a', '车主 /api/user 200(BUG-009回归)', r.json.code === 200 && r.json.data?.phone === '13900139001', r.json.data);
  r = await api('GET', '/user', undefined, insp1);
  chk('P5-6b', '巡检员 /api/user 200', r.json.code === 200, r.json.data);
  r = await api('GET', '/user', undefined, admin);
  chk('P5-6c', '管理员 /api/user 200', r.json.code === 200, r.json.data);
  // 管理端建客户会生成随机初始密码（安全设计），使用返回的 default_password 登录
  const uniqPhone = '139' + String(Date.now()).slice(-8);
  const created = await api('POST', '/admin/customers', { customer_id: 'C-LOGOUT-' + Date.now(), name: '登出测试', phone: uniqPhone, password: 'Out@123456', status: 'active' }, admin);
  const initPwd = created.json.data?.default_password;
  const t3 = await login('/auth/customer/login', { phone: uniqPhone, password: initPwd });
  r = await api('POST', '/logout', undefined, t3);
  chk('P5-6d', '车主登出200', r.json.code === 200, r.json);
  r = await api('GET', '/leases/my', undefined, t3);
  chk('P5-6e', '登出后token失效', r.json.code === 401, r.json);
  r = await api('POST', '/logout', undefined, 'invalid-token-xyz');
  chk('P5-6f', `无效token登出→401(${r.json.code})`, r.json.code === 401, r.json);

  /* ===== 汇总 ===== */
  const fails = R.filter(x => !x.ok);
  console.log(`\n===== PART5 汇总: ${R.length - fails.length}/${R.length} 通过 =====`);
  for (const f of fails) console.log(`  [${f.id}] ${f.name} :: ${JSON.stringify(f.detail).slice(0, 260)}`);
  (await import('node:fs')).writeFileSync('_qa_part5_result.json', JSON.stringify(R, null, 2));
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
