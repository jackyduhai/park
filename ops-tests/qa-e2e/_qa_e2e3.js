/* QA E2E Part3: 定时任务联动 / 巡检员闲置申报 / 车主取消申报 / 管理端临时出租 / 设置联动 / 强制改密 / Excel导入 */
const BASE = 'http://127.0.0.1:8090/api';
const { execSync } = await import('node:child_process');
const R = [];
function chk(id, name, cond, detail) {
  R.push({ id, name, ok: !!cond, detail: detail || '' });
  if (!cond) console.log(`  ✗ FAIL [${id}] ${name} ${detail ? '| ' + JSON.stringify(detail).slice(0, 300) : ''}`);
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
  return { json };
}
const q = s => encodeURIComponent(s);
const ENV = { cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, DB_CONNECTION: 'sqlite', DB_DATABASE: process.env.DB_DATABASE, APP_ENV: 'testing' } };
const run = (cmd) => execSync(cmd, ENV);

(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const login = async (p, b) => { const r = await api('POST', p, b); return r.json.data?.token; };
  const ownerB = await login('/auth/customer/login', { phone: '13900139001', password: 'Cust@123456' });
  const insp1 = await login('/auth/inspector/login', { phone: '13800138001', password: 'Insp@123456' });
  await sleep(1500);
  const admin = await login('/auth/admin/login', { username: 'admin', password: 'Admin@123456' });

  /* ===== S14 定时任务联动 ===== */
  console.log('\n== S14 定时任务联动 ==');
  let r = await api('GET', '/messages/unread-count', undefined, ownerB);
  const unreadBefore = r.json.data?.count ?? 0;
  // 到期提醒：自建临期态（L-MULTI remaining=5），不依赖其它用例顺序
  run('php ../ops-tests/qa-e2e/_qa_expiring.php');
  run('php artisan reminders:send-expiry --force --days=7');
  r = await api('GET', '/messages/unread-count', undefined, ownerB);
  const unreadAfter = r.json.data?.count ?? 0;
  chk('S14-1', `到期提醒生成消息(${unreadBefore}→${unreadAfter})`, unreadAfter > unreadBefore, { unreadBefore, unreadAfter });
  r = await api('GET', '/messages?page=1&pageSize=10&type=expiry', undefined, ownerB);
  chk('S14-2', '消息列表含到期提醒类型', r.json.code === 200 && (r.json.data?.list || []).length > 0, r.json.data?.list?.slice(0, 2));
  // 管理端消息列表也能看到
  r = await api('GET', '/admin/messages?page=1&pageSize=10', undefined, admin);
  chk('S14-3', '管理端消息列表可查', r.json.code === 200, r.json.data);
  // 标记单条已读
  const firstMsg = (await api('GET', '/messages?page=1&pageSize=1', undefined, ownerB)).json.data?.list?.[0];
  if (firstMsg) {
    r = await api('PUT', `/messages/${firstMsg.id}/read`, undefined, ownerB);
    chk('S14-4', '标记单条已读', r.json.code === 200, r.json);
  }
  // 额度用完翻转命令：L-USEDUP(active, used=30/30) → expired
  run('php artisan leases:update-expired');
  r = await api('GET', '/admin/leases?status=expired&page=1&pageSize=50', undefined, admin);
  const expIds = (r.json.data?.list || []).map(l => l.lease_id || l.id);
  chk('S14-5', 'update-expired 命令翻转 L-USEDUP', expIds.includes('L-USEDUP'), expIds);

  /* ===== S15 巡检员闲置申报 ===== */
  console.log('\n== S15 巡检员闲置申报 ==');
  r = await api('GET', '/inspector/leave-requests/spaces', undefined, insp1);
  const avail1 = (r.json.data || []).map(x => x.space_id || x);
  chk('S15-1', 'INS001 可申报车位含辖区 leased 车位', ['A区-001', 'C区-001'].every(s => avail1.includes(s)), avail1);
  // INS002 只有 A区-001
  await sleep(1200);
  const insp2 = await login('/auth/inspector/login', { phone: '13800138002', password: 'Insp@123456' });
  r = await api('GET', '/inspector/leave-requests/spaces', undefined, insp2);
  const avail2 = (r.json.data || []).map(x => x.space_id || x);
  chk('S15-2', 'INS002 可申报车位仅指定车位', avail2.includes('A区-001') && !avail2.includes('C区-001'), avail2);
  // 巡检员提交
  const t1 = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  const t2 = new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10);
  r = await api('POST', '/inspector/leave-requests', { space_id: 'C区-001', start_date: t1, end_date: t2, reason: '巡检员观察闲置', evidence: '现场照片已存档' }, insp1);
  const insLeaveId = r.json.data?.request_id || r.json.data?.id;
  chk('S15-3', '巡检员提交闲置申报', r.json.code === 200 && !!insLeaveId, r.json);
  // 过去日期
  r = await api('POST', '/inspector/leave-requests', { space_id: 'C区-001', start_date: '2026-09-01', end_date: '2026-09-02' }, insp1);
  chk('S15-4', '过去日期→422/400', r.json.code === 422 || r.json.code === 400, r.json);
  // 管理端按 reporter_type 筛选可见
  r = await api('GET', '/admin/leave-requests?reporter_type=inspector&page=1&pageSize=50', undefined, admin);
  const insLeaves = r.json.data?.list || r.json.data || [];
  chk('S15-5', '管理端按巡检员来源筛选可见', insLeaves.some(x => (x.request_id || x.id) === insLeaveId), insLeaves.map(x => x.request_id));
  // 审批通过 → 生成临时出租
  r = await api('POST', `/admin/leave-requests/${insLeaveId}/approve`, { plate_numbers: ['辽F55555'] }, admin);
  chk('S15-6', '巡检员申报审批通过并生成临时出租', r.json.code === 200 && !!r.json.data?.rental_id, r.json);

  /* ===== S16 车主取消申报 ===== */
  console.log('\n== S16 车主取消申报 ==');
  // 车主申报受租约 end_date 约束（RULE-CONFIRMED：C区-001 租约至 2026-10-03）
  r = await api('POST', '/leave-requests', { space_id: 'C区-001', start_date: '2026-10-25', end_date: '2026-11-20', reason: '越界测试' }, ownerB);
  chk('S16-0', '申报日期超出租约合同期→被拒(规则验证)', r.json.code === 400, r.json);
  const c1 = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  const c2 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  r = await api('POST', '/leave-requests', { space_id: 'C区-001', start_date: c1, end_date: c2, reason: '待取消' }, ownerB);
  const myCancel = r.json.data?.request_id || r.json.data?.id;
  chk('S16-1', '车主新建申报(供取消)', r.json.code === 200, r.json);
  r = await api('POST', `/leave-requests/${myCancel}/cancel`, undefined, ownerB);
  chk('S16-2', '车主取消自己的pending申报', r.json.code === 200, r.json);
  // 重复取消
  r = await api('POST', `/leave-requests/${myCancel}/cancel`, undefined, ownerB);
  chk('S16-3', '重复取消被拒', r.json.code !== 200, r.json);
  // 越权：车主A(无租约)取消 B 的申报 → 404/403
  let ownerA = await login('/auth/customer/login', { phone: '13900139002', password: 'Cust@123456' });
  if (!ownerA) ownerA = await login('/auth/customer/login', { phone: '13900139002', password: 'NewPass@123' });
  r = await api('POST', `/leave-requests/${myCancel}/cancel`, undefined, ownerA);
  chk('S16-4', '越权取消他人申报被拒', r.json.code === 403 || r.json.code === 404 || r.json.code === 400, r.json);
  // 不存在ID
  r = await api('POST', '/leave-requests/NO-SUCH/cancel', undefined, ownerB);
  chk('S16-5', '取消不存在ID→404/400', r.json.code === 404 || r.json.code === 400, r.json);

  /* ===== S17 管理端临时出租直建/取消 ===== */
  console.log('\n== S17 临时出租直建/取消 ==');
  const d1 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const d2 = new Date(Date.now() + 32 * 864e5).toISOString().slice(0, 10);
  r = await api('POST', '/admin/temporary-rentals', { space_id: 'C区-001', lease_id: 'L-MULTI', start_date: d1, end_date: d2, plate_numbers: ['辽B00001'], temp_customer_name: '直建临时' }, admin);
  const trId = r.json.data?.rental_id || r.json.data?.id;
  chk('S17-1', '管理端直建临时出租', r.json.code === 200 && !!trId, r.json);
  // 车位无租约覆盖 → 拒（E区-001 租约已 expired 后不覆盖 active 检查？L-USEDUP belongs E区-001）
  r = await api('POST', '/admin/temporary-rentals', { space_id: 'F区-001', lease_id: 'L-TERM', start_date: d1, end_date: d2, plate_numbers: ['辽B00002'] }, admin);
  chk('S17-2', 'terminated 租约建临时出租被拒', r.json.code === 422 || r.json.code === 400, r.json);
  // 取消 → 窗口失效
  r = await api('POST', `/admin/temporary-rentals/${trId}/cancel`, undefined, admin);
  chk('S17-3', '取消临时出租', r.json.code === 200, r.json);
  r = await api('POST', `/admin/temporary-rentals/${trId}/cancel`, undefined, admin);
  chk('S17-4', '重复取消被拒', r.json.code !== 200, r.json);

  /* ===== S18 关于我们设置联动 ===== */
  console.log('\n== S18 设置联动 ==');
  r = await api('POST', '/admin/settings/about', { app_name: '智慧停车巡检系统QA', version: '9.9.9', company: 'QA测试公司', contact: '024-00000000' }, admin);
  chk('S18-1', '管理端保存关于我们', r.json.code === 200, r.json);
  r = await api('GET', '/settings/about');
  chk('S18-2', '小程序公开接口读到新配置(无需登录)', r.json.code === 200 && r.json.data?.version === '9.9.9' && r.json.data?.company === 'QA测试公司', r.json.data);

  /* ===== S19 强制改密流 ===== */
  console.log('\n== S19 强制改密流 ==');
  run('php ../ops-tests/qa-e2e/_qa_mp.php');
  await sleep(1200);
  const mpLogin = await api('POST', '/auth/customer/login', { phone: '13900139004', password: 'Cust@123456' });
  chk('S19-1', 'must_change_password=true 返回给前端', mpLogin.json.data?.must_change_password === true, mpLogin.json.data);
  const mpToken = mpLogin.json.data?.token;
  r = await api('POST', '/user/reset-password', { old_password: 'Cust@123456', new_password: 'MpNew@1234' }, mpToken);
  chk('S19-2', '改密成功', r.json.code === 200, r.json);
  r = await api('POST', '/auth/customer/login', { phone: '13900139004', password: 'MpNew@1234' });
  chk('S19-3', '改密后 must_change_password 清除', r.json.data?.must_change_password === false, r.json.data);
  // 改密后旧token失效（BUG-003 持续回归）
  r = await api('GET', '/leases/my', undefined, mpToken);
  chk('S19-4', '改密后旧token失效', [401].includes(r.json.code), r.json);

  /* ===== S20 Excel/CSV 一体化导入 ===== */
  console.log('\n== S20 租约导入 ==');
  const csv = '\uFEFF客户姓名,手机号,车牌号,车位号,开始日期,结束日期,金额\n导入客户,13900139005,辽G77777,A区-002,2026-09-12,2026-10-12,600\n';
  const form = new FormData();
  form.append('file', new File([csv], 'leases.csv', { type: 'text/csv' }));
  const impRes = await fetch(BASE + '/admin/leases/import', {
    method: 'POST',
    headers: { Authorization: `Bearer ${admin}` },
    body: form,
  });
  const imp = await impRes.json();
  const impData = imp.data || {};
  chk('S20-1', `CSV导入(带BOM) success=${impData.success} failed=${impData.failed}`, imp.code === 200 && impData.success >= 1, imp);
  // 导入的租约车主可见
  const impLogin = await login('/auth/customer/login', { phone: '13900139005', password: 'Cust@123456' }).catch?.() ?? null;
  // 新客户首次登录可能没密码——导入会创建客户+默认密码? 检查管理员端列表即可
  r = await api('GET', '/admin/leases?status=active&page=1&pageSize=50', undefined, admin);
  const impLease = (r.json.data?.list || []).find(l => (l.space_ids || []).includes('A区-002') || l.space_id === 'A区-002');
  chk('S20-2', '导入的租约出现在管理端', !!impLease, impLease);

  /* ===== 汇总 ===== */
  const fails = R.filter(x => !x.ok);
  console.log(`\n===== PART3 汇总: ${R.length - fails.length}/${R.length} 通过 =====`);
  for (const f of fails) console.log(`  [${f.id}] ${f.name} :: ${JSON.stringify(f.detail).slice(0, 260)}`);
  (await import('node:fs')).writeFileSync('_qa_part3_result.json', JSON.stringify(R, null, 2));
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
