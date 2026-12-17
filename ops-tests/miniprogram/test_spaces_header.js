/**
 * 巡检员车位列表页 头部一体化 离线断言
 *
 * 用法：node ops-tests/miniprogram/test_spaces_header.js
 *
 * 背景：头部导航原先用 fixed 定位，与渐变层之间存在亚像素接缝，
 * 真机上露出一条白亮横线。修复方案：头部整体回归文档流，
 * 状态栏 / 导航 / 筛选栏共享 top-section 的同一段渐变。
 */

const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../../miniprogram');
const wxml = fs.readFileSync(path.join(ROOT, 'pages/spaces/spaces.wxml'), 'utf8');
const wxss = fs.readFileSync(path.join(ROOT, 'pages/spaces/spaces.wxss'), 'utf8');

let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failures.push(name + ' → ' + e.message);
    console.log('  ✗ ' + name + ' → ' + e.message);
  }
}

async function main() {
  console.log('\n[1] 车位列表页头部一体化');

  await test('导航回归文档流：不再使用 fixed 定位', () => {
    const m = wxss.match(/\.nav-fixed-wrap\s*\{([^}]*)\}/);
    assert.ok(m, '缺少 .nav-fixed-wrap 页面级规则');
    assert.ok(/position:\s*relative/.test(m[1]), '.nav-fixed-wrap 仍是 fixed');
    assert.ok(/background:\s*transparent/.test(m[1]), '.nav-fixed-wrap 未透出渐变底');
  });

  await test('fixed 占位元素已删除（wxml 无 nav-spacer）', () => {
    assert.ok(!wxml.includes('nav-spacer'), 'wxml 仍引用 nav-spacer');
    const m = wxss.match(/\.nav-spacer\s*\{([^}]*)\}/);
    assert.ok(m && /display:\s*none/.test(m[1]), '.nav-spacer 兜底隐藏规则缺失');
  });

  await test('状态栏 / 导航 / 筛选栏共享同一段渐变', () => {
    assert.ok(/linear-gradient\(180deg, #1989fa 0%, #39b9fa 100%\)/.test(wxss), '渐变定义缺失');
    const order = ['status-bar', 'custom-nav', 'custom-tabs'].map((k) => wxml.indexOf(k));
    assert.ok(order.every((i) => i > -1) && order[0] < order[1] && order[1] < order[2],
      '头部三段顺序异常');
    const tsStart = wxml.indexOf('class="top-section"');
    assert.ok(order.every((i) => i > tsStart), '存在头部元素位于渐变容器之外');
  });

  await test('筛选标签样式保持：半透明底 + 选中白底主蓝字', () => {
    const item = (wxss.match(/\.tab-item\s*\{([^}]*)\}/) || [])[1] || '';
    assert.ok(/rgba\(255,\s*255,\s*255,\s*0\.15\)/.test(item), '未选中标签缺少半透明底');
    const act = (wxss.match(/\.tab-item\.active\s*\{([^}]*)\}/) || [])[1] || '';
    assert.ok(/background:\s*#ffffff/.test(act) && /color:\s*#1989fa/.test(act), '选中态样式异常');
  });

  console.log('\n' + (failures.length === 0 ? '全部通过' : '存在失败用例') +
    '：' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) {
    failures.forEach((f) => console.log('  - ' + f));
    process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
