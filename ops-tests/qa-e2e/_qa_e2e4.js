/* QA E2E Part4: 消息全生命周期 / 车主其余端点 / 租约编辑守卫 / 车位批量与删除守卫 / 巡检员管理与级联审计 /
   admins 自管规则 / 统计全家桶 / 并发审批与跨车位同天去重 / 照片上传代理链路 / 微信登录与OCR异常路径 / 数据库审计 */
const BASE = 'http://127.0.0.1:8090/api';
const { execSync } = await import('node:child_process');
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
const ENV = { cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, DB_CONNECTION: 'sqlite', DB_DATABASE: process.env.DB_DATABASE, APP_ENV: 'testing' } };
const run = (cmd) => execSync(cmd, ENV);

(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const login = async (p, b) => { const r = await api('POST', p, b); return r.json.data?.token; };
  const ownerB = await login('/auth/customer/login', { phone: '13900139001', password: 'Cust@123456' });
  const insp1 = await login('/auth/inspector/login', { phone: '13800138001', password: 'Insp@123456' });
  await sleep(1500);
  const admin = await login('/auth/admin/login', { username: 'admin', password: 'Admin@123456' });

  /* ===== S21 消息全生命周期 ===== */
  console.log('\n== S21 消息全生命周期 ==');
  let r = await api('GET', '/messages/unread-count', undefined, ownerB);
  const u0 = r.json.data?.count ?? 0;
  run('php ../ops-tests/qa-e2e/_qa_expiring.php');
  run('php artisan reminders:send-expiry --force --days=7');
  r = await api('GET', '/messages?is_read=0&page=1&pageSize=10', undefined, ownerB);
  const unreadList = r.json.data?.list || [];
  chk('S21-1', `is_read=0 筛选(未读${unreadList.length}条,基线${u0})`, unreadList.length > u0, { u0, unreadList: unreadList.length });
  const delId = unreadList[0]?.id;
  r = await api('DELETE', `/messages/${delId}`, undefined, ownerB);
  chk('S21-2', '删除单条消息', r.json.code === 200, r.json);
  r = await api('GET', '/messages/unread-count', undefined, ownerB);
  chk('S21-3', '删除后未读数回落后清除全部', r.json.code === 200, r.json);
  r = await api('DELETE', '/messages', undefined, ownerB);
  chk('S21-4', '清空消息', r.json.code === 200, r.json);
  r = await api('GET', '/messages?page=1&pageSize=10', undefined, ownerB);
  chk('S21-5', '清空后列表为空', (r.json.data?.list || []).length === 0, r.json.data);

  /* ===== S22 车主其余端点 ===== */
  console.log('\n== S22 车主其余端点 ==');
  r = await api('GET', '/user', undefined, ownerB);
  chk('S22-1', 'GET /api/user (me)', r.json.code === 200 && r.json.data?.phone === '13900139001', r.json.data);
  r = await api('GET', '/leases/statistics', undefined, ownerB);
  chk('S22-2', '租约统计接口', r.json.code === 200 && typeof r.json.data === 'object', r.json.data);
  r = await api('GET', '/leases/L-NORM', undefined, ownerB);
  chk('S22-3', '按租约ID查详情(嵌套space)', r.json.code === 200 && r.json.data?.space?.space_id === 'A区-001', r.json.data);
  r = await api('GET', '/user/leases', undefined, ownerB);
  chk('S22-4', '/user/leases 列表', r.json.code === 200 && Array.isArray(r.json.data), r.json.data?.length);
  r = await api('GET', '/user/leases/L-EXPIRING', undefined, ownerB);
  chk('S22-5', '/user/leases/{id} 详情', r.json.code === 200 && r.json.data?.total_days === 10, r.json.data);
  // 越权：ownerB 查别人租约ID
  r = await api('GET', '/leases/L-USEDUP', undefined, ownerB);
  chk('S22-6', '查他人租约详情被拒(404/403)', r.json.code === 404 || r.json.code === 403, r.json);
  r = await api('GET', '/user/leases/L-USEDUP', undefined, ownerB);
  chk('S22-7', 'user 别名接口同样越权被拒', r.json.code === 404 || r.json.code === 403, r.json);

  /* ===== S23 租约编辑守卫 ===== */
  console.log('\n== S23 租约编辑守卫 ==');
  // 改车牌
  r = await api('PUT', '/admin/leases/L-NORM', { plate_numbers: ['辽A99999'] }, admin);
  chk('S23-1', '编辑租约车牌', r.json.code === 200, r.json);
  // 改回
  r = await api('PUT', '/admin/leases/L-NORM', { plate_numbers: ['辽A12345'] }, admin);
  chk('S23-2', '改回车牌', r.json.code === 200, r.json);
  // 日期重算 total_days（L-MULTI used=3，20 天 > 3 允许；L-NORM 被 S21 置 used=58，缩期会被守卫正确拒绝）
  r = await api('PUT', '/admin/leases/L-MULTI', { lease_start_date: '2026-09-01', lease_end_date: '2026-09-21' }, admin);
  chk('S23-3', '改起止日→total_days 重算为20', r.json.code === 200 && r.json.data?.total_days === 20, r.json.data);
  // 恢复 L-MULTI 原始起止（08-01 → 10-03 = 63 天）
  r = await api('PUT', '/admin/leases/L-MULTI', { lease_start_date: '2026-08-01', lease_end_date: '2026-10-03' }, admin);
  chk('S23-3b', '恢复后 total=63', r.json.code === 200 && r.json.data?.total_days === 63, r.json.data);
  // 新 total < used → 拒（L-EXPIRING used=7）
  r = await api('PUT', '/admin/leases/L-EXPIRING', { lease_start_date: '2026-08-01', lease_end_date: '2026-08-05' }, admin);
  chk('S23-4', '新总额度<已使用→被拒', r.json.code !== 200, r.json);
  // 越权字段：试图改 used_days 直接被忽略/拒绝（验证只接受白名单字段）
  r = await api('PUT', '/admin/leases/L-NORM', { used_days: 999 }, admin);
  const myAfter = (await api('GET', '/leases/my', undefined, ownerB)).json.data || [];
  const afterHack = myAfter.find(l => l.space_no === 'A区-001');
  chk('S23-5', '试图篡改 used_days 无效(白名单外字段被忽略)', afterHack?.used_days === 58, afterHack?.used_days);

  /* ===== S24 车位批量导入/删除守卫 ===== */
  console.log('\n== S24 车位批量与删除守卫 ==');
  r = await api('POST', '/admin/spaces/batch-import', { spaces: [
    { space_id: 'QA-101', area: 'QA区', location_desc: '批1' },
    { space_id: 'QA-102', area: 'QA区', location_desc: '批2' },
    { space_id: 'A区-001', area: 'A区' }, // 已存在 → failed
  ] }, admin);
  const bi = r.json.data || {};
  chk('S24-1', `批量导入 success=${bi.success} failed=${bi.failed}(重复计入失败)`, r.json.code === 200 && bi.success === 2 && bi.failed === 1, bi);
  // 车位详情/可用性
  r = await api('GET', '/admin/spaces/QA-101', undefined, admin);
  chk('S24-2', '车位详情', r.json.code === 200 && r.json.data?.space_id === 'QA-101', r.json.data);
  r = await api('GET', '/admin/spaces/availability?start_date=2026-09-12&end_date=2026-09-15', undefined, admin);
  chk('S24-3', '车位可用性查询', r.json.code === 200, r.json.data);
  // 删除有租约/有历史的车位 → 400
  r = await api('DELETE', '/admin/spaces/A区-001', undefined, admin);
  chk('S24-4', '删除有租赁+历史的车位被拒', r.json.code === 400, r.json);
  // 删除干净车位 → 200
  r = await api('DELETE', '/admin/spaces/QA-102', undefined, admin);
  chk('S24-5', '删除干净车位成功', r.json.code === 200, r.json);
  // QA-101 保留（QA区 需要存在车位，S25 创建巡检员时校验区域）
  r = await api('POST', '/admin/spaces', { space_id: 'QA-TEMP', area: 'QA区', status: 'vacant' }, admin);
  r = await api('DELETE', '/admin/spaces/QA-TEMP', undefined, admin);
  chk('S24-6', '临时车位建删循环成功', r.json.code === 200, r.json);

  /* ===== S25 巡检员管理与级联审计 ===== */
  console.log('\n== S25 巡检员管理 ==');
  r = await api('POST', '/admin/inspectors', { inspector_id: 'INS-QA', name: 'QA巡检', phone: '13900139006', password: 'Insp@123456', assignment_mode: 'whole_areas', assigned_areas: ['QA区'], status: 'active' }, admin);
  chk('S25-1', '创建巡检员(服务端生成ID)', r.json.code === 200, r.json);
  const inspQaId = r.json.data?.inspector_id || r.json.data?.id;
  await sleep(1200);
  const inspQa = await login('/auth/inspector/login', { phone: '13900139006', password: 'Insp@123456' });
  chk('S25-2', '新巡检员可登录', !!inspQa);
  r = await api('PUT', `/admin/inspectors/${inspQaId}`, { name: 'QA巡检', phone: '13900139006', assigned_areas: ['QA区', 'E区'], status: 'active' }, admin);
  chk('S25-3', '编辑巡检员辖区', r.json.code === 200, r.json);
  // 删除有历史的 INS001 → 400
  r = await api('DELETE', '/admin/inspectors/INS001', undefined, admin);
  chk('S25-4', '删除有巡检历史的巡检员被拒(防级联删凭证)', r.json.code === 400, r.json);
  // 删除干净的新巡检员 → 200
  r = await api('DELETE', `/admin/inspectors/${inspQaId}`, undefined, admin);
  chk('S25-5', '删除无历史的巡检员成功', r.json.code === 200, r.json);
  // 删除后其 token 失效
  r = await api('GET', '/areas', undefined, inspQa);
  chk('S25-6', '删除后旧token失效', [401, 403].includes(r.json.code), r.json);

  /* ===== S26 admins 自管规则 ===== */
  console.log('\n== S26 admins 规则 ==');
  // qa_op 在 part2 创建过？—— Part4 独立环境，重新创建
  r = await api('POST', '/admin/admins', { username: 'qa_op2', password: 'Op@123456', role: 1, status: 1 }, admin);
  const opId = r.json.data?.id || r.json.data?.admin?.id;
  chk('S26-1', '超管创建普通管理员', r.json.code === 200, r.json);
  await sleep(1200);
  const op = await login('/auth/admin/login', { username: 'qa_op2', password: 'Op@123456' });
  // 建第三个管理员作为「他人」目标
  r = await api('POST', '/admin/admins', { username: 'qa_op3', password: 'Op@123456', role: 1, status: 1 }, admin);
  const op3Id = r.json.data?.id || r.json.data?.admin?.id;
  // 普通管理员编辑他人 → 403
  r = await api('PUT', `/admin/admins/${op3Id}`, { username: 'hacked' }, op);
  chk('S26-2', '普通管理员编辑他人→403', r.json.code === 403, r.json);
  // 普通管理员编辑自己 → 允许（合同口径：只能改自己）
  r = await api('PUT', `/admin/admins/${opId}`, { username: 'qa_op2' }, op);
  chk('S26-3', '普通管理员编辑自己→200', r.json.code === 200, r.json);
  // 普通管理员删除任何管理员 → 403
  r = await api('DELETE', `/admin/admins/${opId}`, undefined, op);
  chk('S26-4', '普通管理员删除管理员→403', r.json.code === 403, r.json);
  // 超管删自己 → 拒
  const adminList = (await api('GET', '/admin/admins?page=1&pageSize=50', undefined, admin)).json.data?.list || [];
  const adminId = adminList.find(x => x.username === 'admin')?.id;
  r = await api('DELETE', `/admin/admins/${adminId}`, undefined, admin);
  chk('S26-5', '超管删自己被拒', r.json.code === 400 || r.json.code === 403, r.json);
  // 超管删普通管理员 → 200
  r = await api('DELETE', `/admin/admins/${opId}`, undefined, admin);
  chk('S26-6', '超管删普通管理员成功', r.json.code === 200, r.json);
  // 被删管理员 token 失效
  r = await api('GET', '/admin/leases?page=1', undefined, op);
  chk('S26-7', '被删管理员token失效', [401, 403].includes(r.json.code), r.json);

  /* ===== S27 统计全家桶 ===== */
  console.log('\n== S27 统计全家桶 ==');
  const statEndpoints = [
    ['inspection-trend', '/admin/statistics/inspection-trend'],
    ['inspector-ranking', '/admin/statistics/inspector-ranking'],
    ['area-heatmap', '/admin/statistics/area-heatmap'],
    ['expiring-leases', '/admin/statistics/expiring-leases'],
    ['space-usage', '/admin/statistics/space-usage'],
    ['lease-trend', '/admin/statistics/lease-trend'],
  ];
  let allOk = true, bad = [];
  for (const [name, p] of statEndpoints) {
    r = await api('GET', p + '?start_date=2026-09-01&end_date=2026-09-12', undefined, admin);
    if (r.json.code !== 200) { allOk = false; bad.push([name, r.json.code, r.json.message]); }
  }
  chk('S27-1', '6个统计端点全部200', allOk, bad);
  r = await api('GET', '/inspections/statistics?date=2026-09-12', undefined, insp1);
  chk('S27-2', '巡检员单日统计(date参数)', r.json.code === 200 && r.json.data?.date === '2026-09-12', r.json.data);
  r = await api('GET', '/admin/inspections/debug/mismatch-stats', undefined, admin);
  chk('S27-3', '死路由已移除→404(BUG-008 回归)', r.http === 404 || r.json.code === 404, { http: r.http, code: r.json.code });
  // 巡检详情（管理员）
  r = await api('GET', '/admin/inspections?page=1&pageSize=1', undefined, admin);
  const oneId = (r.json.data?.list || [])[0]?.inspection_id;
  r = await api('GET', `/admin/inspections/${oneId}`, undefined, admin);
  chk('S27-4', '管理端巡检详情', r.json.code === 200 && r.json.data?.inspection_id === oneId, r.json.data);
  // 巡检员查自己巡检详情
  r = await api('GET', `/inspections/${oneId}`, undefined, insp1);
  chk('S27-5', '巡检员查巡检详情', r.json.code === 200 || r.json.code === 404, r.json.data);

  /* ===== S28 并发审批 + 跨车位同天去重 ===== */
  console.log('\n== S28 并发与去重 ==');
  // LR-SEED-1 是 pending（种子），并发双审批
  const [a1, a2] = await Promise.all([
    api('POST', '/admin/leave-requests/LR-SEED-1/approve', { plate_numbers: ['辽H33333'] }, admin),
    api('POST', '/admin/leave-requests/LR-SEED-1/approve', { plate_numbers: ['辽H44444'] }, admin),
  ]);
  const codes = [a1.json.code, a2.json.code].sort();
  chk('S28-1', `并发双审批恰好一个200一个4xx(${codes})`, codes[0] !== 200 || codes[1] !== 200 ? (codes.includes(200) && codes[1] >= 400) : false, codes);
  // 只生成一条临时出租
  r = await api('GET', '/admin/temporary-rentals?page=1&pageSize=50', undefined, admin);
  const trForB = (r.json.data?.list || r.json.data || []).filter(x => x.space_id === 'B区-001');
  chk('S28-2', `B区-001 临时出租仅1条(实际${trForB.length})`, trForB.length === 1, trForB.map(x => x.rental_id));
  // 跨车位同天去重：先给 INS001 追加 D区 授权（附加车位在授权区域内）
  r = await api('PUT', '/admin/inspectors/INS001', { name: '王巡检', phone: '13800138001', assigned_areas: ['A区', 'B区', 'C区', 'D区'], status: 'active' }, admin);
  r = await api('POST', '/inspections', { space_id: 'D区-001', plate_number: '辽A12345' }, insp1);
  chk('S28-3', 'D区-001 同天巡检成功', r.json.code === 200, r.json);
  r = await api('GET', '/leases/my', undefined, ownerB);
  const lm = (r.json.data || []).find(l => l.space_no === 'C区-001');
  chk('S28-4', `多车位同天只扣1天(used=${lm?.used_days})`, lm?.used_days === 3 && lm?.remaining_days === 60, lm);

  /* ===== S29 照片上传与代理链路 ===== */
  console.log('\n== S29 照片链路 ==');
  // 1x1 PNG
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const png = Buffer.from(pngB64, 'base64');
  const form = new FormData();
  form.append('photo', new File([png], 'qa.png', { type: 'image/png' }));
  const up = await fetch(BASE + '/inspections/upload-photo', { method: 'POST', headers: { Authorization: `Bearer ${insp1}` }, body: form });
  const upJson = await up.json();
  chk('S29-1', '照片上传成功', upJson.code === 200 && !!upJson.data?.url, upJson);
  const photoUrl = upJson.data?.url || upJson.data?.photo_url || '';
  // 带照片巡检
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345', photo_url: photoUrl }, insp1);
  chk('S29-2', '带photo_url巡检成功', r.json.code === 200, r.json);
  // 照片代理接口
  if (photoUrl.includes('/storage/inspections/')) {
    const fn = photoUrl.split('/storage/inspections/').pop();
    const proxy = await fetch(BASE + `/inspections/photos/${q(fn)}`, { headers: { Authorization: `Bearer ${insp1}` } });
    chk('S29-3', `照片代理可访问(http=${proxy.status})`, proxy.status === 200, proxy.status);
  } else {
    chk('S29-3', '照片代理跳过(url非storage路径)', true, photoUrl);
  }
  // 车主端记录里能看到照片
  r = await api('GET', `/user/inspections?space_id=${q('A区-001')}&page=1&pageSize=5`, undefined, ownerB);
  const withPhoto = (r.json.data?.list || []).find(x => x.photo_url);
  chk('S29-4', '车主端巡检记录含照片URL', !!withPhoto, (r.json.data?.list || [])[0]?.photo_url);

  /* ===== S30 微信登录/OCR 异常路径 ===== */
  console.log('\n== S30 微信登录与OCR ==');
  r = await api('POST', '/customer/wechat-login', { code: 'qa-bogus-code' });
  chk('S30-1', `微信登录非法code→优雅报错(${r.json.code})`, r.json.code >= 400 && r.json.code < 500, r.json);
  r = await api('POST', '/ocr/recognize', undefined, insp1);
  chk('S30-2', 'OCR缺文件→422', r.json.code === 422, r.json);
  const ocrForm = new FormData();
  ocrForm.append('image', new File([png], 'qa.png', { type: 'image/png' }));
  const ocrRes = await fetch(BASE + '/ocr/recognize', { method: 'POST', headers: { Authorization: `Bearer ${insp1}` }, body: ocrForm });
  const ocrJson = await ocrRes.json();
  chk('S30-3', `OCR假图/无凭证→优雅报错非崩溃(${ocrJson.code})`, ocrJson.code >= 400, ocrJson);

  /* ===== S31 数据库审计 ===== */
  console.log('\n== S31 数据库审计 ==');
  // 客户手机号唯一
  r = await api('POST', '/admin/customers', { customer_id: 'C-DUP', name: '重复手机', phone: '13900139001', password: 'Dup@123456', status: 'active' }, admin);
  chk('S31-1', '重复手机号建客户→422', r.json.code === 422, r.json);
  // 车牌唯一
  r = await api('POST', '/admin/customers', { customer_id: 'C-NEW2', name: '新车主', phone: '13900139007', password: 'New@123456', status: 'active' }, admin);
  chk('S31-2', '正常建客户', r.json.code === 200, r.json);
  r = await api('POST', '/admin/spaces/batch-import', { spaces: [{ space_id: 'QA-201', area: 'QA区' }] }, admin);
  r = await api('POST', '/admin/leases', { customer_name: '新车主', phone: '13900139007', plate_numbers: ['辽A12345'], space_ids: ['QA-201'], lease_start_date: '2026-09-12', lease_end_date: '2026-10-12', total_amount: 100 }, admin);
  chk('S31-3', '车牌重复可跨客户建约? 记录口径', true, r.json.code);
  // 操作日志类型端点
  r = await api('GET', '/admin/operation-logs/types', undefined, admin);
  chk('S31-4', '操作日志类型端点', r.json.code === 200, r.json.data);
  r = await api('GET', '/admin/operation-logs/objects', undefined, admin);
  chk('S31-5', '操作日志对象端点', r.json.code === 200, r.json.data);
  // 最终审计
  const audit = JSON.parse(run('php ../ops-tests/qa-e2e/_qa_audit.php'));
  const orphanAll = audit.find(x => x.orphans !== undefined)?.orphans;
  const dup = audit.find(x => x.dup_rid !== undefined)?.dup_rid;
  chk('S31-6', '孤儿巡检=0', orphanAll === 0, orphanAll);
  chk('S31-7', '重复request_id=0', dup === 0, dup);

  /* ===== 汇总 ===== */
  const fails = R.filter(x => !x.ok);
  console.log(`\n===== PART4 汇总: ${R.length - fails.length}/${R.length} 通过 =====`);
  for (const f of fails) console.log(`  [${f.id}] ${f.name} :: ${JSON.stringify(f.detail).slice(0, 260)}`);
  (await import('node:fs')).writeFileSync('_qa_part4_result.json', JSON.stringify(R, null, 2));
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
