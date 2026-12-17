# -*- coding: utf-8 -*-
"""
生成巡检员首页「快捷入口」两个图标（原生 Pillow 绘制，可复现、无外部依赖）。

设计基线（对齐 images/tabbar 既有图标族的视觉语言，并保持原快捷入口图标的占位大小）：
  - 画布 120x120（与原 qa-*.png 完全一致），透明背景
  - 墨迹占位 ~100px 宽（约 84%，与原图一致，避免入口区视觉重量变化）
  - 笔画宽度 12px，圆头圆角（与原图 13/120≈11% 同量级）
  - 单色实心：#1989fa（app 主蓝 --primary）
  - 4 倍超采样后 LANCZOS 缩放，保证边缘抗锯齿

产物：
  qa-idle-report.png  闲置上报 -> 上传/提交语义（上箭头 + 托盘线）
  qa-my-reports.png   我的上报 -> 记录列表语义（项目符号列表）

用法：
  python scripts/gen_quick_action_icons.py
"""
import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       '..', 'miniprogram', 'images', 'tabbar')

SIZE = 120          # 设计网格（同时是输出边长，与原文件一致）
SS = 4              # 超采样倍数
STROKE = 12         # 笔画宽度（设计单位）
BLUE = (25, 137, 250, 255)   # #1989fa


def _mask():
    return Image.new('L', (SIZE * SS, SIZE * SS), 0)


def _s(v):
    return v * SS


def line(d, p1, p2, w=STROKE):
    """圆头线段：粗线 + 两端圆点补圆角。"""
    x1, y1 = p1
    x2, y2 = p2
    d.line([(_s(x1), _s(y1)), (_s(x2), _s(y2))], fill=255, width=w * SS)
    r = w * SS / 2
    for (x, y) in (p1, p2):
        cx, cy = _s(x), _s(y)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)


def dot(d, c, r):
    cx, cy = _s(c[0]), _s(c[1])
    rr = r * SS
    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=255)


def _render(mask, name):
    alpha = mask.resize((SIZE, SIZE), Image.LANCZOS)
    out = Image.new('RGBA', (SIZE, SIZE), BLUE)
    out.putalpha(alpha)
    path = os.path.join(OUT_DIR, name)
    out.save(path)
    print('written', os.path.normpath(path), out.size)


def gen_idle_report():
    """闲置上报：上箭头 + 托盘线（上传 / 提交）。"""
    m = _mask()
    d = ImageDraw.Draw(m)
    line(d, (16, 100), (104, 100))   # 托盘基线
    line(d, (60, 20), (60, 74))      # 箭杆
    line(d, (60, 18), (34, 46))      # 箭头左翼
    line(d, (60, 18), (86, 46))      # 箭头右翼
    _render(m, 'qa-idle-report.png')


def gen_my_reports():
    """我的上报：项目符号列表（记录 / 历史列表）。"""
    m = _mask()
    d = ImageDraw.Draw(m)
    for y in (20, 60, 100):
        dot(d, (18, y), 6)             # 项目符号
        line(d, (38, y), (102, y))     # 条目文本
    _render(m, 'qa-my-reports.png')


if __name__ == '__main__':
    os.makedirs(OUT_DIR, exist_ok=True)
    gen_idle_report()
    gen_my_reports()
