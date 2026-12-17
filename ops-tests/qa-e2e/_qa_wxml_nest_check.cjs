const fs = require('fs');
const files = [
  '/absolute/path/to/PARK/miniprogram/pages/spaces/spaces.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/message/message.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/user/detail.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/user/records.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/areas/areas.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/about/about.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/about/agreement.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/about/privacy.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/inspect/inspect.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/manual-input/manual-input.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/message/message.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/my-reports/my-reports.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/report/report.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/reset-password/reset-password.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/user/index.wxml',
  '/absolute/path/to/PARK/miniprogram/pages/user/profile.wxml',
];
let allOk = true;
const seen = new Set();
for (const f of files) {
  if (seen.has(f)) continue; seen.add(f);
  const s = fs.readFileSync(f, 'utf8');
  const stack = [];
  const re = /<(\/)?([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/gi;
  let m, ok = true;
  while ((m = re.exec(s))) {
    const [, close, tag, attrs, self] = m;
    if (self) continue;
    if (close) {
      const top = stack.pop();
      if (top !== tag) {
        const line = s.slice(0, m.index).split('\n').length;
        console.log(`MISMATCH ${f.replace(/\\/g, '/')} 琛?{line}: 鏈熸湜 </${top}> 瀹為檯 </${tag}>`);
        ok = false; allOk = false; break;
      }
    } else stack.push(tag);
  }
  if (ok && stack.length) { console.log(`UNCLOSED ${f.replace(/\\/g, '/')}: ${stack.join(',')}`); allOk = false; }
  else if (ok) console.log(`OK ${f.replace(/\\/g, '/')}`);
}
console.log(allOk ? '\n鍏ㄩ儴宓屽閰嶅钩姝ｇ‘' : '\n瀛樺湪闂锛岄渶淇');
