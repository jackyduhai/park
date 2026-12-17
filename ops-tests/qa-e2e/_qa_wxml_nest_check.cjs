const fs = require('fs');
const files = [
  'D:/Trea/PARK/miniprogram/pages/spaces/spaces.wxml',
  'D:/Trea/PARK/miniprogram/pages/message/message.wxml',
  'D:/Trea/PARK/miniprogram/pages/user/detail.wxml',
  'D:/Trea/PARK/miniprogram/pages/user/records.wxml',
  'D:/Trea/PARK/miniprogram/pages/areas/areas.wxml',
  'D:/Trea/PARK/miniprogram/pages/about/about.wxml',
  'D:/Trea/PARK/miniprogram/pages/about/agreement.wxml',
  'D:/Trea/PARK/miniprogram/pages/about/privacy.wxml',
  'D:/Trea/PARK/miniprogram/pages/inspect/inspect.wxml',
  'D:/Trea/PARK/miniprogram/pages/manual-input/manual-input.wxml',
  'D:/Trea/PARK/miniprogram/pages/message/message.wxml',
  'D:/Trea/PARK/miniprogram/pages/my-reports/my-reports.wxml',
  'D:/Trea/PARK/miniprogram/pages/report/report.wxml',
  'D:/Trea/PARK/miniprogram/pages/reset-password/reset-password.wxml',
  'D:/Trea/PARK/miniprogram/pages/user/index.wxml',
  'D:/Trea/PARK/miniprogram/pages/user/profile.wxml',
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
        console.log(`MISMATCH ${f.replace(/\\/g, '/')} 行${line}: 期望 </${top}> 实际 </${tag}>`);
        ok = false; allOk = false; break;
      }
    } else stack.push(tag);
  }
  if (ok && stack.length) { console.log(`UNCLOSED ${f.replace(/\\/g, '/')}: ${stack.join(',')}`); allOk = false; }
  else if (ok) console.log(`OK ${f.replace(/\\/g, '/')}`);
}
console.log(allOk ? '\n全部嵌套配平正确' : '\n存在问题，需修复');
