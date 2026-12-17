#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import os, re, collections

ROOT = r"d:\Trea\PARK\miniprogram"
files = []
for dp, dn, fn in os.walk(ROOT):
    if "node_modules" in dp:
        continue
    for f in fn:
        if f.endswith(".wxss"):
            files.append(os.path.join(dp, f))

def short(p):
    return os.path.relpath(p, ROOT)

hex_re = re.compile(r'#([0-9a-fA-F]{3,8})\b')
fs_re  = re.compile(r'font-size\s*:\s*([0-9.]+r?px|var\([^)]*\))')
br_re  = re.compile(r'border-radius\s*:\s*([^;]+?)(?=;|$)')
bs_re  = re.compile(r'box-shadow\s*:\s*([^;]+?)(?=;|$)')
border_re = re.compile(r'border\s*:\s*([^;]+?)(?=;|$)')
borderw_re = re.compile(r'border-width\s*:\s*([^;]+?)(?=;|$)')
bc_re  = re.compile(r'border-color\s*:\s*([^;]+?)(?=;|$)')
fw_re  = re.compile(r'font-weight\s*:\s*([0-9a-z]+)')
pad_re = re.compile(r'padding\s*:\s*([^;]+?)(?=;|$)')
mg_re  = re.compile(r'margin\s*:\s*([^;]+?)(?=;|$)')

hexc = collections.Counter()
fs_c = collections.Counter()
br_c = collections.Counter()
bs_c = collections.Counter()
fw_c = collections.Counter()
border_c = collections.Counter()
bc_c = collections.Counter()
bw_c = collections.Counter()
pad_c = collections.Counter()
mg_c = collections.Counter()

for f in files:
    txt = open(f, encoding="utf-8").read()
    for m in hex_re.findall(txt):
        he = "#" + m.lower()
        # normalize 3-digit
        hexc[he] += 1
    for m in fs_re.findall(txt):
        fs_c[m.strip()] += 1
    for m in br_re.findall(txt):
        br_c[m.strip()] += 1
    for m in bs_re.findall(txt):
        bs_c[m.strip()] += 1
    for m in fw_re.findall(txt):
        fw_c[m.strip()] += 1
    for m in border_re.findall(txt):
        border_c[m.strip()] += 1
    for m in bc_re.findall(txt):
        bc_c[m.strip()] += 1
    for m in borderw_re.findall(txt):
        bw_c[m.strip()] += 1
    for m in pad_re.findall(txt):
        pad_c[m.strip()] += 1
    for m in mg_re.findall(txt):
        mg_c[m.strip()] += 1

def show(title, c, top=60):
    print("\n==== %s (count=%d) ====" % (title, len(c)))
    for k, v in c.most_common(top):
        print("  %4d  %s" % (v, k))

show("HEX COLORS", hexc)
show("FONT-SIZE", fs_c)
show("BORDER-RADIUS", br_c)
show("BORDER", border_c)
show("BORDER-COLOR", bc_c)
show("BORDER-WIDTH", bw_c)
show("FONT-WEIGHT", fw_c)
show("PADDING", pad_c, 80)
show("MARGIN", mg_c, 80)
show("BOX-SHADOW", bs_c)

print("\nSCANNED FILES:")
for f in sorted(files):
    print("  ", short(f))
