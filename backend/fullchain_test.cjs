/**
 * 全链路业务流 + 安全 + 压力测试脚本（CommonJS）
 * 运行: node backend/fullchain_test.cjs   （需先启动: php artisan serve --env=testing --port=8099）
 */
const { execSync } = require('child_process');
const BASE = 'http://127.0.0.1:8099/api';
let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; failures.push(name + (detail ? ` :: ${detail}` : '')); console.log(`  FAIL  ${name}  ${detail}`); }
}

async function req(method, path, { token, body, headers = {} } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, {
    method, headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* html */ }
  return { status: res.status, json, headers: res.headers };
}

const listOf = (j) => (Array.isArray(j?.data) ? j.data : j?.data?.data || j?.data?.list || j?.data || []);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log('========== 一、全链路业务流测试 ==========');

  // ---- 1. 管理员登录 ----
  let r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'TestAdmin#2026' } });
  ok('管理员登录', r.status === 200 && !!r.json?.data?.token, `status=${r.status}`);
  const adminToken = r.json?.data?.token;
  const admin = (t) => ({ token: adminToken, ...t });

  // ---- 2. 区域与车位（区域创建会自动生成 {code}-001 示例车位）----
  r = await req('POST', '/admin/areas', admin({ body: { code: 'A', name: 'A区' } }));
  ok('创建区域A(自动生成A-001)', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,120)}`);
  r = await req('POST', '/admin/areas', admin({ body: { code: 'B', name: 'B区' } }));
  ok('创建区域B(自动生成B-001)', r.status === 200, `status=${r.status}`);
  r = await req('POST', '/admin/areas', admin({ body: { code: 'A', name: 'A区重复' } }));
  ok('重复创建区域被拒绝', r.status === 400, `status=${r.status}`);

  for (const sid of ['A-101', 'A-102', 'B-101']) {
    r = await req('POST', '/admin/spaces', admin({ body: { space_id: sid, area: 'A区' } }));
    ok(`创建车位 ${sid}`, r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);
  }

  // ---- 3. 创建客户（返回随机密码）----
  r = await req('POST', '/admin/customers', admin({ body: { customer_id: 'C-TEST-002', name: '车主甲', phone: '13900139002' } }));
  const custPassword = r.json?.data?.default_password;
  ok('创建客户(操作日志修复后不再500)', r.status === 200 && !!custPassword, `status=${r.status} ${JSON.stringify(r.json).slice(0,150)}`);

  // ---- 4. 创建租赁 ----
  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '车主甲', phone: '13900139002',
    plate_numbers: ['辽A12345'],
    space_ids: ['A-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
  }}));
  ok('创建租赁', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,200)}`);
  ok('租赁天数与合同一致(无off-by-one,应为121)', r.json?.data?.total_days === 121, `total_days=${r.json?.data?.total_days}`);
  const leaseId = r.json?.data?.lease_id;

  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '车主乙', phone: '13900139003',
    plate_numbers: ['辽A99999'], space_ids: ['A-101'],
    lease_start_date: '2026-10-01', lease_end_date: '2026-11-01',
  }}));
  ok('重复租赁同一车位被拒绝', r.status === 400, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);

  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '车主丙', phone: '13900139004',
    plate_numbers: ['辽A77777'], space_ids: ['A-102', 'B-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-10-31',
  }}));
  ok('多车位租赁创建', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,150)}`);

  // ---- 5. 车主登录 ----
  r = await req('POST', '/auth/customer/login', { body: { phone: '13900139002', password: custPassword } });
  ok('车主登录(随机初始密码)', r.status === 200 && !!r.json?.data?.token, `status=${r.status} ${JSON.stringify(r.json).slice(0,120)}`);
  const custToken = r.json?.data?.token;

  // ---- 6. 车主查看租赁 ----
  r = await req('GET', '/leases/my', { token: custToken });
  ok('车主查看我的租赁', r.status === 200 && listOf(r.json).length >= 1, `status=${r.status} count=${listOf(r.json).length}`);
  r = await req('GET', '/leases/statistics', { token: custToken });
  ok('车主租赁统计(路由不再被{id}吞掉)', r.status === 200 && r.json?.data?.total >= 1, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);
  r = await req('GET', `/leases/${leaseId}`, { token: custToken });
  ok('车主查看租赁详情(所有权校验通过)', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);
  const detail = r.json?.data || {};
  ok('租赁详情字段完整(end_date/remaining_days)', !!detail.end_date && detail.remaining_days !== undefined, `end=${detail.end_date}`);

  // ---- 7. 巡检员登录与权限 ----
  r = await req('POST', '/auth/inspector/login', { body: { phone: '13800138001', password: 'TestInsp#2026' } });
  ok('巡检员登录', r.status === 200 && !!r.json?.data?.token, `status=${r.status}`);
  const inspToken = r.json?.data?.token;

  r = await req('GET', '/areas', { token: inspToken });
  ok('巡检员获取区域列表', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/areas/' + encodeURIComponent('A区') + '/spaces', { token: inspToken });
  ok('巡检员获取授权区域车位', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);

  // ---- 8. 巡检核心流程（错配判定）----
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '辽A·12345' } });
  ok('巡检-正常停车(带·分隔车牌)', r.status === 200 && r.json?.data?.is_mismatch === false, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '辽A54321' } });
  ok('巡检-陌生车牌判错配', r.status === 200 && r.json?.data?.is_mismatch === true, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-102', plate_number: '辽A77777' } });
  ok('巡检-多车位租赁(space_ids)匹配', r.status === 200 && r.json?.data?.is_mismatch === false, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-001', plate_number: '辽A12345' } });
  ok('巡检-未租赁车位停车判错配', r.status === 200 && r.json?.data?.is_mismatch === true, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('GET', '/inspections', { token: inspToken });
  ok('巡检记录列表', r.status === 200 && listOf(r.json).length >= 4, `status=${r.status} count=${listOf(r.json).length}`);
  r = await req('GET', '/inspections/statistics', { token: inspToken });
  ok('巡检统计', r.status === 200 && (r.json?.data?.total ?? 0) >= 4, `status=${r.status} ${JSON.stringify(r.json?.data).slice(0,100)}`);

  // ---- 9. 照片上传 ----
  const pngBuf = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const upload = async (name, buf, type = 'image/png') => {
    const fd = new FormData();
    fd.append('photo', new Blob([buf], { type }), name);
    return fetch(BASE + '/inspections/upload-photo', { method: 'POST', headers: { Authorization: `Bearer ${inspToken}` }, body: fd, redirect: 'manual' })
      .then(async res => ({ status: res.status, json: await res.json().catch(() => null) }));
  };
  r = await upload('test.png', pngBuf);
  ok('巡检照片上传', r.status === 200 && !!r.json?.data?.url, `status=${r.status}`);
  const photoUrl = r.json?.data?.url || '';

  r = await upload('shell.php', pngBuf);
  ok('上传.php文件被拒绝(即使内容是PNG)', r.status === 422, `status=${r.status}`);
  r = await upload('shell.php', Buffer.from('<?php evil();'), 'image/png');
  ok('上传PHP内容被拒绝', r.status === 422, `status=${r.status}`);

  const fname = photoUrl.split('/').pop();
  r = await req('GET', `/inspections/photos/${fname}`);
  ok('图片代理可访问已上传图片', r.status === 200, `status=${r.status}`);
  r = await req('GET', `/inspections/photos/..%2F..%2F.env`);
  ok('图片代理路径穿越被拦截', r.status === 403 || r.status === 404, `status=${r.status}`);

  // ---- 10. 异常上报闭环 ----
  r = await req('POST', '/reports', { token: inspToken, body: { space_id: 'A-101', type: 'occupied', description: '发现车辆被占用', photos: [photoUrl] } });
  ok('异常上报创建(带照片URL)', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,150)}`);
  const reportId = r.json?.data?.id || r.json?.data?.report_id;

  r = await req('GET', '/reports', { token: inspToken });
  ok('巡检员上报列表(不再恒为空)', r.status === 200 && listOf(r.json).length >= 1, `status=${r.status} count=${listOf(r.json).length}`);

  r = await req('PUT', `/admin/reports/${reportId}/handle`, admin({ body: { status: 'resolved', handle_note: '已联系车主挪车' } }));
  ok('管理员处理上报', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,120)}`);
  r = await req('GET', `/admin/reports/${reportId}`, admin({}));
  ok('处理备注已落库(handle_note)', r.json?.data?.handle_note === '已联系车主挪车' && r.json?.data?.status === 'resolved', `handle_note=${r.json?.data?.handle_note}`);

  // ---- 11. 管理员数据面 ----
  r = await req('GET', '/admin/inspections', admin({}));
  ok('管理员巡检列表', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/admin/statistics/dashboard', admin({}));
  ok('管理员仪表盘', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/admin/operation-logs', admin({}));
  ok('操作日志可查询', r.status === 200 && listOf(r.json).length >= 1, `status=${r.status} count=${listOf(r.json).length}`);
  r = await req('GET', '/admin/inspections/export', admin({}));
  ok('巡检记录导出(无筛选参数不再500)', r.status === 200, `status=${r.status}`);

  // ---- 12. 定时任务 ----
  const artisan = (cmd) => {
    try { return execSync(`php artisan ${cmd} --env=testing`, { cwd: 'D:/Trea/PARK/backend', encoding: 'utf8' }); }
    catch (e) { return 'ERR: ' + (e.stdout || e.message); }
  };
  let out = artisan('leases:update-expired --dry-run');
  ok('过期租约任务可执行', !out.startsWith('ERR:'), out.split('\n')[0]);
  out = artisan('reminders:send-expiry --days=30');
  ok('到期提醒任务可执行', !out.startsWith('ERR:'), out.split('\n')[0]);
  out = artisan('leases:update-remaining-days');
  ok('剩余天数任务可执行', !out.startsWith('ERR:'), out.split('\n')[0]);

  console.log('\n========== 二、安全测试 ==========');

  r = await req('GET', '/admin/areas');
  ok('S1 未登录访问管理接口被拒(401 JSON)', r.status === 401 && !!r.json, `status=${r.status}`);

  r = await req('GET', '/admin/areas', { token: inspToken });
  ok('S2 巡检员访问管理接口被拒', r.status === 401 || r.status === 403, `status=${r.status}`);
  r = await req('GET', '/admin/customers', { token: custToken });
  ok('S2b 车主访问管理接口被拒', r.status === 401 || r.status === 403, `status=${r.status}`);

  r = await req('GET', `/leases/${leaseId}`);
  ok('S3a 未登录访问他人租赁被拒', r.status === 401, `status=${r.status}`);
  r = await req('POST', '/auth/customer/login', { body: { phone: '13900139001', password: 'test123456' } });
  const custBToken = r.json?.data?.token;
  r = await req('GET', `/leases/${leaseId}`, { token: custBToken });
  ok('S3b 车主B访问车主A租赁被拒(IDOR)', r.status === 403 || r.status === 404, `status=${r.status} ${JSON.stringify(r.json).slice(0,80)}`);

  // 校验错误现在应为 422 JSON（ForceJsonResponse 中间件，未带 Accept 头也一样）
  r = await req('POST', '/admin/spaces', admin({ body: { area: 'A区' } }));
  ok('S3c 缺参数返回422 JSON(不再302重定向)', r.status === 422 && !!r.json, `status=${r.status}`);

  let throttleHit = false;
  for (let i = 0; i < 6; i++) {
    r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'wrong-' + i } });
    if (r.status === 429) { throttleHit = true; break; }
  }
  ok('S4 登录爆破触发限流(≤6次)', throttleHit, '6次内未触发429');
  await sleep(61000);
  r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'TestAdmin#2026' } });
  ok('S4b 限流窗口过后可正常登录', r.status === 200, `status=${r.status}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: "A-101' OR 1=1--", plate_number: "辽A'; DROP TABLE inspections;--" } });
  ok('S5 SQL注入字符串被校验/无害化', [200, 404, 422].includes(r.status), `status=${r.status}`);
  r = await req('GET', '/admin/customers?search=%27%20OR%201%3D1--', admin({}));
  ok('S5b 搜索参数注入无害', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/inspections', { token: inspToken });
  ok('S5c inspections表未被注入破坏', r.status === 200, `status=${r.status}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '辽A12345', photo_url: 'javascript:alert(1)' } });
  ok('S7 photo_url含javascript协议', [200, 422].includes(r.status), `status=${r.status}`);

  console.log('\n========== 三、压力测试 ==========');

  const conc = async (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i).catch(e => ({ status: 0, err: e.message }))));

  let t0 = Date.now();
  let results = await conc(20, () => req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '辽A12345' } }));
  const p1Time = Date.now() - t0;
  const okCount = results.filter(x => x.status === 200).length;
  ok(`P1 并发20创建巡检: ${okCount}/20 成功, 耗时 ${p1Time}ms`, okCount >= 18, `成功=${okCount}`);

  results = await conc(5, () => req('POST', '/admin/leases', admin({ body: {
    customer_name: '竞态测试', phone: '13900139100',
    plate_numbers: ['辽B88888'], space_ids: ['B-001'],
    lease_start_date: '2027-01-01', lease_end_date: '2027-02-01',
  }})));
  // B-001 为空闲车位 → 并发抢租必须恰好 1 个成功、其余被拒（验证原子锁防竞态）
  const successCount = results.filter(x => x.status === 200).length;
  const rejectCount = results.filter(x => x.status === 400 || x.status === 409).length;
  ok(`P2 并发5抢租同一空闲车位: 恰好1成功4拒绝(无竞态穿透)`, successCount === 1 && rejectCount === 4,
    `成功=${successCount} 拒绝=${rejectCount} 状态码=${JSON.stringify(results.map(x => x.status))}`);

  // 释放手机号占用，避免重复
  await req('DELETE', '/admin/customers/C-TEST-RACE', admin({})).catch(()=>{});

  t0 = Date.now();
  for (let i = 0; i < 100; i++) {
    await req('POST', '/inspections', { token: inspToken, body: { space_id: i % 2 ? 'A-101' : 'A-102', plate_number: i % 3 ? '辽A12345' : '辽A54321' } });
  }
  const insertTime = Date.now() - t0;
  t0 = Date.now();
  r = await req('GET', '/admin/inspections?pageSize=50', admin({}));
  const listTime = Date.now() - t0;
  ok(`P3 批量100插入 ${insertTime}ms, 列表查询 ${listTime}ms`, listTime < 2000, `list=${listTime}ms`);
  r = await req('GET', '/admin/statistics/dashboard', admin({}));
  // 高频请求可能触发 100/分钟 API 限流（429 本身是预期行为）
  ok('P3b 仪表盘聚合正常(或被限流429)', r.status === 200 || r.status === 429, `status=${r.status}`);

  console.log('\n=========================================');
  console.log(`总计: ${pass + fail} 项, 通过 ${pass}, 失败 ${fail}`);
  if (failures.length) {
    console.log('\n失败项:');
    failures.forEach(f => console.log('  - ' + f));
  }
})();
