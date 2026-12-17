/* 第四批静态扩散：组件注册完整性 / 图片资源存在性 / 本地图片引用 */
const fs = require('fs'), path = require('path');
const mp = 'D:/Trea/PARK/miniprogram';
function walk(d, out = []) { for (const f of fs.readdirSync(d)) { if (f === 'node_modules' || f === 'miniprogram_npm') continue; const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p, out); else out.push(p); } return out; }

let issues = 0;

// 1. 每个页面：wxml 中使用的 van-* 组件是否都在页 json 或 app.json usingComponents 注册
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
    if (!declared) { console.log(`组件未注册: ${pg} 使用 <${u}> 但 json/app.json 均未声明`); issues++; }
  }
}

// 2. wxml/js 中引用的本地 /images/... 资源是否存在
for (const f of walk(mp + '/pages').concat(walk(mp + '/custom-tab-bar'))) {
  if (!/\.(wxml|js)$/.test(f)) continue;
  const s = fs.readFileSync(f, 'utf8');
  const re = /['"](\/images\/[^'"]+?)['"]/g;
  let m;
  while ((m = re.exec(s))) {
    const p = mp + m[1];
    if (!fs.existsSync(p)) { console.log(`图片缺失: ${path.relative(mp, f)} -> ${m[1]}`); issues++; }
  }
}

// 3. tabBar list 页面与 pages 注册一致性（wx.switchTab 目标必须是 tabBar 页面）
for (const t of (appJson.tabBar?.list || [])) {
  if (!appJson.pages.includes(t.pagePath)) { console.log(`tabBar 页面未注册: ${t.pagePath}`); issues++; }
}

// 4. app.json usingComponents 指向的组件存在性（@vant 已由 npm 构建物提供，跳过校验具体路径）
for (const [k, v] of Object.entries(globalComps)) {
  if (!v.startsWith('@vant') && !fs.existsSync(mp + '/' + v + (v.endsWith('.json') ? '' : '.json'))) {
    console.log(`全局组件路径可疑: ${k} -> ${v}`); issues++;
  }
}

console.log(issues === 0 ? '静态扫描全部通过，无问题' : `共 ${issues} 个问题`);
