#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""全站颜色漂移归一（仅作用于项目自有 wxss，绝不触碰 miniprogram_npm / node_modules）。
所有替换均为视觉等价或同语义收敛，安全可回退。"""
import os, re, glob

ROOT = r"d:\Trea\PARK\miniprogram"

# 项目自有文件 allowlist
files = []
for p in glob.glob(os.path.join(ROOT, "pages", "**", "*.wxss"), recursive=True):
    files.append(p)
for p in glob.glob(os.path.join(ROOT, "custom-tab-bar", "**", "*.wxss"), recursive=True):
    files.append(p)
files.append(os.path.join(ROOT, "app.wxss"))

# 颜色收敛映射：先处理 6 位再处理 3 位，避免 #333 命中 #333333 之类
COLOR_MAP = [
    ("#ff4d4f", "#ee0a24"),   # 第二套红色 -> 危险色 token
    ("#e6f7ff", "#e6f2ff"),   # 信息蓝底（离线/同步条） -> 统一信息蓝
    ("#bae7ff", "#bcdcff"),   # 信息蓝边
    ("#f0f0f0", "#ebedf0"),   # 分割线/边框 第二套灰 -> token --color-divider
    ("#f5f7fa", "#f5f5f5"),   # 页面底色第二套灰蓝 -> 页面底色 token
    ("#333333", "#323233"),   # 一级文字第二/三写法 -> 一级文字 token
    ("#333",    "#323233"),
    ("#999999", "#969799"),   # 三级文字 -> 三级文字 token
    ("#999",    "#969799"),
    ("#666666", "#646566"),   # 二级文字 -> 二级文字 token
    ("#666",    "#646566"),
    ("#6b7280", "#646566"),   # 标签灰 -> 二级文字 token
]

HEX_RE = re.compile(r'#[0-9a-fA-F]{3,8}\b')

def safe_replace(txt):
    for src, dst in COLOR_MAP:
        # 确保只替换整色值（后面不紧跟十六进制字母数字）
        txt = re.sub(re.escape(src) + r'(?![0-9a-fA-F])', dst, txt)
    return txt

changed = []
for f in files:
    try:
        raw = open(f, encoding="utf-8").read()
    except Exception as e:
        print("READ ERR", f, e); continue
    new = safe_replace(raw)
    if new != raw:
        # 仅当确实发生了变化才写回
        open(f, "w", encoding="utf-8").write(new)
        # 统计改了哪些色值
        diffs = []
        for src, dst in COLOR_MAP:
            c = len(re.findall(re.escape(src) + r'(?![0-9a-fA-F])', raw))
            if c:
                diffs.append("%s->%s x%d" % (src, dst, c))
        changed.append((os.path.relpath(f, ROOT), diffs))

print("修改文件数: %d" % len(changed))
for rel, diffs in changed:
    print("\n  " + rel)
    for d in diffs:
        print("    " + d)
