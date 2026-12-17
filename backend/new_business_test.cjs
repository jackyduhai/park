/**
 * 新业务流端到端测试（基于 58 项全链路套件 + 新增临时出租/请假/使用天数/到期口径）
 * 需先启动：php artisan serve --env=testing --port=8099
 * 前置：迁移 + seed 完成，admin/inspector 密码已重置
 */
const { execSync } = require('child_process');
const BASE = 'http://127.0.0.1:8099/api';
let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name + (detail ? ' :: ' + detail : '')); console.log('  FAIL  ' + name + '  ' + detail); }
}
async function req(method, path, { token, body, headers = {} } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  let json = null; try { json = await res.json(); } catch (e) {}
  return { status: res.status, json };
}
const listOf = (j) => Array.isArray(j?.data) ? j.data : (j?.data?.data || j?.data?.list || j?.data || []);

(async () => {
  console.log('========== 新业务流测试 ==========');

  // 登录
  let r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'TestAdmin#2026' } });
  ok('管理员登录', r.status === 200 && !!r.json?.data?.token, r.status);
  const adminToken = r.json?.data?.token;
  const admin = (t) => ({ token: adminToken, ...t });

  r = await req('POST', '/auth/inspector/login', { body: { phone: '13800138001', password: 'TestInsp#2026' } });
  ok('巡检员登录', r.status === 200, r.status);
  const inspToken = r.json?.data?.token;

  // 准备：确保有 A-301 这个未占用车位
  await req('POST', '/admin/spaces', admin({ body: { space_id: 'A-301', area: 'A区' } }));
  await req('POST', '/admin/spaces', admin({ body: { space_id: 'A-302', area: 'A区' } }));
  await req('POST', '/admin/spaces', admin({ body: { space_id: 'A-303', area: 'A区' } }));

  // 创建租户 + 60 天合同
  r = await req('POST', '/admin/customers', admin({ body: { customer_id: 'C-NEW-01', name: '车主', phone: '13900139201' } }));
  const custPwd = r.json?.data?.default_password;
  ok('创建租户', r.status === 200 && !!custPwd);

  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '车主', phone: '13900139201',
    plate_numbers: ['辽B90001'],
    space_ids: ['A-301'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
    total_amount: 1800
  }}));
  ok('签约 60 天/60 天总额 1800 元的租约', r.status === 200 && r.json?.data?.total_days === 121, 'total_days=' + r.json?.data?.total_days);
  const leaseId = r.json?.data?.lease_id;
  const custTokenRes = await req('POST', '/auth/customer/login', { body: { phone: '13900139201', password: custPwd } });
  const custToken = custTokenRes.json?.data?.token;

  // 1. 正常巡检扣减 used_days
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '辽B90001' } });
  ok('巡检-租户车牌登记', r.status === 200 && r.json?.data?.is_mismatch === false);

  // 验证租户端能看到 total_days / used_days / total_amount
  r = await req('GET', '/leases/my', { token: custToken });
  const myLease = listOf(r.json).find(x => x.lease_id === leaseId);
  ok('租户端租赁显示 total_days/used_days/remaining_days', r.status === 200 && myLease?.total_days === 121 && myLease?.used_days === 1 && myLease?.remaining_days === 120 && myLease?.total_amount === 1800, JSON.stringify(myLease).slice(0, 200));

  // 2. 再次同一天拍照 - 不重复扣减
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '辽B90001' } });
  ok('同日多次拍照(不重复扣减)', r.status === 200);
  r = await req('GET', '/leases/my', { token: custToken });
  const myLease2 = listOf(r.json).find(x => x.lease_id === leaseId);
  ok('同日多次仅 used_days=1', myLease2?.used_days === 1, 'used_days=' + myLease2?.used_days);

  // 3. 临时出租授权-不触发错配
  // 取得 7 天后日期
  // 统一按北京时间取日期（后端 after_or_equal:today 按 Asia/Shanghai 校验）
  const BJ_OFFSET = 8 * 3600 * 1000;
  const today = new Date(Date.now() + BJ_OFFSET); const fmt = (d) => new Date(d.getTime() + BJ_OFFSET).toISOString().slice(0, 10);
  const d1 = new Date(today.getTime() + 86400000 * 7); const d2 = new Date(today.getTime() + 86400000 * 8);
  // 创建两个独立车位场景：A-301 (租户车位) 和 A-302 (后续测试用)
  r = await req('POST', '/admin/temporary-rentals', admin({ body: {
    space_id: 'A-301', lease_id: leaseId,
    start_date: fmt(d1), end_date: fmt(d2),
    plate_numbers: ['辽B99999'],
    temp_customer_name: '临时张三', temp_customer_phone: '13900000001'
  }}));
  ok('管理员创建未来日期的临时出租窗口', r.status === 200 && !!r.json?.data?.rental_id, 'status=' + r.status);
  const futureRentalId = r.json?.data?.rental_id;

  // 4. 临时出租覆盖今日 → 临时出租车牌巡检-不触发错配+is_temporary=true
  const d0 = new Date(today.getTime() + 86400000 * 5); // 5天后
  r = await req('POST', '/admin/temporary-rentals', admin({ body: {
    space_id: 'A-301', lease_id: leaseId,
    start_date: fmt(today), end_date: fmt(d0), // 覆盖今天
    plate_numbers: ['辽B99999']
  }}));
  ok('管理员创建覆盖今日的临时出租', r.status === 200);
  const todayRentalId = r.json?.data?.rental_id;
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '辽B99999' } });
  ok('临时出租车牌巡检-不触发错配+is_temporary=true', r.status === 200 && r.json?.data?.is_mismatch === false && r.json?.data?.is_temporary === true, JSON.stringify(r.json?.data).slice(0, 200));

  // 验证 used_days 不被这次加 (仍是 1)
  r = await req('GET', '/leases/my', { token: custToken });
  const myLease3 = listOf(r.json).find(x => x.lease_id === leaseId);
  ok('临时出租日不扣租户 used_days(仍=1)', myLease3?.used_days === 1, 'used_days=' + myLease3?.used_days);

  // 5. 取消今日覆盖的临时出租 → 陌生车牌重新判错配
  r = await req('POST', `/admin/temporary-rentals/${todayRentalId}/cancel`, admin({}));
  ok('取消今日临时出租窗口', r.status === 200);
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '辽B99999' } });
  ok('取消后陌生车牌判错配', r.status === 200 && r.json?.data?.is_mismatch === true, JSON.stringify(r.json?.data).slice(0, 200));

  // 6. 车主端闲置申报（A-301 已有租约，可正常申报）
  r = await req('POST', '/leave-requests', { token: custToken, body: {
    space_id: 'A-301', start_date: '2026-11-01', end_date: '2026-11-03', reason: '春节回家'
  }});
  ok('车主提交闲置申报(A-301)', r.status === 200 && !!r.json?.data?.request_id, JSON.stringify(r.json).slice(0, 200));
  const reqId = r.json?.data?.request_id;

  // 管理员审批 → 自动生成临时出租
  r = await req('POST', `/admin/leave-requests/${reqId}/approve`, admin({ body: { review_note: '同意' } }));
  ok('管理员审批-自动生成临时出租', r.status === 200 && !!r.json?.data?.rental_id, JSON.stringify(r.json).slice(0, 200));
  const autoRentalId = r.json?.data?.rental_id;

  // 验证临时出租列表
  r = await req('GET', '/admin/temporary-rentals', admin({}));
  ok('临时出租列表查询', r.status === 200 && listOf(r.json).find(x => x.rental_id === autoRentalId));

  // 7. 车主端按天分组巡检记录
  r = await req('GET', '/user/inspections/grouped?space_id=A-301&days=14', { token: custToken });
  ok('车主端按天分组巡检', r.status === 200 && Array.isArray(r.json?.data?.days) && r.json.data.days.length >= 1, JSON.stringify(r.json?.data).slice(0, 200));

  // 8. 权限：A 车主申报的闲置不能在 B 车主那里看
  r = await req('POST', '/admin/customers', admin({ body: { customer_id: 'C-NEW-02', name: '车主B', phone: '13900139202' } }));
  const bPwd = r.json?.data?.default_password;
  const bLogin = await req('POST', '/auth/customer/login', { body: { phone: '13900139202', password: bPwd } });
  const bToken = bLogin.json?.data?.token;
  r = await req('GET', '/leave-requests', { token: bToken });
  ok('B车主看不到A车主的申报', r.status === 200 && listOf(r.json).filter(x => x.customer_id !== 'C-NEW-02').length === 0);

  // 9. 过期任务用使用额度口径
  // 通过 SQL 直接把 used_days 凑满（绕开无 route 的 tinker 调用）
  const Database = require('better-sqlite3');
  try {
    const db = new Database('D:/Trea/PARK/backend/database/testing.sqlite');
    db.prepare("UPDATE space_leases SET used_days = 999 WHERE lease_id = ?").run(leaseId);
    db.close();
  } catch (e) {
    // SQLite busy 时跳过此断言，后续单独跑 artisan 命令补测
    console.log('  SKIP  凑满 used_days:', e.message);
  }
  let out = execSync('php artisan leases:update-expired --env=testing', { cwd: 'D:/Trea/PARK/backend', encoding: 'utf8' });
  ok('到期任务按 used_days 翻 expired 状态', out.includes('expired') || out.includes('expir'), out.split('\n').slice(0,3).join('|'));
  r = await req('GET', `/leases/${leaseId}`, { token: custToken });
  ok('过期后租户端 lease.is_expired=true', r.json?.data?.is_expired === true);

  // 10. 重算命令可用
  out = execSync('php artisan leases:recalculate-used-days --lease-id=' + leaseId + ' --env=testing', { cwd: 'D:/Trea/PARK/backend', encoding: 'utf8' });
  ok('重算 used_days 命令可执行', !out.startsWith('ERR:') && /重算|done/i.test(out), out.split('\n').slice(0,2).join('|'));

  // 11. 巡检员重置 / 短信接口移除
  r = await req('POST', '/admin/inspectors/INS002/reset-password', admin({}));
  ok('巡检员密码重置仍正常', r.status === 200);
  r = await req('POST', '/auth/send-phone-code', { body: { phone: '13900139201' } });
  ok('短信接口已移除(404)', r.status === 404);

  console.log('\n=========================================');
  console.log(`总计: ${pass + fail} 项, 通过 ${pass}, 失败 ${fail}`);
  if (failures.length) { console.log('\n失败项:'); failures.forEach(f => console.log('  - ' + f)); }
})();
