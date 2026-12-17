const fs = require('fs'), path = require('path');
function walk(d, out = []) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p, out); else if (f.endsWith('.php')) out.push(p); } return out; }
const BS = String.fromCharCode(92);
for (const f of walk('/absolute/path/to/PARK/backend/app/Http/Controllers')) {
  const s = fs.readFileSync(f, 'utf8');
  const re = new RegExp('catch\\s*\\(\\s*(' + BS + BS + '?[A-Za-z' + BS + BS + ']+)', 'g');
  let m; const seq = [];
  while ((m = re.exec(s))) seq.push({ cls: m[1].split(BS + BS).join(BS).replace(/\\/g, '/').split('/').pop(), line: s.slice(0, m.index).split('\n').length });
  for (let k = 0; k < seq.length - 1; k++) {
    const a = seq[k].cls, b = seq[k + 1].cls;
    const aBroad = /Exception$/.test(a) && !/Validation|Runtime|ModelNotFound|InvalidArgument|LockTimeout/.test(a);
    const bNarrow = /ModelNotFound|Runtime|Validation/.test(b);
    if (aBroad && bNarrow && seq[k + 1].line - seq[k].line < 15) console.log('SUSPECT broad-first:', f.replace(/\\/g, '/'), a, '->', b, 'lines', seq[k].line, seq[k + 1].line);
  }
}
console.log('broad-first scan done');
