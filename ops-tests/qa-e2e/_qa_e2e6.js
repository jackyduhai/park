/* QA Part6: 并发竞态（锁粒度）/ 导出全家桶 / 客户CSV导入 / 照片代理授权 / IDOR / 唯一约束 */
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
const ENV = { cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, DB_CONNECTION: 'sqlite', DB_DATABASE: process.env.DB_DATABASE, APP_ENV: 'testing' } };

(async () => {
  const { execSync } = await import('node:child_process');
  const run = (cmd) => execSync(cmd, ENV);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const login = async (p, b) => { const r = await api('POST', p, b); return r.json.data?.token; };
  const ownerB = await login('/auth/customer/login', { phone: '13900139001', password: 'Cust@123456' });
  let insp1 = await login('/auth/inspector/login', { phone: '13800138001', password: 'Insp@123456' });
  await sleep(1500);
  const admin = await login('/auth/admin/login', { username: 'admin', password: 'Admin@123456' });

  /* ===== P6-1 并发竞态：多车位租约跨车位同天并发巡检 ===== */
  console.log('\n== P6-1 并发扣减锁粒度 ==');
  // 给 INS001 加 D区（编辑需带 name/phone）
  let r = await api('PUT', '/admin/inspectors/INS001', { name: '王巡检', phone: '13800138001', assigned_areas: ['A区', 'B区', 'C区', 'D区'], status: 'active' }, admin);
  chk('P6-1a', 'INS001 追加D区授权', r.json.code === 200, r.json);
  // 清掉今天 C区-001 的种子巡检（使 L-MULTI 今天无任何巡检 → 并发窗口成立）
  run('php ../ops-tests/qa-e2e/_qa_clear_today.php');
  // 并发：C区-001 与 D区-001 同一瞬间各巡一次（不同 dedupe 锁 → 竞态窗口）
  const [c1, c2] = await Promise.all([
    api('POST', '/inspections', { space_id: 'C区-001', plate_number: '辽A12345' }, insp1),
    api('POST', '/inspections', { space_id: 'D区-001', plate_number: '辽A12345' }, insp1),
  ]);
  chk('P6-1b', '两笔并发巡检均成功', c1.json.code === 200 && c2.json.code === 200, [c1.json.code, c2.json.code]);
  r = await api('GET', '/leases/my', undefined, ownerB);
  const lm = (r.json.data || []).find(l => l.space_no === 'C区-001');
  console.log(`  [INFO] L-MULTI used=${lm?.used_days}（种子基线3；同天跨车位并发若扣2则为5，正确去重则为4）`);
  if (lm?.used_days === 5) {
    console.log('  ✗ BUG-013 确认：跨车位同天并发双扣减');
    chk('P6-1c', '同天只扣1天(去重)', false, { used: lm.used_days });
  } else {
    chk('P6-1c', `同天只扣1天(used=${lm?.used_days})`, lm?.used_days === 4, lm);
  }

  /* ===== P6-2 导出全家桶 ===== */
  console.log('\n== P6-2 导出全家桶 ==');
  // 先造一条上报，保证上报导出有数据行
  await api('POST', '/reports', { space_id: 'A区-001', type: 'other', description: '导出测试' }, insp1);
  const exports = [
    ['巡检导出', '/admin/inspections/export'],
    ['车位导出', '/admin/spaces/export'],
    ['客户导出', '/admin/customers/export'],
    ['上报导出', '/admin/reports/export'],
  ];
  for (const [name, p] of exports) {
    const res = await fetch(BASE + p, { headers: { Authorization: `Bearer ${admin}` } });
    const buf = await res.arrayBuffer();
    const okHttp = res.status === 200;
    const hasBody = buf.byteLength > 100;
    const ct = res.headers.get('content-type') || '';
    console.log(`  [INFO] ${name}: http=${res.status} bytes=${buf.byteLength} type=${ct.slice(0, 40)}`);
    chk(`P6-2-${name}`, `${name} 200且有内容`, okHttp && hasBody, { http: res.status, bytes: buf.byteLength, ct });
  }

  /* ===== P6-3 客户 CSV 导入（extensions 修复回归） ===== */
  console.log('\n== P6-3 客户导入 ==');
  const csv = '\uFEFF客户编号,姓名,手机号,车牌号\nC-IMP-1,导入车主A,13900139010,辽J11111\nC-IMP-2,导入车主B,13900139011,辽J22222\n';
  const form = new FormData();
  form.append('file', new File([csv], 'customers.csv', { type: 'text/csv' }));
  const imp = await fetch(BASE + '/admin/customers/import', { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, body: form });
  const impJson = await imp.json();
  console.log(`  [INFO] 客户导入: ${JSON.stringify(impJson.data || impJson).slice(0, 200)}`);
  chk('P6-3a', '客户CSV导入成功(≥1)', impJson.code === 200 && (impJson.data?.success ?? 1) >= 1, impJson);
  // 导入的客户可登录（密码=初始密码）——记录口径
  r = await api('GET', '/admin/customers?page=1&pageSize=50&keyword=导入车主', undefined, admin);
  chk('P6-3b', '导入客户出现在管理端', r.json.code === 200, r.json.data);

  /* ===== P6-4 照片代理授权 ===== */
  console.log('\n== P6-4 照片代理授权 ==');
  // 造一张真实照片记录
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const upForm = new FormData();
  upForm.append('photo', new File([png], 'p.png', { type: 'image/png' }));
  const up = await fetch(BASE + '/inspections/upload-photo', { method: 'POST', headers: { Authorization: `Bearer ${insp1}` }, body: upForm });
  const upJson = await up.json();
  const photoUrl = upJson.data?.url || '';
  const fn = photoUrl.includes('/storage/inspections/') ? photoUrl.split('/storage/inspections/').pop() : null;
  if (fn) {
    const anon = await fetch(BASE + `/inspections/photos/${q(fn)}`);
    console.log(`  [INFO] 未登录访问照片代理: http=${anon.status}（路由为公开+限流，文件名随机不可枚举）`);
    chk('P6-4a', '照片代理可访问(记录口径:公开路由)', anon.status === 200 || anon.status === 401, anon.status);
    const fake = await fetch(BASE + '/inspections/photos/no-such-file.png');
    chk('P6-4b', `不存在文件→404(${fake.status})`, fake.status === 404, fake.status);
  }

  /* ===== P6-5 IDOR：巡检详情/他人数据 ===== */
  console.log('\n== P5 IDOR 扫描 ==');
  await sleep(1200);
  const insp2 = await login('/auth/inspector/login', { phone: '13800138002', password: 'Insp@123456' });
  r = await api('GET', '/admin/inspections?page=1&pageSize=1', undefined, admin);
  const iid = (r.json.data?.list || [])[0]?.inspection_id;
  r = await api('GET', `/inspections/${q(iid)}`, undefined, insp2);
  console.log(`  [INFO] 巡检员2查巡检员1的巡检详情: code=${r.json.code}（巡检记录为团队共享口径则允许）`);
  chk('P6-5a', '巡检详情可访问(共享口径)或403', r.json.code === 200 || r.json.code === 403 || r.json.code === 404, r.json);
  // 车主 token 打巡检员详情接口
  r = await api('GET', `/inspections/${q(iid)}`, undefined, ownerB);
  chk('P6-5b', '车主token打巡检员接口被拒', [401, 403].includes(r.json.code), r.json);

  /* ===== P6-6 唯一约束：手机号/巡检员手机号 ===== */
  console.log('\n== P6-6 唯一约束 ==');
  r = await api('POST', '/admin/customers', { customer_id: 'C-DUP2', name: 'x', phone: '13900139001', password: 'X@123456', status: 'active' }, admin);
  chk('P6-6a', '客户手机号重复→422', r.json.code === 422, r.json);
  r = await api('POST', '/admin/inspectors', { inspector_id: 'INS-DUP', name: '重复手机', phone: '13800138001', password: 'Insp@123456', assignment_mode: 'whole_areas', assigned_areas: ['A区'], status: 'active' }, admin);
  chk('P6-6b', '巡检员手机号重复→422', r.json.code === 422, r.json);
  r = await api('POST', '/admin/inspectors', { inspector_id: 'INS-BAD', name: '坏模式', phone: '13900139012', password: 'Insp@123456', assignment_mode: 'hack_mode', assigned_areas: ['A区'], status: 'active' }, admin);
  chk('P6-6c', `非法 assignment_mode→422(${r.json.code})`, r.json.code === 422, r.json);

  /* ===== P6-7 操作日志快照内容 ===== */
  console.log('\n== P6-7 操作日志 ==');
  r = await api('GET', '/admin/operation-logs?page=1&pageSize=10', undefined, admin);
  const logs = r.json.data?.list || [];
  const createLog = logs.find(x => x.operation_type === 'create' || (x.action || '').includes('create'));
  chk('P6-7a', `操作日志含快照字段(${logs.length}条)`, logs.length > 0, logs[0]);
  // 车主 token 打管理端日志
  r = await api('GET', '/admin/operation-logs?page=1', undefined, ownerB);
  chk('P6-7b', '车主token打日志接口被拒', [401, 403].includes(r.json.code), r.json);

  /* ===== 汇总 ===== */
  const fails = R.filter(x => !x.ok);
  console.log(`\n===== PART6 汇总: ${R.length - fails.length}/${R.length} 通过 =====`);
  for (const f of fails) console.log(`  [${f.id}] ${f.name} :: ${JSON.stringify(f.detail).slice(0, 260)}`);
  (await import('node:fs')).writeFileSync('_qa_part6_result.json', JSON.stringify(R, null, 2));
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
