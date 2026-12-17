# -*- coding: utf-8 -*-
"""生成「快捷入口图标 改造前/改造后」对比预览图（仅用于人工确认，不参与小程序打包）。"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..',
                    'miniprogram', 'images', 'tabbar')
BAK = os.path.join(BASE, '_backup_20260913')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   '_preview_quick_action_icons.png')

FONT = ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc', 30)
FONT_LBL = ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc', 26)
FONT_TITLE = ImageFont.truetype(r'C:\Windows\Fonts\msyhbd.ttc', 34)

TILE_W, TILE_H, TILE_R = 333, 92, 16
GAP = 20
M = 30
CANVAS_W = M * 2 + TILE_W * 2 + GAP
CANVAS_H = 60 + 42 + TILE_H + 30 + 42 + TILE_H + M

canvas = Image.new('RGB', (CANVAS_W, CANVAS_H), (245, 245, 245))
d = ImageDraw.Draw(canvas)


def tile(x, y, icon_name, folder, label):
    sh = Image.new('L', (TILE_W + 40, TILE_H + 40), 0)
    ImageDraw.Draw(sh).rounded_rectangle([20, 22, 20 + TILE_W, 22 + TILE_H],
                                         radius=TILE_R, fill=60)
    sh = sh.filter(ImageFilter.GaussianBlur(8))
    canvas.paste(Image.new('RGB', sh.size, (0, 0, 0)), (x - 20, y - 20), sh)
    d.rounded_rectangle([x, y, x + TILE_W, y + TILE_H], radius=TILE_R,
                        fill=(255, 255, 255))
    ic = Image.open(os.path.join(folder, icon_name)).convert('RGBA')
    ic = ic.resize((40, 40), Image.LANCZOS)
    tw = d.textlength(label, font=FONT)
    cx = x + (TILE_W - (40 + 12 + tw)) / 2
    canvas.paste(ic, (int(cx), int(y + (TILE_H - 40) / 2)), ic)
    bb = FONT.getbbox(label)
    d.text((int(cx + 52), int(y + (TILE_H - (bb[3] - bb[1])) / 2 - bb[1])),
           label, font=FONT, fill=(50, 50, 51))


d.text((M, 16), '巡检员首页 · 快捷入口图标', font=FONT_TITLE, fill=(30, 30, 30))

y = 62
d.text((M, y), '改造前', font=FONT_LBL, fill=(120, 120, 120))
y += 42
tile(M, y, 'qa-idle-report.png', BAK, '闲置上报')
tile(M + TILE_W + GAP, y, 'qa-my-reports.png', BAK, '我的上报')

y += TILE_H + 30
d.text((M, y), '改造后', font=FONT_LBL, fill=(25, 137, 250))
y += 42
tile(M, y, 'qa-idle-report.png', BASE, '闲置上报')
tile(M + TILE_W + GAP, y, 'qa-my-reports.png', BASE, '我的上报')

canvas.save(OUT)
print('preview ->', OUT, canvas.size)
