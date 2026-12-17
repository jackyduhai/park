const fs = require('fs'), path = require('path');
const root = 'D:/Trea/PARK/backend/app';
function walk(d, out = []) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p, out); else if (f.endsWith('.php')) out.push(p); } return out; }

// 模式E：catch(RuntimeException) 先于其子类 ModelNotFoundException
console.log('== 模式E: catch 顺序 ==');
for (const f of walk(root + '/Http/Controllers')) {
  const s = fs.readFileSync(f, 'utf8');
  const re = /catch\s*\(\s*(\\?[A-Za-z\\]+)/g;
  let m; const seq = [];
  while ((m = re.exec(s))) seq.push({ cls: m[1].replace(/\\+/g, '\\'), line: s.slice(0, m.index).split('\n').length });
  for (let k = 0; k < seq.length - 1; k++) {
    if (/RuntimeException$/.test(seq[k].cls) && /ModelNotFoundException$/.test(seq[k + 1].cls)) {
      const gap = seq[k + 1].line - seq[k].line;
      if (gap < 12) console.log('SUSPECT:', f.replace(/\\/g, '/'), 'lines', seq[k].line, '->', seq[k + 1].line);
    }
  }
}

// 模式H：currentAccessToken 直调（自定义认证链路下恒 null）
console.log('== 模式H: currentAccessToken ==');
for (const f of walk(root)) {
  const s = fs.readFileSync(f, 'utf8');
  const lines = s.split('\n');
  lines.forEach((l, i) => {
    if (/currentAccessToken\(\)/.test(l) && !/\/\//.test(l.split('currentAccessToken')[0])) {
      console.log('HIT:', f.replace(/\\/g, '/'), 'line', i + 1, l.trim().slice(0, 90));
    }
  });
}

// 模式A：前端 area/space 拼接复查
console.log('== 模式A: 车位名拼接（应无） ==');
const mpRoot = 'D:/Trea/PARK/miniprogram/pages';
function walkMp(d, out = []) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walkMp(p, out); else out.push(p); } return out; }
for (const f of walkMp(mpRoot)) {
  if (!/\.wxml$|\.js$/.test(f)) continue;
  const s = fs.readFileSync(f, 'utf8');
  if (/area\s*\}\}\s*-\s*\{\{|area \|\| ''\} \-|' · ' \+|\+ '（' \+|\? ' · '/.test(s)) console.log('HIT:', f.replace(/\\/g, '/'));
}

// 模式B：wxss 小屏媒体查询覆盖导航/头部
console.log('== 模式B: @media 内覆盖头部/导航 ==');
for (const f of walkMp('D:/Trea/PARK/miniprogram/pages').filter(x => x.endsWith('.wxss'))) {
  const s = fs.readFileSync(f, 'utf8');
  const re = /@media[^{]*\(max-width[^{]*\{([\s\S]*?)\n\}/g;
  let m;
  while ((m = re.exec(s))) {
    if (/nav-header|custom-nav|status-bar|top-section|nav-fixed/.test(m[1])) console.log('HIT:', f.replace(/\\/g, '/'), m[1].trim().split('\n')[0].trim());
  }
}

// 模式L：弹窗内 scroll-view 依赖 max-height 弹性容器
console.log('== 模式L: 弹窗滚动结构 ==');
for (const f of walkMp('D:/Trea/PARK/miniprogram/pages').filter(x => x.endsWith('.wxss'))) {
  const s = fs.readFileSync(f, 'utf8');
  if (/max-height:[^;]*vh/.test(s) && !/height:\s*\d/.test(s)) {
    const hit = s.match(/^[.#][^{]*(?=[^{]*\{[^}]*max-height:\s*\d+vh)/gm);
    if (hit) console.log('CHECK:', f.replace(/\\/g, '/'), hit.join(','));
  }
}
console.log('all scans done');
