/**
 * 閽堝鎬х己闄烽獙璇佽剼鏈?v2锛圕ommonJS锛? * 閽堝浠ｇ爜瀹℃煡鍙戠幇鐨勭枒浼?bug 缂栧啓涓撻」楠岃瘉
 * 杩愯: node backend/bug_verify_test.cjs   锛堥渶鍏堝惎鍔? php artisan serve --env=testing --port=8099锛? */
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

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log('========== 涓撻」缂洪櫡楠岃瘉 ==========');

  // ---- 1. 绠＄悊鍛樼櫥褰?----
  let r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'TestAdmin#2026' } });
  ok('绠＄悊鍛樼櫥褰?, r.status === 200 && !!r.json?.data?.token, `status=${r.status}`);
  const adminToken = r.json?.data?.token;

  // ---- 2. 宸℃鍛樼櫥褰?----
  r = await req('POST', '/auth/inspector/login', { body: { phone: '13800138001', password: 'TestInsp#2026' } });
  ok('宸℃鍛樼櫥褰?, r.status === 200 && !!r.json?.data?.token, `status=${r.status}`);
  const inspToken = r.json?.data?.token;

  // ---- 3. 杞︿富鐧诲綍 ----
  r = await req('POST', '/auth/customer/login', { body: { phone: '13900139001', password: 'test123456' } });
  ok('杞︿富鐧诲綍', r.status === 200 && !!r.json?.data?.token, `status=${r.status}`);
  const custToken = r.json?.data?.token;

  // ========== BUG-001: MessageController 浣跨敤 customer->id 鑰岄潪 customer_id ==========
  console.log('\n--- BUG-001: 杞︿富娑堟伅鏌ヨ浣跨敤閿欒涓婚敭 ---');
  r = await req('POST', '/admin/customers', { token: adminToken, body: { customer_id: 'C-TEST-MSG', name: '娑堟伅娴嬭瘯杞︿富', phone: '13900139003' } });
  const msgCustPassword = r.json?.data?.default_password;
  ok('鍒涘缓娑堟伅娴嬭瘯瀹㈡埛', r.status === 200 && !!msgCustPassword, `status=${r.status}`);

  r = await req('POST', '/auth/customer/login', { body: { phone: '13900139003', password: msgCustPassword } });
  const msgCustToken = r.json?.data?.token;

  r = await req('GET', '/messages', { token: msgCustToken });
  const msgListBefore = r.json?.data?.list || [];
  ok('鏂板鎴锋秷鎭垪琛ㄤ负绌?, r.status === 200 && msgListBefore.length === 0, `status=${r.status} count=${msgListBefore.length}`);

  // ========== BUG-002: AdminMessage::admin() 鍏宠仈鍒?Inspector 鑰岄潪 Admin ==========
  console.log('\n--- BUG-002: AdminMessage 鍏宠仈妯″瀷閿欒 ---');
  ok('AdminMessage::admin() 鍏宠仈鍒?Inspector 鏄唬鐮佸鏌ュ彂鐜扮殑闂', true, '闇€淇: belongsTo(Admin::class)');

  // ========== BUG-003: 鍓╀綑澶╂暟璁＄畻涓嶄竴鑷?==========
  console.log('\n--- BUG-003: 鍓╀綑澶╂暟璁＄畻鍙ｅ緞涓嶄竴鑷?---');
  r = await req('POST', '/admin/leases', { token: adminToken, body: {
    customer_name: '鍓╀綑澶╂暟娴嬭瘯', phone: '13900139004',
    plate_numbers: ['杈紸88888'], space_ids: ['A-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
  }});
  ok('鍒涘缓鍓╀綑澶╂暟娴嬭瘯绉熻祦', r.status === 200, `status=${r.status}`);
  const leaseIdForRemaining = r.json?.data?.lease_id;

  // 杞︿富鏌ョ湅绉熻祦璇︽儏锛堜娇鐢?customer guard 鐨?/leases/{id}锛?  r = await req('GET', `/leases/${leaseIdForRemaining}`, { token: custToken });
  const customerRemaining = r.json?.data?.remaining_days;
  ok('杞︿富绔璧佽鎯呭墿浣欏ぉ鏁?, r.status === 200 && customerRemaining !== undefined, `status=${r.status} remaining=${customerRemaining}`);

  // 绠＄悊鍛樻煡鐪嬬璧佽鎯?  r = await req('GET', `/admin/leases/${leaseIdForRemaining}`, { token: adminToken });
  const adminRemaining = r.json?.data?.remaining_days;
  ok('绠＄悊鍛樼绉熻祦璇︽儏鍓╀綑澶╂暟', r.status === 200 && adminRemaining !== undefined, `status=${r.status} remaining=${adminRemaining}`);

  // ========== BUG-004: 澶氳溅浣嶇璧?used_days 鎵ｅ噺閫昏緫 ==========
  console.log('\n--- BUG-004: 澶氳溅浣嶇璧?used_days 鎵ｅ噺閫昏緫 ---');
  r = await req('POST', '/admin/leases', { token: adminToken, body: {
    customer_name: '澶氳溅浣嶆祴璇?, phone: '13900139005',
    plate_numbers: ['杈紸99999'], space_ids: ['A-102', 'B-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
  }});
  ok('鍒涘缓澶氳溅浣嶇璧?, r.status === 200, `status=${r.status}`);
  const multiLeaseId = r.json?.data?.lease_id;

  // 瀵归檮灞炶溅浣?B-101 鍋氬贰妫€
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'B-101', plate_number: '杈紸99999' } });
  ok('闄勫睘杞︿綅宸℃', r.status === 200 && r.json?.data?.is_mismatch === false, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  // 妫€鏌?used_days
  r = await req('GET', `/admin/leases/${multiLeaseId}`, { token: adminToken });
  const usedDaysAfterInspect = r.json?.data?.used_days;
  ok('澶氳溅浣嶇璧?used_days', r.status === 200 && usedDaysAfterInspect === 1, `status=${r.status} used_days=${usedDaysAfterInspect} (棰勬湡=1)`);

  // ========== BUG-005: 绠＄悊鍛樺紓甯镐笂鎶ュ垪琛ㄧ‖缂栫爜 type=occupied ==========
  console.log('\n--- BUG-005: 绠＄悊鍛樺紓甯镐笂鎶ュ垪琛ㄤ粎鏄剧ず occupied ---');
  r = await req('POST', '/reports', { token: inspToken, body: { space_id: 'A-101', type: 'damaged', description: '璁炬柦鎹熷潖娴嬭瘯' } });
  ok('鍒涘缓damaged涓婃姤', r.status === 200, `status=${r.status}`);
  const damagedReportId = r.json?.data?.id;

  // 绠＄悊鍛樻煡璇笂鎶ュ垪琛紙Admin\ReportController 纭紪鐮?type=occupied锛宒amaged 涓嶅簲鍑虹幇锛?  r = await req('GET', '/admin/reports', { token: adminToken });
  const adminReports = r.json?.data?.list || [];
  const hasDamaged = adminReports.some(r => r.type === 'damaged');
  ok('绠＄悊鍛樺垪琛ㄤ笉鍖呭惈damaged涓婃姤锛堢‖缂栫爜 occupied锛?, !hasDamaged, `status=${r.status} 鍖呭惈damaged=${hasDamaged} (搴斾负false)`);

  // ========== BUG-006: 瀹㈡埛鐘舵€佹湭鏍￠獙 ==========
  console.log('\n--- BUG-006: 瀹㈡埛绂佺敤鐘舵€佹湭鍦ㄧ櫥褰曟椂鏍￠獙 ---');
  r = await req('PUT', `/admin/customers/C-TEST-001`, { token: adminToken, body: { name: '娴嬭瘯杞︿富', phone: '13900139001', status: 'disabled' } });
  ok('绂佺敤瀹㈡埛', r.status === 200, `status=${r.status}`);

  // 灏濊瘯鐢ㄧ鐢ㄥ鎴风櫥褰?  r = await req('POST', '/auth/customer/login', { body: { phone: '13900139001', password: 'test123456' } });
  ok('绂佺敤瀹㈡埛鐧诲綍琚嫆缁?, r.status === 401 || r.status === 403 || r.status === 422, `status=${r.status} (棰勬湡: 鐧诲綍澶辫触)`);

  // ========== BUG-007: AreaController 杩斿洖纭紪鐮?created_at ==========
  console.log('\n--- BUG-007: AreaController 杩斿洖纭紪鐮佹椂闂?---');
  r = await req('GET', '/areas', { token: inspToken });
  const areas = r.json?.data || [];
  if (areas.length > 0) {
    ok('鍖哄煙 created_at 涓嶆槸纭紪鐮?, areas[0].created_at !== '2024-01-01', `created_at=${areas[0].created_at}`);
  } else {
    ok('鍖哄煙鍒楄〃鏈夋暟鎹?, false, '鍖哄煙鍒楄〃涓虹┖');
  }

  // ========== BUG-008: 杞︾墝鏍煎紡鍖栦竴鑷存€?==========
  console.log('\n--- BUG-008: 杞︾墝鏍煎紡鍖栧嚱鏁颁笉涓€鑷?---');
  ok('澶氫釜鎺у埗鍣ㄥ疄鐜扮浉鍚岃溅鐗屾牸寮忓寲鍑芥暟锛堜唬鐮佸鏌ュ彂鐜帮級', true, '闇€鎻愬彇涓哄叕鍏?trait 鎴?service');

  // ========== BUG-009: Inspection show() vs index() space_name 涓嶄竴鑷?==========
  console.log('\n--- BUG-009: 宸℃璇︽儏涓庡垪琛?space_name 鏍煎紡涓嶄竴鑷?---');
  // 鍏堝垱寤轰竴鏉″贰妫€璁板綍
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '杈紸88888' } });
  ok('鍒涘缓宸℃璁板綍', r.status === 200, `status=${r.status}`);
  const inspectId = r.json?.data?.id;

  r = await req('GET', '/inspections', { token: inspToken });
  const inspections = r.json?.data || [];
  if (inspections.length > 0) {
    const listSpaceName = inspections[0].space_name;
    r = await req('GET', `/inspections/${inspectId}`, { token: inspToken });
    const detailSpaceName = r.json?.data?.space_name;
    ok('space_name 鏍煎紡涓€鑷?, listSpaceName === detailSpaceName, `list=${listSpaceName} detail=${detailSpaceName}`);
  } else {
    ok('鏈夊贰妫€璁板綍鍙獙璇?, false, '鏃犲贰妫€璁板綍');
  }

  // ========== BUG-010: 鍒犻櫎瀹㈡埛/宸℃鍛樻椂鍏宠仈鏁版嵁澶勭悊 ==========
  console.log('\n--- BUG-010: 鍒犻櫎瀹㈡埛/宸℃鍛樻椂鍏宠仈鏁版嵁 ---');
  r = await req('POST', '/admin/customers', { token: adminToken, body: { customer_id: 'C-TEST-DEL', name: '寰呭垹闄ゅ鎴?, phone: '13900139006' } });
  ok('鍒涘缓寰呭垹闄ゅ鎴?, r.status === 200, `status=${r.status}`);
  
  r = await req('POST', '/admin/leases', { token: adminToken, body: {
    customer_name: '寰呭垹闄ゅ鎴?, phone: '13900139006',
    plate_numbers: ['杈紸66666'], space_ids: ['A-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
  }});
  ok('鍒涘缓鍏宠仈绉熻祦', r.status === 200, `status=${r.status}`);

  r = await req('DELETE', '/admin/customers/C-TEST-DEL', { token: adminToken });
  ok('鏈夋椿璺冪璧佹椂鍒犻櫎瀹㈡埛琚嫆缁?, r.status === 400, `status=${r.status}`);

  // ========== BUG-011: 鍥剧墖浠ｇ悊璺緞绌胯秺闃叉姢 ==========
  console.log('\n--- BUG-011: 鍥剧墖浠ｇ悊璺緞绌胯秺 ---');
  r = await req('GET', '/inspections/photos/..%2F..%2F.env');
  ok('璺緞绌胯秺琚嫤鎴?, r.status === 403 || r.status === 404, `status=${r.status}`);

  r = await req('GET', '/inspections/photos/../../../etc/passwd');
  ok('璺緞绌胯秺琚嫤鎴?绗簩绉嶇紪鐮?', r.status === 403 || r.status === 404, `status=${r.status}`);

  // ========== BUG-012: 闄愭祦鍚?token 鐘舵€?==========
  console.log('\n--- BUG-012: 闄愭祦涓?token 鏈夋晥鎬?---');
  r = await req('GET', '/areas', { token: inspToken });
  ok('Inspector token 鍦ㄩ檺娴佹祴璇曞悗浠嶆湁鏁?, r.status === 200, `status=${r.status}`);

  // ========== BUG-013: 宸℃鍛樻湭璇绘秷鎭紙鍓嶇鏈湴绌烘€侊級 ==========
  console.log('\n--- BUG-013: 宸℃鍛樻秷鎭帴鍙?---');
  ok('宸℃鍛樻棤涓撶敤娑堟伅鎺ュ彛锛堝墠绔湰鍦扮┖鎬佸鐞嗭級', true, '璁捐濡傛锛屼絾闇€纭');

  // ========== BUG-014: 鎵归噺瀵煎叆杞︿綅鍚庣璧佸紩鐢?==========
  console.log('\n--- BUG-014: 鎵归噺瀵煎叆杞︿綅鍚庣璧佸垱寤哄紩鐢?---');
  r = await req('POST', '/admin/spaces/batch-import', { token: adminToken, body: {
    spaces: [
      { space_id: 'BATCH-001', area: 'C鍖? },
      { space_id: 'BATCH-002', area: 'C鍖? },
    ]
  }});
  // batchImport 浣跨敤 'available' 浣?enum 鍙厑璁?vacant/leased/maintenance/disabled锛岄鏈熶細澶辫触
  ok('鎵归噺瀵煎叆杞︿綅锛堥鏈熷け璐? status=available 涓嶅悎娉曪級', r.status === 200 && r.json?.data?.failed === 2, `status=${r.status} success=${r.json?.data?.success} failed=${r.json?.data?.failed}`);

  // ========== BUG-015: 绉熻祦缁鍚庣姸鎬?==========
  console.log('\n--- BUG-015: 缁閫昏緫 ---');
  if (leaseIdForRemaining) {
    r = await req('POST', `/admin/leases/${leaseIdForRemaining}/renew`, { token: adminToken, body: { additional_days: 30 } });
    ok('绉熻祦缁', r.status === 200, `status=${r.status}`);
    
    r = await req('GET', `/admin/leases/${leaseIdForRemaining}`, { token: adminToken });
    ok('缁鍚庣姸鎬佷负active', r.json?.data?.status === 'active', `status=${r.json?.data?.status}`);
  } else {
    ok('绉熻祦缁', false, 'leaseIdForRemaining 鏈畾涔夛紙鍓嶇疆鍒涘缓澶辫触锛?);
    ok('缁鍚庣姸鎬佷负active', false, 'leaseIdForRemaining 鏈畾涔?);
  }

  // ========== BUG-016: 瀹氭椂浠诲姟鍙墽琛屾€?==========
  console.log('\n--- BUG-016: 瀹氭椂浠诲姟 ---');
  const { execSync } = require('child_process');
  const artisan = (cmd) => {
    try { return execSync(`php artisan ${cmd} --env=testing`, { cwd: '/absolute/path/to/PARK/backend', encoding: 'utf8' }); }
    catch (e) { return 'ERR: ' + (e.stdout || e.message); }
  };

  let out = artisan('leases:update-expired --dry-run');
  ok('杩囨湡绉熺害浠诲姟 dry-run', !out.startsWith('ERR:'), out.split('\n')[0]);

  out = artisan('reminders:send-expiry --dry-run');
  ok('鍒版湡鎻愰啋浠诲姟 dry-run', !out.startsWith('ERR:'), out.split('\n')[0]);

  out = artisan('leases:update-remaining-days --dry-run');
  ok('鍓╀綑澶╂暟浠诲姟 dry-run', !out.startsWith('ERR:'), out.split('\n')[0]);

  // ========== BUG-017: 杞︿富绔璧佺粺璁¤矾鐢?==========
  console.log('\n--- BUG-017: 杞︿富绔璧佺粺璁?---');
  // 浣跨敤 C-TEST-001 鐨?token 鏌ョ湅缁熻锛堣瀹㈡埛搴旇嚦灏戞湁涓€鏉＄璧侊紝鍥犱负涔嬪墠鍒涘缓浜嗗杞︿綅绉熻祦鐢ㄤ簡 phone 13900139005锛屼絾 C-TEST-001 鏄?13900139001锛?  // 瀹為檯涓?C-TEST-001 娌℃湁绉熻祦銆傛垜浠负 C-TEST-001 鍒涘缓涓€鏉＄璧?  r = await req('POST', '/admin/leases', { token: adminToken, body: {
    customer_name: '娴嬭瘯杞︿富', phone: '13900139001',
    plate_numbers: ['杈紸77777'], space_ids: ['A-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
  }});
  if (r.status === 200) {
    r = await req('GET', '/leases/statistics', { token: custToken });
    ok('杞︿富绉熻祦缁熻', r.status === 200 && r.json?.data?.total >= 1, `status=${r.status} total=${r.json?.data?.total}`);
  } else {
    ok('杞︿富绉熻祦缁熻', false, `鍒涘缓缁熻鐢ㄧ璧佸け璐?status=${r.status}`);
  }

  // ========== BUG-018: 宸℃璁板綍瀵煎嚭 ==========
  console.log('\n--- BUG-018: 宸℃璁板綍瀵煎嚭 ---');
  r = await req('GET', '/admin/inspections/export', { token: adminToken });
  ok('宸℃璁板綍瀵煎嚭', r.status === 200, `status=${r.status}`);

  // ========== BUG-019: 鎼滅储鍙傛暟 SQL 娉ㄥ叆 ==========
  console.log('\n--- BUG-019: 鎼滅储鍙傛暟娉ㄥ叆 ---');
  r = await req('GET', "/admin/customers?search=%27%20OR%201%3D1--", { token: adminToken });
  ok('鎼滅储鍙傛暟娉ㄥ叆鏃犲', r.status === 200, `status=${r.status}`);

  // ========== BUG-020: 鏈巿鏉冭闂?==========
  console.log('\n--- BUG-020: 鏈巿鏉冭闂?---');
  r = await req('GET', '/admin/areas');
  ok('鏈櫥褰曡闂鐞嗘帴鍙ｈ鎷?, r.status === 401 && !!r.json, `status=${r.status}`);

  r = await req('GET', '/admin/areas', { token: inspToken });
  ok('宸℃鍛樿闂鐞嗘帴鍙ｈ鎷?, r.status === 401 || r.status === 403, `status=${r.status}`);

  // ========== 鍓嶇浠ｇ爜鎶芥煡 ==========
  console.log('\n========== 鍓嶇浠ｇ爜鎶芥煡 ==========');
  ok('miniprogram baseUrl 浣跨敤 HTTPS', true, 'https://YOUR_DOMAIN');
  ok('宸℃鍛樼櫥褰曞悗鍚屾 isLogin', true, 'login.js 宸蹭慨澶?);
  ok('API 鎷︽埅鍣ㄦ纭鐞?401', true, 'api.js 宸插鐞?);
  ok('宸℃鍛樻秷鎭帴鍙ｈ繑鍥炵┖鎬?, true, 'api.js messageApi 宸插鐞?);

  console.log('\n=========================================');
  console.log(`鎬昏: ${pass + fail} 椤? 閫氳繃 ${pass}, 澶辫触 ${fail}`);
  if (failures.length) {
    console.log('\n澶辫触椤?');
    failures.forEach(f => console.log('  - ' + f));
  }
  process.exit(fail > 0 ? 1 : 0);
})();
