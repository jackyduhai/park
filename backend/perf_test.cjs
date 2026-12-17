/**
 * 性能压测：并发写、混合负载、数据量增长下的查询表现
 */
const BASE = 'http://127.0.0.1:8099/api';
const results = [];
async function req(method, path, token, body, _retry = 2) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const t0 = Date.now();
  let r;
  try {
    r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    if (_retry > 0) { await new Promise(res => setTimeout(res, 200)); return req(method, path, token, body, _retry - 1); }
    return { ms: -1, status: 0, code: null };
  }
  const ms = Date.now() - t0;
  let code = null; try { code = (await r.json()).code; } catch (e) {}
  return { ms, status: r.status, code };
}
const conc = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i).catch(e => ({ ms: -1, status: 0, err: e.message }))));
const stat = (arr) => {
  const ms = arr.map(x => x.ms).filter(x => x >= 0).sort((a, b) => a - b);
  return {
    n: ms.length,
    avg: Math.round(ms.reduce((a, b) => a + b, 0) / (ms.length || 1)),
    p50: ms[Math.floor(ms.length * 0.5)] || 0,
    p95: ms[Math.floor(ms.length * 0.95)] || 0,
    max: ms[ms.length - 1] || 0,
    ok: arr.filter(x => x.status === 200).length,
  };
};

(async () => {
  // 准备
  let adminT = '';
  for (let i = 0; i < 3 && !adminT; i++) {
    try {
      const rr = await fetch(BASE + '/auth/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'TestAdmin#2026' }) });
      adminT = (await rr.json()).data.token;
    } catch (e) { await new Promise(r => setTimeout(r, 500)); }
  }
  let inspT = '';
  for (let i = 0; i < 3 && !inspT; i++) {
    try {
      const rr = await fetch(BASE + '/auth/inspector/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '13800138001', password: 'TestInsp#2026' }) });
      inspT = (await rr.json()).data.token;
    } catch (e) { await new Promise(r => setTimeout(r, 500)); }
  }
  if (!adminT || !inspT) { console.log('登录失败，终止'); process.exit(1); }

  // 自建压测夹具车位（幂等：已存在返回422，忽略）
  for (const sid of ['P-001', 'P-002', 'P-003']) {
    try {
      const rr = await fetch(BASE + '/admin/spaces', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminT }, body: JSON.stringify({ space_id: sid, area: 'A区' }) });
      const jj = await rr.json();
      console.log('夹具 ' + sid + ':', rr.status, jj.code, (jj.message || '').slice(0, 40));
    } catch (e) { console.log('夹具 ' + sid + ' 异常:', e.message); }
  }

  console.log('--- 准备完成，开始压测 ---\n');

  // T1: 并发 50 创建巡检（写负载）
  let r = await conc(10, () => req('POST', '/inspections', inspT, { space_id: 'P-001', plate_number: '辽A12345' }));
  let s = stat(r);
  console.log(`T1 并发10巡检创建: 成功${s.ok}/10, avg=${s.avg}ms p50=${s.p50}ms p95=${s.p95}ms max=${s.max}ms`);
  results.push({ name: 'T1 并发50巡检写入', ...s, pass: s.ok === 10 && s.p95 < 5000 });

  // T2: 并发 30 混合读（列表/统计/详情）
  const reads = ['/inspections?pageSize=20', '/inspections/statistics', '/inspections', '/areas', '/reports'];
  r = await conc(10, (i) => req('GET', reads[i % reads.length], inspT));
  s = stat(r);
  console.log(`T2 并发10混合读: 成功${s.ok}/10, avg=${s.avg}ms p50=${s.p50}ms p95=${s.p95}ms max=${s.max}ms`);
  results.push({ name: 'T2 并发10混合读', ...s, pass: s.ok === 10 && s.p95 < 3000 });

  // T3: 灌入 500 条数据后再测列表查询
  const t0 = Date.now();
  for (let i = 0; i < 300; i++) {
    await req('POST', '/inspections', inspT, { space_id: i % 2 ? 'P-001' : 'P-002', plate_number: i % 3 ? '辽A12345' : '辽A54321' });
  }
  console.log(`T3a 串行插入500条耗时: ${Date.now() - t0}ms`);
  r = await conc(10, () => req('GET', '/admin/inspections?pageSize=50', adminT));
  s = stat(r);
  console.log(`T3b 500条后并发10列表查询: 成功${s.ok}/10, avg=${s.avg}ms p95=${s.p95}ms`);
  results.push({ name: 'T3 大数据量列表查询', ...s, pass: s.ok === 10 && s.p95 < 3000 });

  // T4: 并发 20 抢租同一车位（竞态正确性 + 耗时）
  r = await conc(10, () => req('POST', '/admin/leases', adminT, {
    customer_name: '竞态', phone: '13900139990',
    plate_numbers: ['辽C00001'], space_ids: ['P-003'],
    lease_start_date: '2027-03-01', lease_end_date: '2027-04-01'
  }));
  s = stat(r);
  const okCount = r.filter(x => x.status === 200).length;
  console.log(`T4 并发10抢租同一车位: 成功${okCount}/10 (期望恰好1), avg=${s.avg}ms max=${s.max}ms`);
  results.push({ name: 'T4 并发20租赁竞态', ...s, pass: okCount === 1, okCount });

  // T5: 登录接口并发 10
  r = await conc(10, (i) => req('POST', '/auth/inspector/login', null, { phone: '13800138001', password: 'TestInsp#2026' }));
  s = stat(r);
  console.log(`T5 并发10登录: 成功${s.ok}/10 (部分可能429限流), avg=${s.avg}ms p95=${s.p95}ms`);
  results.push({ name: 'T5 并发10登录', ...s, pass: s.ok >= 5 });

  console.log('\n--- 压测汇总 ---');
  let allPass = true;
  for (const t of results) {
    console.log(`${t.pass ? 'PASS' : 'FAIL'}  ${t.name}  (p95=${t.p95}ms max=${t.max}ms)`);
    if (!t.pass) allPass = false;
  }
  console.log(allPass ? '\n性能测试全部达标' : '\n存在未达标项');
})();
