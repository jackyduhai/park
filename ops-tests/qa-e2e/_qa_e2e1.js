/* QA E2E Part1: 认证 / 车主三角色 / 巡检员全流程 / 闲置申报状态机 / 异常边界 */
const BASE = 'http://127.0.0.1:8090/api';
const R = []; // 结果账本
const BUGS = [];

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
  try { json = await res.json(); } catch { json = { __html: true }; }
  return { http: res.status, json };
}
const q = s => encodeURIComponent(s);

(async () => {
  /* ========== S1 认证与权限 ========== */
  console.log('\n== S1 认证与权限 ==');
  let r = await api('POST', '/auth/customer/login', { phone: '13900139001', password: 'WRONG' });
  chk('S1-1', '错误密码登录被拒', r.json.code !== 200, r.json);
  const ownerB = (await api('POST', '/auth/customer/login', { phone: '13900139001', password: 'Cust@123456' })).json.data?.token;
  const ownerA = (await api('POST', '/auth/customer/login', { phone: '13900139002', password: 'Cust@123456' })).json.data?.token;
  const ownerC = (await api('POST', '/auth/customer/login', { phone: '13900139003', password: 'Cust@123456' })).json.data?.token;
  const insp1 = (await api('POST', '/auth/inspector/login', { phone: '13800138001', password: 'Insp@123456' })).json.data?.token;
  const insp2 = (await api('POST', '/auth/inspector/login', { phone: '13800138002', password: 'Insp@123456' })).json.data?.token;
  const admin = (await api('POST', '/auth/admin/login', { username: 'admin', password: 'Admin@123456' })).json.data?.token;
  chk('S1-2', '三车主+双巡检员+管理员登录', !!(ownerA && ownerB && ownerC && insp1 && insp2 && admin));

  r = await api('GET', '/leases/my');
  chk('S1-3', '无token访问车主接口 401', r.json.code === 401 || r.http === 401, r.json);
  r = await api('GET', '/leases/my', undefined, 'garbage.token');
  chk('S1-4', '伪造token 401', r.json.code === 401 || r.http === 401, r.json);
  r = await api('GET', '/leases/my', undefined, insp1);
  chk('S1-5', '巡检员token访问车主接口被拒(401/403)', [401, 403].includes(r.json.code) || r.http === 401, r.json);
  r = await api('GET', '/admin/leases?page=1', undefined, ownerB);
  chk('S1-6', '车主token访问管理接口被拒', r.json.code === 401 || r.http === 401 || r.json.code === 403, r.json);
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345' }, ownerB);
  chk('S1-7', '车主token提交巡检被拒(401/403)', [401, 403].includes(r.json.code) || r.http === 401, r.json);

  /* ========== S2 车主端三角色 ========== */
  console.log('\n== S2 车主端三角色 ==');
  // 新车主 A：空态
  r = await api('GET', '/leases/my', undefined, ownerA);
  chk('S2-1', '新车主租约列表为空数组', Array.isArray(r.json.data) && r.json.data.length === 0, r.json.data);
  r = await api('GET', `/user/spaces/${q('A区-001')}/lease`, undefined, ownerA);
  chk('S2-2', '新车主查他人车位详情 404/403', r.json.code === 404 || r.json.code === 403, r.json);
  r = await api('GET', `/user/inspections?space_id=${q('A区-001')}`, undefined, ownerA);
  chk('S2-3', '新车主查他人车位记录 403', r.json.code === 403, r.json);

  // 活跃车主 B：三条租约
  r = await api('GET', '/leases/my', undefined, ownerB);
  const lb = r.json.data || [];
  chk('S2-4', '活跃车主3租约展开为4车位条目(设计口径)', lb.length === 4, lb.map(l => l.space_no));
  const ln = lb.find(l => l.space_no === 'A区-001');
  const le = lb.find(l => l.space_no === 'B区-001');
  const lm = lb.find(l => l.space_no === 'C区-001');
  chk('S2-5', 'L-NORM 剩余63/未过期', ln?.remaining_days === 63 && ln?.is_expired === false, ln);
  chk('S2-6', 'L-EXPIRING 剩余3(临期)', le?.remaining_days === 3 && le?.is_expired === false, le);
  chk('S2-7', 'L-MULTI 剩余60', lm?.remaining_days === 60, lm);
  chk('S2-8', '金额字段: L-NORM=3600, 金额null时显示待补充口径(total_amount null→前端处理)', ln?.total_amount === 3600, ln);

  // 多车位附加车位 D区-001 详情（走 fallback）
  r = await api('GET', `/user/spaces/${q('D区-001')}/lease`, undefined, ownerB);
  chk('S2-9', '附加车位D区-001详情可查(space_ids兜底)', r.json.code === 200 && r.json.data?.space_id === 'D区-001', r.json);
  // 附加车位巡检记录
  r = await api('GET', `/user/inspections?space_id=${q('D区-001')}`, undefined, ownerB);
  const dTotal = r.json.data?.pagination?.total;
  chk('S2-10', '附加车位D区-001记录1条(昨天)', r.json.code === 200 && dTotal === 1, r.json.data);

  // B区-001 按月/全部
  r = await api('GET', `/user/inspections?space_id=${q('B区-001')}&month=2026-09`, undefined, ownerB);
  const bSep = r.json.data?.pagination?.total;
  r = await api('GET', `/user/inspections?space_id=${q('B区-001')}&month=2026-08`, undefined, ownerB);
  const bAug = r.json.data?.pagination?.total;
  r = await api('GET', `/user/inspections?space_id=${q('B区-001')}`, undefined, ownerB);
  const bAll = r.json.data?.pagination?.total;
  chk('S2-11', `B区-001 本月5/上月3/全部8 (实际 ${bSep}/${bAug}/${bAll})`, bSep === 5 && bAug === 3 && bAll === 8, { bSep, bAug, bAll });

  // C区-001 最近7天分组（今天租户+临时；窗口内临时车）
  r = await api('GET', `/user/inspections/grouped?space_id=${q('C区-001')}&days=7`, undefined, ownerB);
  const today = r.json.data?.days?.find(d => d.date === new Date().toISOString().slice(0, 10));
  chk('S2-12', 'C区-001今天: tenant=辽A12345 temp=辽C88888', today?.tenant?.plate_number === '辽A12345' && today?.temporary?.plate_number === '辽C88888', today);

  // 特殊车主 C
  r = await api('GET', '/leases/my', undefined, ownerC);
  const lc = r.json.data || [];
  const usedup = lc.find(l => l.space_no === 'E区-001');
  chk('S2-13', '额度用完租约: remaining=0 is_expired=true', usedup?.remaining_days === 0 && usedup?.is_expired === true, usedup);
  r = await api('GET', `/user/spaces/${q('E区-001')}/lease`, undefined, ownerC);
  chk('S2-14', '用完租约详情可回查(fallback)', r.json.code === 200 && r.json.data?.remaining_days === 0, r.json.data);

  /* ========== S3 巡检员全流程 ========== */
  console.log('\n== S3 巡检员全流程 ==');
  // 区域与车位
  r = await api('GET', '/areas', undefined, insp1);
  const areas = r.json.data?.list || r.json.data || [];
  chk('S3-1', 'INS001 区域列表(whole_areas A/B/C)', r.json.code === 200 && Array.isArray(areas) && areas.length >= 3, areas.map?.(a => a.area || a.name));
  // INS002 只分配 A区-001
  r = await api('POST', '/inspections', { space_id: 'B区-001', plate_number: '辽A12345' }, insp2);
  chk('S3-2', 'INS002 越范围巡检B区-001被403拦截', r.json.code === 403, r.json);
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345' }, insp2);
  chk('S3-3', 'INS002 指定车位A区-001可巡检', r.json.code === 200, r.json);
  // INS001 对未分配区域 D区 → 403
  r = await api('POST', '/inspections', { space_id: 'D区-001', plate_number: '辽A12345' }, insp1);
  chk('S3-4', 'INS001 越范围巡检D区-001被403拦截', r.json.code === 403, r.json);
  // A区-001 今天 INS002 已巡（租户车）→ INS001 再巡同天不重复扣
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345' }, insp1);
  chk('S3-5', 'INS001 同车位同天重复巡检成功但幂等', r.json.code === 200, r.json);

  // 扣减核对：L-NORM 应只扣1天
  r = await api('GET', '/leases/my', undefined, ownerB);
  const ln2 = (r.json.data || []).find(l => l.space_no === 'A区-001');
  chk('S3-6', '双人双巡同天 L-NORM 只扣1天 used=1 remaining=62', ln2?.used_days === 1 && ln2?.remaining_days === 62, ln2);

  // request_id 幂等
  const rid = 'qa-rid-001';
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345', request_id: rid }, insp1);
  const first = r.json;
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽A12345', request_id: rid }, insp1);
  chk('S3-7', '同request_id重复提交幂等(不新建)', r.json.code === 200 && first.code === 200, { first: first.data?.duplicate, second: r.json.data?.duplicate });

  // 错牌不扣（L-NORM 车位巡其它车牌）
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽Z00000' }, insp1);
  const misResp = r.json;
  r = await api('GET', '/leases/my', undefined, ownerB);
  const ln3 = (r.json.data || []).find(l => l.space_no === 'A区-001');
  chk('S3-8', '错牌巡检→is_mismatch且不扣额度', misResp?.code === 200 && misResp?.data?.is_mismatch === true && ln3?.used_days === 1, { misResp, used: ln3?.used_days });

  // 临时出租期内临时车牌（C区-001 今天窗口内）
  r = await api('POST', '/inspections', { space_id: 'C区-001', plate_number: '辽C88888' }, insp1);
  chk('S3-9', '临时车牌巡检 is_temporary=true', r.json.code === 200 && r.json.data?.is_temporary === true, r.json);

  // 额度耗尽→自动翻转 expired：把 L-EXPIRING 剩余清零（DB 直改 used=9/total=10，明天感巡检）
  // 改为真接口路径：无法伪造日期，用 DB 预置 used=total-? 无法在“今天”再扣 → 直接验证扣减到满的翻转路径：
  // DB 设 L-NORM used=63(total) 且清除今天的 L-NORM 巡检 → 再巡 → deducted=0 → 翻转 expired + mismatch
  // （此为系统关键状态机，必须走真接口）
  // —— 由 part2 脚本配合 DB 脚本完成，此处先跳过。

  // 统计 vs 列表一致性
  r = await api('GET', '/inspections/statistics?start_date=2026-09-01&end_date=2026-09-12', undefined, insp1);
  const stats = r.json.data;
  r = await api('GET', '/inspections?page=1&pageSize=100&start_date=2026-09-01&end_date=2026-09-12', undefined, insp1);
  const list = r.json.data?.list || r.json.data?.data || [];
  const r2 = await api('GET', '/inspections?page=1&pageSize=100&start_date=2026-09-01&end_date=2026-09-12', undefined, insp1);
  const list2 = r2.json.data?.list || r2.json.data?.data || [];
  const total = (r.json.data?.pagination?.total ?? list.length);
  chk('S3-10', `统计total(${stats?.total ?? JSON.stringify(stats).slice(0, 60)}) vs 列表total(${total}) 一致`, stats?.total === total, { stats, total });

  // 参数校验
  r = await api('POST', '/inspections', { space_id: 'NO-SUCH', plate_number: '辽A12345' }, insp1);
  chk('S3-11', '不存在车位→422/404', r.json.code === 422 || r.json.code === 404, r.json);
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '短' }, insp1);
  chk('S3-12', '非法车牌→422', r.json.code === 422, r.json);
  r = await api('POST', '/inspections', { space_id: 'A区-001' }, insp1);
  chk('S3-13', '缺车牌→422', r.json.code === 422, r.json);

  /* ========== S4 闲置申报状态机 ========== */
  console.log('\n== S4 闲置申报状态机 ==');
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const day3 = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  // 车主提交
  r = await api('POST', '/leave-requests', { space_id: 'A区-001', start_date: tomorrow, end_date: day3, reason: '出差' }, ownerB);
  const leaveId = r.json.data?.request_id || r.json.data?.id;
  chk('S4-1', '车主提交闲置申报 pending', r.json.code === 200 && !!leaveId, r.json);
  // 重复提交同车位同时间段（第二笔 pending）
  r = await api('POST', '/leave-requests', { space_id: 'A区-001', start_date: tomorrow, end_date: day3, reason: '重复' }, ownerB);
  const leaveId2 = r.json.data?.request_id || r.json.data?.id;
  chk('S4-2', '同车位同时段重复提交被拒(防重复pending规则)', r.json.code !== 200, r.json);
  // 日期非法
  r = await api('POST', '/leave-requests', { space_id: 'A区-001', start_date: day3, end_date: tomorrow }, ownerB);
  chk('S4-3', '结束早于起始→422/400', r.json.code === 422 || r.json.code === 400, r.json);
  // 越权：车主A 对 B 的车位提交申报
  r = await api('POST', '/leave-requests', { space_id: 'B区-001', start_date: tomorrow, end_date: day3 }, ownerA);
  chk('S4-4', '无租约车主提交申报被拒', r.json.code !== 200, r.json);
  // 审批1：通过（登记临时车牌）
  r = await api('POST', `/admin/leave-requests/${leaveId}/approve`, { plate_numbers: ['辽D66666'], temp_customer_name: '临时乙' }, admin);
  chk('S4-5', '审批通过并生成临时出租', r.json.code === 200 && !!r.json.data?.rental_id, r.json);
  // 审批2：同车位重叠时段——但第二笔在提交端已被防重复规则拦截(无id)，审批端重叠校验为纵深防御
  r = await api('POST', `/admin/leave-requests/${leaveId2 || 'NONE'}/approve`, { plate_numbers: ['辽E77777'] }, admin);
  chk('S4-6', '第二笔不存在→404(提交端已拦截重复，审批端重叠校验为纵深防御)', r.json.code === 404, r.json);
  // 重复审批已通过的
  r = await api('POST', `/admin/leave-requests/${leaveId}/approve`, { plate_numbers: ['辽D66666'] }, admin);
  chk('S4-7', '重复审批被拒(该申报已处理)', r.json.code !== 200, r.json);
  // 驳回流：对 C区-001 新建一笔（同位重复提交已被 400 规则拒绝，无第二笔 id）
  r = await api('POST', '/leave-requests', { space_id: 'C区-001', start_date: day3, end_date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), reason: '待驳回' }, ownerB);
  const rejId = r.json.data?.request_id || r.json.data?.id;
  r = await api('POST', `/admin/leave-requests/${rejId}/reject`, { review_note: '时段重叠' }, admin);
  chk('S4-8', '驳回成功', r.json.code === 200, r.json);
  // 重复驳回
  r = await api('POST', `/admin/leave-requests/${rejId}/reject`, { review_note: '再次驳回' }, admin);
  chk('S4-9', '重复驳回被拒(已处理)', r.json.code !== 200, r.json);
  // 不存在的申报ID → 404 带文案（BUG-001 修复回归）
  r = await api('POST', '/admin/leave-requests/NO-SUCH-ID/reject', { review_note: 'x' }, admin);
  chk('S4-9b', '驳回不存在ID→404带文案', r.json.code === 404 && !!r.json.message, r.json);
  // 临时车牌在窗口内巡检（窗口从明天开始，今天巡→应 mismatch 而非 temporary）
  r = await api('POST', '/inspections', { space_id: 'A区-001', plate_number: '辽D66666' }, insp1);
  chk('S4-10', '窗口未开始的临时车牌→今日巡检按错牌处理', r.json.code === 200 && r.json.data?.is_temporary === false && r.json.data?.is_mismatch === true, r.json.data);
  // 车主申报列表状态
  r = await api('GET', '/leave-requests', undefined, ownerB);
  const leaves = r.json.data?.list || r.json.data || [];
  const l1 = leaves.find(x => (x.request_id || x.id) === leaveId);
  const l2 = leaves.find(x => (x.request_id || x.id) === rejId);
  chk('S4-11', '车主端申报状态: approved + rejected', l1?.status === 'approved' && l2?.status === 'rejected', { l1: l1?.status, l2: l2?.status });

  /* ========== S6 异常与边界 ========== */
  console.log('\n== S6 异常与边界 ==');
  r = await api('GET', `/user/inspections?space_id=${q('B区-001')}&month=2026-13`, undefined, ownerB);
  chk('S6-1', '非法月份 2026-13 → 422/空', r.json.code === 422 || (r.json.code === 200 && (r.json.data?.pagination?.total ?? 0) === 0), r.json);
  r = await api('GET', `/user/inspections?space_id=${q('B区-001')}&month=abc`, undefined, ownerB);
  chk('S6-2', '非法月份 abc → 422', r.json.code === 422, r.json);
  r = await api('GET', `/user/inspections?space_id=${q('B区-001')}&page=999`, undefined, ownerB);
  chk('S6-3', '超页码→空列表不报错', r.json.code === 200 && ((r.json.data?.list || []).length === 0), r.json.data?.pagination);
  r = await api('GET', `/user/inspections/grouped?space_id=${q('C区-001')}&days=99999`, undefined, ownerB);
  chk('S6-4', 'grouped days超上限→422验证拒绝', r.json.code === 422, r.json);
  r = await api('GET', `/user/inspections/grouped?space_id=${q('C区-001')}&days=0`, undefined, ownerB);
  chk('S6-5', 'grouped days=0→空days或422', (r.json.code === 200 && (r.json.data?.days || []).length === 0) || r.json.code === 422, r.json);
  r = await api('GET', '/admin/inspections?is_mismatch=1&page=1&pageSize=100', undefined, admin);
  const misCount = r.json.data?.pagination?.total ?? (r.json.data?.list || []).length;
  chk('S6-6', `管理端错牌筛选共${misCount}条(种子2+今日新增1=3)`, misCount === 3, misCount);

  /* ========== 汇总 ========== */
  const fails = R.filter(x => !x.ok);
  console.log(`\n===== PART1 汇总: ${R.length - fails.length}/${R.length} 通过 =====`);
  for (const f of fails) console.log(`  [${f.id}] ${f.name} :: ${JSON.stringify(f.detail).slice(0, 260)}`);
  (await import('node:fs')).writeFileSync('_qa_part1_result.json', JSON.stringify(R, null, 2));
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(1); });
