const fs = require('fs'), path = require('path');
const root = '/absolute/path/to/PARK/backend/app';
function walk(d, out = []) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p, out); else if (f.endsWith('.php')) out.push(p); } return out; }

// 妯″紡E锛歝atch(RuntimeException) 鍏堜簬鍏跺瓙绫?ModelNotFoundException
console.log('== 妯″紡E: catch 椤哄簭 ==');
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

// 妯″紡H锛歝urrentAccessToken 鐩磋皟锛堣嚜瀹氫箟璁よ瘉閾捐矾涓嬫亽 null锛?console.log('== 妯″紡H: currentAccessToken ==');
for (const f of walk(root)) {
  const s = fs.readFileSync(f, 'utf8');
  const lines = s.split('\n');
  lines.forEach((l, i) => {
    if (/currentAccessToken\(\)/.test(l) && !/\/\//.test(l.split('currentAccessToken')[0])) {
      console.log('HIT:', f.replace(/\\/g, '/'), 'line', i + 1, l.trim().slice(0, 90));
    }
  });
}

// 妯″紡A锛氬墠绔?area/space 鎷兼帴澶嶆煡
console.log('== 妯″紡A: 杞︿綅鍚嶆嫾鎺ワ紙搴旀棤锛?==');
const mpRoot = '/absolute/path/to/PARK/miniprogram/pages';
function walkMp(d, out = []) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walkMp(p, out); else out.push(p); } return out; }
for (const f of walkMp(mpRoot)) {
  if (!/\.wxml$|\.js$/.test(f)) continue;
  const s = fs.readFileSync(f, 'utf8');
  if (/area\s*\}\}\s*-\s*\{\{|area \|\| ''\} \-|' 路 ' \+|\+ '锛? \+|\? ' 路 '/.test(s)) console.log('HIT:', f.replace(/\\/g, '/'));
}

// 妯″紡B锛歸xss 灏忓睆濯掍綋鏌ヨ瑕嗙洊瀵艰埅/澶撮儴
console.log('== 妯″紡B: @media 鍐呰鐩栧ご閮?瀵艰埅 ==');
for (const f of walkMp('/absolute/path/to/PARK/miniprogram/pages').filter(x => x.endsWith('.wxss'))) {
  const s = fs.readFileSync(f, 'utf8');
  const re = /@media[^{]*\(max-width[^{]*\{([\s\S]*?)\n\}/g;
  let m;
  while ((m = re.exec(s))) {
    if (/nav-header|custom-nav|status-bar|top-section|nav-fixed/.test(m[1])) console.log('HIT:', f.replace(/\\/g, '/'), m[1].trim().split('\n')[0].trim());
  }
}

// 妯″紡L锛氬脊绐楀唴 scroll-view 渚濊禆 max-height 寮规€у鍣?console.log('== 妯″紡L: 寮圭獥婊氬姩缁撴瀯 ==');
for (const f of walkMp('/absolute/path/to/PARK/miniprogram/pages').filter(x => x.endsWith('.wxss'))) {
  const s = fs.readFileSync(f, 'utf8');
  if (/max-height:[^;]*vh/.test(s) && !/height:\s*\d/.test(s)) {
    const hit = s.match(/^[.#][^{]*(?=[^{]*\{[^}]*max-height:\s*\d+vh)/gm);
    if (hit) console.log('CHECK:', f.replace(/\\/g, '/'), hit.join(','));
  }
}
console.log('all scans done');
