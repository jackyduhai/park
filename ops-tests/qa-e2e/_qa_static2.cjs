/* 绗洓鎵归潤鎬佹墿鏁ｏ細缁勪欢娉ㄥ唽瀹屾暣鎬?/ 鍥剧墖璧勬簮瀛樺湪鎬?/ 鏈湴鍥剧墖寮曠敤 */
const fs = require('fs'), path = require('path');
const mp = '/absolute/path/to/PARK/miniprogram';
function walk(d, out = []) { for (const f of fs.readdirSync(d)) { if (f === 'node_modules' || f === 'miniprogram_npm') continue; const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p, out); else out.push(p); } return out; }

let issues = 0;

// 1. 姣忎釜椤甸潰锛歸xml 涓娇鐢ㄧ殑 van-* 缁勪欢鏄惁閮藉湪椤?json 鎴?app.json usingComponents 娉ㄥ唽
const appJson = JSON.parse(fs.readFileSync(mp + '/app.json', 'utf8'));
const globalComps = appJson.usingComponents || {};
for (const pg of appJson.pages) {
  const wxmlPath = mp + '/' + pg + '.wxml';
  const jsonPath = mp + '/' + pg + '.json';
  if (!fs.existsSync(wxmlPath)) continue;
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  let pageComps = {};
  try { pageComps = JSON.parse(fs.readFileSync(jsonPath, 'utf8')).usingComponents || {}; } catch {}
  const used = new Set();
  const re = /<(van-[a-z-]+)/g;
  let m;
  while ((m = re.exec(wxml))) used.add(m[1]);
  for (const u of used) {
    const declared = pageComps[u] || globalComps[u];
    if (!declared) { console.log(`缁勪欢鏈敞鍐? ${pg} 浣跨敤 <${u}> 浣?json/app.json 鍧囨湭澹版槑`); issues++; }
  }
}

// 2. wxml/js 涓紩鐢ㄧ殑鏈湴 /images/... 璧勬簮鏄惁瀛樺湪
for (const f of walk(mp + '/pages').concat(walk(mp + '/custom-tab-bar'))) {
  if (!/\.(wxml|js)$/.test(f)) continue;
  const s = fs.readFileSync(f, 'utf8');
  const re = /['"](\/images\/[^'"]+?)['"]/g;
  let m;
  while ((m = re.exec(s))) {
    const p = mp + m[1];
    if (!fs.existsSync(p)) { console.log(`鍥剧墖缂哄け: ${path.relative(mp, f)} -> ${m[1]}`); issues++; }
  }
}

// 3. tabBar list 椤甸潰涓?pages 娉ㄥ唽涓€鑷存€э紙wx.switchTab 鐩爣蹇呴』鏄?tabBar 椤甸潰锛?for (const t of (appJson.tabBar?.list || [])) {
  if (!appJson.pages.includes(t.pagePath)) { console.log(`tabBar 椤甸潰鏈敞鍐? ${t.pagePath}`); issues++; }
}

// 4. app.json usingComponents 鎸囧悜鐨勭粍浠跺瓨鍦ㄦ€э紙@vant 宸茬敱 npm 鏋勫缓鐗╂彁渚涳紝璺宠繃鏍￠獙鍏蜂綋璺緞锛?for (const [k, v] of Object.entries(globalComps)) {
  if (!v.startsWith('@vant') && !fs.existsSync(mp + '/' + v + (v.endsWith('.json') ? '' : '.json'))) {
    console.log(`鍏ㄥ眬缁勪欢璺緞鍙枒: ${k} -> ${v}`); issues++;
  }
}

console.log(issues === 0 ? '闈欐€佹壂鎻忓叏閮ㄩ€氳繃锛屾棤闂' : `鍏?${issues} 涓棶棰榒);
