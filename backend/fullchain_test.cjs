/**
 * 鍏ㄩ摼璺笟鍔℃祦 + 瀹夊叏 + 鍘嬪姏娴嬭瘯鑴氭湰锛圕ommonJS锛? * 杩愯: node backend/fullchain_test.cjs   锛堥渶鍏堝惎鍔? php artisan serve --env=testing --port=8099锛? */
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
  console.log('========== 涓€銆佸叏閾捐矾涓氬姟娴佹祴璇?==========');

  // ---- 1. 绠＄悊鍛樼櫥褰?----
  let r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'TestAdmin#2026' } });
  ok('绠＄悊鍛樼櫥褰?, r.status === 200 && !!r.json?.data?.token, `status=${r.status}`);
  const adminToken = r.json?.data?.token;
  const admin = (t) => ({ token: adminToken, ...t });

  // ---- 2. 鍖哄煙涓庤溅浣嶏紙鍖哄煙鍒涘缓浼氳嚜鍔ㄧ敓鎴?{code}-001 绀轰緥杞︿綅锛?---
  r = await req('POST', '/admin/areas', admin({ body: { code: 'A', name: 'A鍖? } }));
  ok('鍒涘缓鍖哄煙A(鑷姩鐢熸垚A-001)', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,120)}`);
  r = await req('POST', '/admin/areas', admin({ body: { code: 'B', name: 'B鍖? } }));
  ok('鍒涘缓鍖哄煙B(鑷姩鐢熸垚B-001)', r.status === 200, `status=${r.status}`);
  r = await req('POST', '/admin/areas', admin({ body: { code: 'A', name: 'A鍖洪噸澶? } }));
  ok('閲嶅鍒涘缓鍖哄煙琚嫆缁?, r.status === 400, `status=${r.status}`);

  for (const sid of ['A-101', 'A-102', 'B-101']) {
    r = await req('POST', '/admin/spaces', admin({ body: { space_id: sid, area: 'A鍖? } }));
    ok(`鍒涘缓杞︿綅 ${sid}`, r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);
  }

  // ---- 3. 鍒涘缓瀹㈡埛锛堣繑鍥為殢鏈哄瘑鐮侊級----
  r = await req('POST', '/admin/customers', admin({ body: { customer_id: 'C-TEST-002', name: '杞︿富鐢?, phone: '13900139002' } }));
  const custPassword = r.json?.data?.default_password;
  ok('鍒涘缓瀹㈡埛(鎿嶄綔鏃ュ織淇鍚庝笉鍐?00)', r.status === 200 && !!custPassword, `status=${r.status} ${JSON.stringify(r.json).slice(0,150)}`);

  // ---- 4. 鍒涘缓绉熻祦 ----
  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '杞︿富鐢?, phone: '13900139002',
    plate_numbers: ['杈紸12345'],
    space_ids: ['A-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
  }}));
  ok('鍒涘缓绉熻祦', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,200)}`);
  ok('绉熻祦澶╂暟涓庡悎鍚屼竴鑷?鏃爋ff-by-one,搴斾负121)', r.json?.data?.total_days === 121, `total_days=${r.json?.data?.total_days}`);
  const leaseId = r.json?.data?.lease_id;

  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '杞︿富涔?, phone: '13900139003',
    plate_numbers: ['杈紸99999'], space_ids: ['A-101'],
    lease_start_date: '2026-10-01', lease_end_date: '2026-11-01',
  }}));
  ok('閲嶅绉熻祦鍚屼竴杞︿綅琚嫆缁?, r.status === 400, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);

  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '杞︿富涓?, phone: '13900139004',
    plate_numbers: ['杈紸77777'], space_ids: ['A-102', 'B-101'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-10-31',
  }}));
  ok('澶氳溅浣嶇璧佸垱寤?, r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,150)}`);

  // ---- 5. 杞︿富鐧诲綍 ----
  r = await req('POST', '/auth/customer/login', { body: { phone: '13900139002', password: custPassword } });
  ok('杞︿富鐧诲綍(闅忔満鍒濆瀵嗙爜)', r.status === 200 && !!r.json?.data?.token, `status=${r.status} ${JSON.stringify(r.json).slice(0,120)}`);
  const custToken = r.json?.data?.token;

  // ---- 6. 杞︿富鏌ョ湅绉熻祦 ----
  r = await req('GET', '/leases/my', { token: custToken });
  ok('杞︿富鏌ョ湅鎴戠殑绉熻祦', r.status === 200 && listOf(r.json).length >= 1, `status=${r.status} count=${listOf(r.json).length}`);
  r = await req('GET', '/leases/statistics', { token: custToken });
  ok('杞︿富绉熻祦缁熻(璺敱涓嶅啀琚珄id}鍚炴帀)', r.status === 200 && r.json?.data?.total >= 1, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);
  r = await req('GET', `/leases/${leaseId}`, { token: custToken });
  ok('杞︿富鏌ョ湅绉熻祦璇︽儏(鎵€鏈夋潈鏍￠獙閫氳繃)', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);
  const detail = r.json?.data || {};
  ok('绉熻祦璇︽儏瀛楁瀹屾暣(end_date/remaining_days)', !!detail.end_date && detail.remaining_days !== undefined, `end=${detail.end_date}`);

  // ---- 7. 宸℃鍛樼櫥褰曚笌鏉冮檺 ----
  r = await req('POST', '/auth/inspector/login', { body: { phone: '13800138001', password: 'TestInsp#2026' } });
  ok('宸℃鍛樼櫥褰?, r.status === 200 && !!r.json?.data?.token, `status=${r.status}`);
  const inspToken = r.json?.data?.token;

  r = await req('GET', '/areas', { token: inspToken });
  ok('宸℃鍛樿幏鍙栧尯鍩熷垪琛?, r.status === 200, `status=${r.status}`);
  r = await req('GET', '/areas/' + encodeURIComponent('A鍖?) + '/spaces', { token: inspToken });
  ok('宸℃鍛樿幏鍙栨巿鏉冨尯鍩熻溅浣?, r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,100)}`);

  // ---- 8. 宸℃鏍稿績娴佺▼锛堥敊閰嶅垽瀹氾級----
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '杈紸路12345' } });
  ok('宸℃-姝ｅ父鍋滆溅(甯β峰垎闅旇溅鐗?', r.status === 200 && r.json?.data?.is_mismatch === false, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '杈紸54321' } });
  ok('宸℃-闄岀敓杞︾墝鍒ら敊閰?, r.status === 200 && r.json?.data?.is_mismatch === true, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-102', plate_number: '杈紸77777' } });
  ok('宸℃-澶氳溅浣嶇璧?space_ids)鍖归厤', r.status === 200 && r.json?.data?.is_mismatch === false, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-001', plate_number: '杈紸12345' } });
  ok('宸℃-鏈璧佽溅浣嶅仠杞﹀垽閿欓厤', r.status === 200 && r.json?.data?.is_mismatch === true, `status=${r.status} is_mismatch=${r.json?.data?.is_mismatch}`);

  r = await req('GET', '/inspections', { token: inspToken });
  ok('宸℃璁板綍鍒楄〃', r.status === 200 && listOf(r.json).length >= 4, `status=${r.status} count=${listOf(r.json).length}`);
  r = await req('GET', '/inspections/statistics', { token: inspToken });
  ok('宸℃缁熻', r.status === 200 && (r.json?.data?.total ?? 0) >= 4, `status=${r.status} ${JSON.stringify(r.json?.data).slice(0,100)}`);

  // ---- 9. 鐓х墖涓婁紶 ----
  const pngBuf = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const upload = async (name, buf, type = 'image/png') => {
    const fd = new FormData();
    fd.append('photo', new Blob([buf], { type }), name);
    return fetch(BASE + '/inspections/upload-photo', { method: 'POST', headers: { Authorization: `Bearer ${inspToken}` }, body: fd, redirect: 'manual' })
      .then(async res => ({ status: res.status, json: await res.json().catch(() => null) }));
  };
  r = await upload('test.png', pngBuf);
  ok('宸℃鐓х墖涓婁紶', r.status === 200 && !!r.json?.data?.url, `status=${r.status}`);
  const photoUrl = r.json?.data?.url || '';

  r = await upload('shell.php', pngBuf);
  ok('涓婁紶.php鏂囦欢琚嫆缁?鍗充娇鍐呭鏄疨NG)', r.status === 422, `status=${r.status}`);
  r = await upload('shell.php', Buffer.from('<?php evil();'), 'image/png');
  ok('涓婁紶PHP鍐呭琚嫆缁?, r.status === 422, `status=${r.status}`);

  const fname = photoUrl.split('/').pop();
  r = await req('GET', `/inspections/photos/${fname}`);
  ok('鍥剧墖浠ｇ悊鍙闂凡涓婁紶鍥剧墖', r.status === 200, `status=${r.status}`);
  r = await req('GET', `/inspections/photos/..%2F..%2F.env`);
  ok('鍥剧墖浠ｇ悊璺緞绌胯秺琚嫤鎴?, r.status === 403 || r.status === 404, `status=${r.status}`);

  // ---- 10. 寮傚父涓婃姤闂幆 ----
  r = await req('POST', '/reports', { token: inspToken, body: { space_id: 'A-101', type: 'occupied', description: '鍙戠幇杞﹁締琚崰鐢?, photos: [photoUrl] } });
  ok('寮傚父涓婃姤鍒涘缓(甯︾収鐗嘦RL)', r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,150)}`);
  const reportId = r.json?.data?.id || r.json?.data?.report_id;

  r = await req('GET', '/reports', { token: inspToken });
  ok('宸℃鍛樹笂鎶ュ垪琛?涓嶅啀鎭掍负绌?', r.status === 200 && listOf(r.json).length >= 1, `status=${r.status} count=${listOf(r.json).length}`);

  r = await req('PUT', `/admin/reports/${reportId}/handle`, admin({ body: { status: 'resolved', handle_note: '宸茶仈绯昏溅涓绘尓杞? } }));
  ok('绠＄悊鍛樺鐞嗕笂鎶?, r.status === 200, `status=${r.status} ${JSON.stringify(r.json).slice(0,120)}`);
  r = await req('GET', `/admin/reports/${reportId}`, admin({}));
  ok('澶勭悊澶囨敞宸茶惤搴?handle_note)', r.json?.data?.handle_note === '宸茶仈绯昏溅涓绘尓杞? && r.json?.data?.status === 'resolved', `handle_note=${r.json?.data?.handle_note}`);

  // ---- 11. 绠＄悊鍛樻暟鎹潰 ----
  r = await req('GET', '/admin/inspections', admin({}));
  ok('绠＄悊鍛樺贰妫€鍒楄〃', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/admin/statistics/dashboard', admin({}));
  ok('绠＄悊鍛樹华琛ㄧ洏', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/admin/operation-logs', admin({}));
  ok('鎿嶄綔鏃ュ織鍙煡璇?, r.status === 200 && listOf(r.json).length >= 1, `status=${r.status} count=${listOf(r.json).length}`);
  r = await req('GET', '/admin/inspections/export', admin({}));
  ok('宸℃璁板綍瀵煎嚭(鏃犵瓫閫夊弬鏁颁笉鍐?00)', r.status === 200, `status=${r.status}`);

  // ---- 12. 瀹氭椂浠诲姟 ----
  const artisan = (cmd) => {
    try { return execSync(`php artisan ${cmd} --env=testing`, { cwd: '/absolute/path/to/PARK/backend', encoding: 'utf8' }); }
    catch (e) { return 'ERR: ' + (e.stdout || e.message); }
  };
  let out = artisan('leases:update-expired --dry-run');
  ok('杩囨湡绉熺害浠诲姟鍙墽琛?, !out.startsWith('ERR:'), out.split('\n')[0]);
  out = artisan('reminders:send-expiry --days=30');
  ok('鍒版湡鎻愰啋浠诲姟鍙墽琛?, !out.startsWith('ERR:'), out.split('\n')[0]);
  out = artisan('leases:update-remaining-days');
  ok('鍓╀綑澶╂暟浠诲姟鍙墽琛?, !out.startsWith('ERR:'), out.split('\n')[0]);

  console.log('\n========== 浜屻€佸畨鍏ㄦ祴璇?==========');

  r = await req('GET', '/admin/areas');
  ok('S1 鏈櫥褰曡闂鐞嗘帴鍙ｈ鎷?401 JSON)', r.status === 401 && !!r.json, `status=${r.status}`);

  r = await req('GET', '/admin/areas', { token: inspToken });
  ok('S2 宸℃鍛樿闂鐞嗘帴鍙ｈ鎷?, r.status === 401 || r.status === 403, `status=${r.status}`);
  r = await req('GET', '/admin/customers', { token: custToken });
  ok('S2b 杞︿富璁块棶绠＄悊鎺ュ彛琚嫆', r.status === 401 || r.status === 403, `status=${r.status}`);

  r = await req('GET', `/leases/${leaseId}`);
  ok('S3a 鏈櫥褰曡闂粬浜虹璧佽鎷?, r.status === 401, `status=${r.status}`);
  r = await req('POST', '/auth/customer/login', { body: { phone: '13900139001', password: 'test123456' } });
  const custBToken = r.json?.data?.token;
  r = await req('GET', `/leases/${leaseId}`, { token: custBToken });
  ok('S3b 杞︿富B璁块棶杞︿富A绉熻祦琚嫆(IDOR)', r.status === 403 || r.status === 404, `status=${r.status} ${JSON.stringify(r.json).slice(0,80)}`);

  // 鏍￠獙閿欒鐜板湪搴斾负 422 JSON锛團orceJsonResponse 涓棿浠讹紝鏈甫 Accept 澶翠篃涓€鏍凤級
  r = await req('POST', '/admin/spaces', admin({ body: { area: 'A鍖? } }));
  ok('S3c 缂哄弬鏁拌繑鍥?22 JSON(涓嶅啀302閲嶅畾鍚?', r.status === 422 && !!r.json, `status=${r.status}`);

  let throttleHit = false;
  for (let i = 0; i < 6; i++) {
    r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'wrong-' + i } });
    if (r.status === 429) { throttleHit = true; break; }
  }
  ok('S4 鐧诲綍鐖嗙牬瑙﹀彂闄愭祦(鈮?娆?', throttleHit, '6娆″唴鏈Е鍙?29');
  await sleep(61000);
  r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'TestAdmin#2026' } });
  ok('S4b 闄愭祦绐楀彛杩囧悗鍙甯哥櫥褰?, r.status === 200, `status=${r.status}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: "A-101' OR 1=1--", plate_number: "杈紸'; DROP TABLE inspections;--" } });
  ok('S5 SQL娉ㄥ叆瀛楃涓茶鏍￠獙/鏃犲鍖?, [200, 404, 422].includes(r.status), `status=${r.status}`);
  r = await req('GET', '/admin/customers?search=%27%20OR%201%3D1--', admin({}));
  ok('S5b 鎼滅储鍙傛暟娉ㄥ叆鏃犲', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/inspections', { token: inspToken });
  ok('S5c inspections琛ㄦ湭琚敞鍏ョ牬鍧?, r.status === 200, `status=${r.status}`);

  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '杈紸12345', photo_url: 'javascript:alert(1)' } });
  ok('S7 photo_url鍚玧avascript鍗忚', [200, 422].includes(r.status), `status=${r.status}`);

  console.log('\n========== 涓夈€佸帇鍔涙祴璇?==========');

  const conc = async (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i).catch(e => ({ status: 0, err: e.message }))));

  let t0 = Date.now();
  let results = await conc(20, () => req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-101', plate_number: '杈紸12345' } }));
  const p1Time = Date.now() - t0;
  const okCount = results.filter(x => x.status === 200).length;
  ok(`P1 骞跺彂20鍒涘缓宸℃: ${okCount}/20 鎴愬姛, 鑰楁椂 ${p1Time}ms`, okCount >= 18, `鎴愬姛=${okCount}`);

  results = await conc(5, () => req('POST', '/admin/leases', admin({ body: {
    customer_name: '绔炴€佹祴璇?, phone: '13900139100',
    plate_numbers: ['杈紹88888'], space_ids: ['B-001'],
    lease_start_date: '2027-01-01', lease_end_date: '2027-02-01',
  }})));
  // B-001 涓虹┖闂茶溅浣?鈫?骞跺彂鎶㈢蹇呴』鎭板ソ 1 涓垚鍔熴€佸叾浣欒鎷掞紙楠岃瘉鍘熷瓙閿侀槻绔炴€侊級
  const successCount = results.filter(x => x.status === 200).length;
  const rejectCount = results.filter(x => x.status === 400 || x.status === 409).length;
  ok(`P2 骞跺彂5鎶㈢鍚屼竴绌洪棽杞︿綅: 鎭板ソ1鎴愬姛4鎷掔粷(鏃犵珵鎬佺┛閫?`, successCount === 1 && rejectCount === 4,
    `鎴愬姛=${successCount} 鎷掔粷=${rejectCount} 鐘舵€佺爜=${JSON.stringify(results.map(x => x.status))}`);

  // 閲婃斁鎵嬫満鍙峰崰鐢紝閬垮厤閲嶅
  await req('DELETE', '/admin/customers/C-TEST-RACE', admin({})).catch(()=>{});

  t0 = Date.now();
  for (let i = 0; i < 100; i++) {
    await req('POST', '/inspections', { token: inspToken, body: { space_id: i % 2 ? 'A-101' : 'A-102', plate_number: i % 3 ? '杈紸12345' : '杈紸54321' } });
  }
  const insertTime = Date.now() - t0;
  t0 = Date.now();
  r = await req('GET', '/admin/inspections?pageSize=50', admin({}));
  const listTime = Date.now() - t0;
  ok(`P3 鎵归噺100鎻掑叆 ${insertTime}ms, 鍒楄〃鏌ヨ ${listTime}ms`, listTime < 2000, `list=${listTime}ms`);
  r = await req('GET', '/admin/statistics/dashboard', admin({}));
  // 楂橀璇锋眰鍙兘瑙﹀彂 100/鍒嗛挓 API 闄愭祦锛?29 鏈韩鏄鏈熻涓猴級
  ok('P3b 浠〃鐩樿仛鍚堟甯?鎴栬闄愭祦429)', r.status === 200 || r.status === 429, `status=${r.status}`);

  console.log('\n=========================================');
  console.log(`鎬昏: ${pass + fail} 椤? 閫氳繃 ${pass}, 澶辫触 ${fail}`);
  if (failures.length) {
    console.log('\n澶辫触椤?');
    failures.forEach(f => console.log('  - ' + f));
  }
})();
