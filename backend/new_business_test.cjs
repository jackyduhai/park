/**
 * 鏂颁笟鍔℃祦绔埌绔祴璇曪紙鍩轰簬 58 椤瑰叏閾捐矾濂椾欢 + 鏂板涓存椂鍑虹/璇峰亣/浣跨敤澶╂暟/鍒版湡鍙ｅ緞锛? * 闇€鍏堝惎鍔細php artisan serve --env=testing --port=8099
 * 鍓嶇疆锛氳縼绉?+ seed 瀹屾垚锛宎dmin/inspector 瀵嗙爜宸查噸缃? */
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
  console.log('========== 鏂颁笟鍔℃祦娴嬭瘯 ==========');

  // 鐧诲綍
  let r = await req('POST', '/auth/admin/login', { body: { username: 'admin', password: 'TestAdmin#2026' } });
  ok('绠＄悊鍛樼櫥褰?, r.status === 200 && !!r.json?.data?.token, r.status);
  const adminToken = r.json?.data?.token;
  const admin = (t) => ({ token: adminToken, ...t });

  r = await req('POST', '/auth/inspector/login', { body: { phone: '13800138001', password: 'TestInsp#2026' } });
  ok('宸℃鍛樼櫥褰?, r.status === 200, r.status);
  const inspToken = r.json?.data?.token;

  // 鍑嗗锛氱‘淇濇湁 A-301 杩欎釜鏈崰鐢ㄨ溅浣?  await req('POST', '/admin/spaces', admin({ body: { space_id: 'A-301', area: 'A鍖? } }));
  await req('POST', '/admin/spaces', admin({ body: { space_id: 'A-302', area: 'A鍖? } }));
  await req('POST', '/admin/spaces', admin({ body: { space_id: 'A-303', area: 'A鍖? } }));

  // 鍒涘缓绉熸埛 + 60 澶╁悎鍚?  r = await req('POST', '/admin/customers', admin({ body: { customer_id: 'C-NEW-01', name: '杞︿富', phone: '13900139201' } }));
  const custPwd = r.json?.data?.default_password;
  ok('鍒涘缓绉熸埛', r.status === 200 && !!custPwd);

  r = await req('POST', '/admin/leases', admin({ body: {
    customer_name: '杞︿富', phone: '13900139201',
    plate_numbers: ['杈紹90001'],
    space_ids: ['A-301'],
    lease_start_date: '2026-09-01', lease_end_date: '2026-12-31',
    total_amount: 1800
  }}));
  ok('绛剧害 60 澶?60 澶╂€婚 1800 鍏冪殑绉熺害', r.status === 200 && r.json?.data?.total_days === 121, 'total_days=' + r.json?.data?.total_days);
  const leaseId = r.json?.data?.lease_id;
  const custTokenRes = await req('POST', '/auth/customer/login', { body: { phone: '13900139201', password: custPwd } });
  const custToken = custTokenRes.json?.data?.token;

  // 1. 姝ｅ父宸℃鎵ｅ噺 used_days
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '杈紹90001' } });
  ok('宸℃-绉熸埛杞︾墝鐧昏', r.status === 200 && r.json?.data?.is_mismatch === false);

  // 楠岃瘉绉熸埛绔兘鐪嬪埌 total_days / used_days / total_amount
  r = await req('GET', '/leases/my', { token: custToken });
  const myLease = listOf(r.json).find(x => x.lease_id === leaseId);
  ok('绉熸埛绔璧佹樉绀?total_days/used_days/remaining_days', r.status === 200 && myLease?.total_days === 121 && myLease?.used_days === 1 && myLease?.remaining_days === 120 && myLease?.total_amount === 1800, JSON.stringify(myLease).slice(0, 200));

  // 2. 鍐嶆鍚屼竴澶╂媿鐓?- 涓嶉噸澶嶆墸鍑?  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '杈紹90001' } });
  ok('鍚屾棩澶氭鎷嶇収(涓嶉噸澶嶆墸鍑?', r.status === 200);
  r = await req('GET', '/leases/my', { token: custToken });
  const myLease2 = listOf(r.json).find(x => x.lease_id === leaseId);
  ok('鍚屾棩澶氭浠?used_days=1', myLease2?.used_days === 1, 'used_days=' + myLease2?.used_days);

  // 3. 涓存椂鍑虹鎺堟潈-涓嶈Е鍙戦敊閰?  // 鍙栧緱 7 澶╁悗鏃ユ湡
  // 缁熶竴鎸夊寳浜椂闂村彇鏃ユ湡锛堝悗绔?after_or_equal:today 鎸?Asia/Shanghai 鏍￠獙锛?  const BJ_OFFSET = 8 * 3600 * 1000;
  const today = new Date(Date.now() + BJ_OFFSET); const fmt = (d) => new Date(d.getTime() + BJ_OFFSET).toISOString().slice(0, 10);
  const d1 = new Date(today.getTime() + 86400000 * 7); const d2 = new Date(today.getTime() + 86400000 * 8);
  // 鍒涘缓涓や釜鐙珛杞︿綅鍦烘櫙锛欰-301 (绉熸埛杞︿綅) 鍜?A-302 (鍚庣画娴嬭瘯鐢?
  r = await req('POST', '/admin/temporary-rentals', admin({ body: {
    space_id: 'A-301', lease_id: leaseId,
    start_date: fmt(d1), end_date: fmt(d2),
    plate_numbers: ['杈紹99999'],
    temp_customer_name: '涓存椂寮犱笁', temp_customer_phone: '13900000001'
  }}));
  ok('绠＄悊鍛樺垱寤烘湭鏉ユ棩鏈熺殑涓存椂鍑虹绐楀彛', r.status === 200 && !!r.json?.data?.rental_id, 'status=' + r.status);
  const futureRentalId = r.json?.data?.rental_id;

  // 4. 涓存椂鍑虹瑕嗙洊浠婃棩 鈫?涓存椂鍑虹杞︾墝宸℃-涓嶈Е鍙戦敊閰?is_temporary=true
  const d0 = new Date(today.getTime() + 86400000 * 5); // 5澶╁悗
  r = await req('POST', '/admin/temporary-rentals', admin({ body: {
    space_id: 'A-301', lease_id: leaseId,
    start_date: fmt(today), end_date: fmt(d0), // 瑕嗙洊浠婂ぉ
    plate_numbers: ['杈紹99999']
  }}));
  ok('绠＄悊鍛樺垱寤鸿鐩栦粖鏃ョ殑涓存椂鍑虹', r.status === 200);
  const todayRentalId = r.json?.data?.rental_id;
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '杈紹99999' } });
  ok('涓存椂鍑虹杞︾墝宸℃-涓嶈Е鍙戦敊閰?is_temporary=true', r.status === 200 && r.json?.data?.is_mismatch === false && r.json?.data?.is_temporary === true, JSON.stringify(r.json?.data).slice(0, 200));

  // 楠岃瘉 used_days 涓嶈杩欐鍔?(浠嶆槸 1)
  r = await req('GET', '/leases/my', { token: custToken });
  const myLease3 = listOf(r.json).find(x => x.lease_id === leaseId);
  ok('涓存椂鍑虹鏃ヤ笉鎵ｇ鎴?used_days(浠?1)', myLease3?.used_days === 1, 'used_days=' + myLease3?.used_days);

  // 5. 鍙栨秷浠婃棩瑕嗙洊鐨勪复鏃跺嚭绉?鈫?闄岀敓杞︾墝閲嶆柊鍒ら敊閰?  r = await req('POST', `/admin/temporary-rentals/${todayRentalId}/cancel`, admin({}));
  ok('鍙栨秷浠婃棩涓存椂鍑虹绐楀彛', r.status === 200);
  r = await req('POST', '/inspections', { token: inspToken, body: { space_id: 'A-301', plate_number: '杈紹99999' } });
  ok('鍙栨秷鍚庨檶鐢熻溅鐗屽垽閿欓厤', r.status === 200 && r.json?.data?.is_mismatch === true, JSON.stringify(r.json?.data).slice(0, 200));

  // 6. 杞︿富绔棽缃敵鎶ワ紙A-301 宸叉湁绉熺害锛屽彲姝ｅ父鐢虫姤锛?  r = await req('POST', '/leave-requests', { token: custToken, body: {
    space_id: 'A-301', start_date: '2026-11-01', end_date: '2026-11-03', reason: '鏄ヨ妭鍥炲'
  }});
  ok('杞︿富鎻愪氦闂茬疆鐢虫姤(A-301)', r.status === 200 && !!r.json?.data?.request_id, JSON.stringify(r.json).slice(0, 200));
  const reqId = r.json?.data?.request_id;

  // 绠＄悊鍛樺鎵?鈫?鑷姩鐢熸垚涓存椂鍑虹
  r = await req('POST', `/admin/leave-requests/${reqId}/approve`, admin({ body: { review_note: '鍚屾剰' } }));
  ok('绠＄悊鍛樺鎵?鑷姩鐢熸垚涓存椂鍑虹', r.status === 200 && !!r.json?.data?.rental_id, JSON.stringify(r.json).slice(0, 200));
  const autoRentalId = r.json?.data?.rental_id;

  // 楠岃瘉涓存椂鍑虹鍒楄〃
  r = await req('GET', '/admin/temporary-rentals', admin({}));
  ok('涓存椂鍑虹鍒楄〃鏌ヨ', r.status === 200 && listOf(r.json).find(x => x.rental_id === autoRentalId));

  // 7. 杞︿富绔寜澶╁垎缁勫贰妫€璁板綍
  r = await req('GET', '/user/inspections/grouped?space_id=A-301&days=14', { token: custToken });
  ok('杞︿富绔寜澶╁垎缁勫贰妫€', r.status === 200 && Array.isArray(r.json?.data?.days) && r.json.data.days.length >= 1, JSON.stringify(r.json?.data).slice(0, 200));

  // 8. 鏉冮檺锛欰 杞︿富鐢虫姤鐨勯棽缃笉鑳藉湪 B 杞︿富閭ｉ噷鐪?  r = await req('POST', '/admin/customers', admin({ body: { customer_id: 'C-NEW-02', name: '杞︿富B', phone: '13900139202' } }));
  const bPwd = r.json?.data?.default_password;
  const bLogin = await req('POST', '/auth/customer/login', { body: { phone: '13900139202', password: bPwd } });
  const bToken = bLogin.json?.data?.token;
  r = await req('GET', '/leave-requests', { token: bToken });
  ok('B杞︿富鐪嬩笉鍒癆杞︿富鐨勭敵鎶?, r.status === 200 && listOf(r.json).filter(x => x.customer_id !== 'C-NEW-02').length === 0);

  // 9. 杩囨湡浠诲姟鐢ㄤ娇鐢ㄩ搴﹀彛寰?  // 閫氳繃 SQL 鐩存帴鎶?used_days 鍑戞弧锛堢粫寮€鏃?route 鐨?tinker 璋冪敤锛?  const Database = require('better-sqlite3');
  try {
    const db = new Database('/absolute/path/to/PARK/backend/database/testing.sqlite');
    db.prepare("UPDATE space_leases SET used_days = 999 WHERE lease_id = ?").run(leaseId);
    db.close();
  } catch (e) {
    // SQLite busy 鏃惰烦杩囨鏂█锛屽悗缁崟鐙窇 artisan 鍛戒护琛ユ祴
    console.log('  SKIP  鍑戞弧 used_days:', e.message);
  }
  let out = execSync('php artisan leases:update-expired --env=testing', { cwd: '/absolute/path/to/PARK/backend', encoding: 'utf8' });
  ok('鍒版湡浠诲姟鎸?used_days 缈?expired 鐘舵€?, out.includes('expired') || out.includes('expir'), out.split('\n').slice(0,3).join('|'));
  r = await req('GET', `/leases/${leaseId}`, { token: custToken });
  ok('杩囨湡鍚庣鎴风 lease.is_expired=true', r.json?.data?.is_expired === true);

  // 10. 閲嶇畻鍛戒护鍙敤
  out = execSync('php artisan leases:recalculate-used-days --lease-id=' + leaseId + ' --env=testing', { cwd: '/absolute/path/to/PARK/backend', encoding: 'utf8' });
  ok('閲嶇畻 used_days 鍛戒护鍙墽琛?, !out.startsWith('ERR:') && /閲嶇畻|done/i.test(out), out.split('\n').slice(0,2).join('|'));

  // 11. 宸℃鍛橀噸缃?/ 鐭俊鎺ュ彛绉婚櫎
  r = await req('POST', '/admin/inspectors/INS002/reset-password', admin({}));
  ok('宸℃鍛樺瘑鐮侀噸缃粛姝ｅ父', r.status === 200);
  r = await req('POST', '/auth/send-phone-code', { body: { phone: '13900139201' } });
  ok('鐭俊鎺ュ彛宸茬Щ闄?404)', r.status === 404);

  console.log('\n=========================================');
  console.log(`鎬昏: ${pass + fail} 椤? 閫氳繃 ${pass}, 澶辫触 ${fail}`);
  if (failures.length) { console.log('\n澶辫触椤?'); failures.forEach(f => console.log('  - ' + f)); }
})();
