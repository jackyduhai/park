#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PARK 项目打包与校验唯一入口。

本脚本取代历史上散落的多个打包脚本（打包.bat、打包上传.bat、
create_deploy_zip.ps1、create_zip.py、build_round7_zip.py 等），
那些脚本已归档至 _legacy/build-scripts/，请勿再用。

它解决三个反复出过事故的问题：
  1. 取错部署源。历史上项目根目录存在一份已分叉的前端副本 PARK/admin/，
     曾被误当作部署源，导致服务器前端长期停留在 2026-04 版本。
  2. 包内路径缺少目录层级。曾有一轮 zip 只装了扁平的 app.js，
     解压后落到应用根目录而非 public/admin/js/，修复从未生效。
  3. 漏改前端资源版本号。静态资源无 Cache-Control 响应头，
     版本号是唯一缓存防线，漏改则用户长期吃旧 JS 且无感知。

用法:
  python deploy_tool.py check                 部署前自检
  python deploy_tool.py bump                  递增前端资源版本号
  python deploy_tool.py pack --files <路径>... 打包指定文件
  python deploy_tool.py pack --all            全量打包后端
  python deploy_tool.py verify <zip>          校验包与磁盘一致性
"""

import argparse
import hashlib
import os
import re
import subprocess
import sys
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent

# 前端唯一真源。项目根目录不应再出现 admin/，出现即为异常。
SRC_ADMIN = ROOT / "backend" / "public" / "admin"
ADMIN_INDEX = SRC_ADMIN / "index.html"
FORBIDDEN_ADMIN = ROOT / "admin"
LEGACY_ADMIN = ROOT / "_legacy" / "admin-20260424"

# 真源必须具备的文件，缺失说明目录不完整或被误替换
REQUIRED_ADMIN_FILES = [
    "index.html",
    "css/style.css",
    "js/api.js",
    "js/app.js",
    "js/components.js",
    "js/export.js",
    "js/import.js",
]

# 全量打包时的排除项（相对 backend/ 的路径片段）
FULL_EXCLUDE = [
    ".git", ".gitignore", ".gitattributes", ".editorconfig",
    ".idea", ".vscode", ".fleet", ".env", ".env.backup", ".env.production",
    "vendor", "node_modules", "__pycache__", ".phpunit.cache",
    ".phpunit.result.cache", "storage", "storage/framework/cache", "storage/framework/sessions",
    "storage/framework/views", "storage/framework/testing", "storage/logs",
    "public/storage", "public/hot",
]


def md5_of(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def md5_of_bytes(data):
    return hashlib.md5(data).hexdigest()


def read_preserve_newlines(path):
    """按原样读取，不做换行转换。

    newline="" 表示读入时保留原始换行符序列。
    若用默认的 newline=None，CRLF 会被规范化成 LF，
    写回时就丢失了原始风格。
    """
    with open(path, "r", encoding="utf-8", newline="") as f:
        return f.read()


def write_preserve_newlines(path, text):
    """按原样写回，不做换行转换。

    必须显式指定 newline=""。Windows 上默认的写入行为会把 \\n 转成 \\r\\n，
    后果是文件 MD5 变化、体积增大、与服务器上的 LF 版本不一致，
    进而导致部署清单校验失败。本项目的所有前端文件均为 LF。
    """
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def has_crlf(path):
    return b"\r\n" in path.read_bytes()


def has_cr(path):
    """文件是否含任何回车符（含孤立 CR）。"""
    return b"\r" in path.read_bytes()


# 换行符扫描时跳过的文件：.bat/.cmd 按约定保持 CRLF，其余为二进制
CRLF_SKIP_SUFFIX = {
    ".bat", ".cmd",
    ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".bmp",
    ".zip", ".gz", ".tar", ".7z", ".rar",
    ".sqlite", ".sqlite3", ".db",
    ".xlsx", ".xls", ".docx", ".pptx", ".pdf",
    ".woff", ".woff2", ".ttf", ".eot", ".otf",
    ".pyc", ".so", ".dll", ".exe",
}


def scan_crlf_tracked():
    """扫描 git 跟踪的文本文件中含 CR 的，返回相对路径列表。

    为什么必须字节级扫描：`.gitattributes` 声明了 eol=lf，git 在 add 时
    会把 CRLF 归一为 LF 存入 blob，但**不会重写工作区文件**。于是
    工作区仍是 CRLF、blob 是 LF，两边「归一化后相等」，git status 显示干净。
    而打包上传用的正是工作区文件，问题因此完全隐形。
    2026-09-10 第八轮真实踩过：清单文件是 CRLF，服务端 md5sum -c 报
    "'app/...php'$'\\r': No such file or directory"，9 个文件全部核对失败。

    返回 None 表示环境无 git，调用方应跳过该项。
    """
    try:
        out = subprocess.run(
            ["git", "ls-files", "-z"], cwd=str(ROOT),
            capture_output=True, check=True,
        ).stdout
    except (FileNotFoundError, subprocess.CalledProcessError):
        return None

    bad = []
    for raw in out.split(b"\x00"):
        if not raw:
            continue
        rel = raw.decode("utf-8", "surrogateescape")
        path = ROOT / rel
        if not path.is_file() or path.suffix.lower() in CRLF_SKIP_SUFFIX:
            continue
        if has_cr(path):
            bad.append(rel)
    return bad


def arcname_for(rel_path):
    """把项目内相对路径映射为服务端相对路径。

    backend/xxx  -> xxx          （服务端 Laravel 直接在应用根目录）
    miniprogram/x -> miniprogram/x（服务端对应 /miniprogram）
    """
    rel = rel_path.replace("\\", "/").lstrip("./")
    if rel.startswith("backend/"):
        return rel[len("backend/"):]
    return rel


def read_index_versions():
    """读取 index.html 中所有资源版本号。"""
    text = read_preserve_newlines(ADMIN_INDEX)
    return re.findall(r"\?v=([0-9A-Za-z][0-9A-Za-z.\-]*)", text)


def next_version(v):
    """末位字母递增：20260910c -> 20260910d"""
    m = re.match(r"^(.*?)([a-zA-Z])$", v)
    if not m:
        return v + "b"
    prefix, ch = m.group(1), m.group(2)
    if ch.lower() == "z":
        raise ValueError("版本号末位已到 z，请用 --version 手动指定新版本号")
    return prefix + chr(ord(ch) + 1)


def cmd_check(_args):
    """部署前自检。任一 FAIL 都应阻止打包。"""
    ok, warn, fail = [], [], []

    def line(tag, msg):
        print(f"  [{tag}] {msg}")

    print("=" * 68)
    print("  PARK 部署源自检")
    print("=" * 68)

    print("\n[1] 前端真源")
    if SRC_ADMIN.is_dir():
        ok.append("真源存在")
        line("OK", f"真源目录存在: backend/public/admin/")
    else:
        fail.append("真源不存在")
        line("FAIL", f"真源目录不存在: {SRC_ADMIN}")

    if SRC_ADMIN.is_dir():
        missing = [f for f in REQUIRED_ADMIN_FILES if not (SRC_ADMIN / f).exists()]
        if missing:
            fail.append("真源文件缺失")
            line("FAIL", f"真源缺少必需文件: {', '.join(missing)}")
        else:
            ok.append("真源文件齐全")
            line("OK", f"真源 {len(REQUIRED_ADMIN_FILES)} 个必需文件齐全")

    print("\n[2] 废弃副本检测（关键）")
    if FORBIDDEN_ADMIN.exists():
        fail.append("废弃副本重现")
        line("FAIL", f"项目根目录出现 admin/：{FORBIDDEN_ADMIN}")
        line("     ", "这是已废弃的旧副本，曾被误当作部署源。请勿使用。")
        line("     ", "若确属有意创建，请改名后重跑，或删除它。")
    else:
        ok.append("无废弃副本")
        line("OK", "项目根目录无 admin/，不存在取错源的风险")

    if LEGACY_ADMIN.is_dir():
        ok.append("归档在位")
        line("OK", "废副本已归档至 _legacy/admin-20260424/")
    else:
        warn.append("归档缺失")
        line("WARN", "未找到 _legacy/admin-20260424/，归档物料可能已被删除")

    print("\n[3] 前端资源版本号")
    if ADMIN_INDEX.exists():
        vs = read_index_versions()
        if not vs:
            fail.append("无版本号")
            line("FAIL", "index.html 中未找到任何 ?v= 版本号")
        elif len(set(vs)) == 1:
            ok.append("版本号一致")
            line("OK", f"全部 {len(vs)} 处资源版本号一致: ?v={vs[0]}")
            print(f"         下一个版本号将是: ?v={next_version(vs[0])}")
        else:
            fail.append("版本号不一致")
            uniq = sorted(set(vs))
            line("FAIL", f"index.html 中存在 {len(uniq)} 个不同版本号: {uniq}")
            line("     ", "版本号不一致会导致部分资源吃旧缓存，必须统一。")
    else:
        fail.append("index.html 缺失")
        line("FAIL", "index.html 不存在，无法检查版本号")

    print("\n[4] 真源与归档副本对比")
    if SRC_ADMIN.is_dir() and LEGACY_ADMIN.is_dir():
        diff = []
        for f in REQUIRED_ADMIN_FILES:
            a, b = LEGACY_ADMIN / f, SRC_ADMIN / f
            if not b.exists():
                continue
            if not a.exists() or md5_of(a) != md5_of(b):
                diff.append(f)
        if diff:
            ok.append("真源已演进")
            line("OK", f"真源与归档副本有 {len(diff)} 个文件不同（符合预期）")
        else:
            warn.append("两副本完全一致")
            line("WARN", "真源与归档副本完全一致，请确认真源是否真的在更新")
    else:
        line("WARN", "缺少对比对象，跳过")

    print("\n[5] 文件换行符（仓库范围，字节级扫描）")
    bad_eol = scan_crlf_tracked()
    if bad_eol is None:
        warn.append("跳过换行符扫描")
        line("WARN", "环境无 git，跳过仓库范围换行符扫描")
    elif bad_eol:
        fail.append("存在 CRLF 换行")
        line("FAIL", f"{len(bad_eol)} 个入库文件含 CR（本项目除 .bat/.cmd 外一律 LF):")
        for f in bad_eol[:15]:
            line("      ", f)
        if len(bad_eol) > 15:
            line("      ", f"…… 另有 {len(bad_eol) - 15} 个")
        line("      ", "注意: git status 看不到这个问题。git add 时 blob 已被归一为 LF，")
        line("      ", "但工作区文件不会被重写，而打包上传用的正是工作区文件。")
        line("      ", "CRLF 会让服务端 md5sum -c 报 \"'xxx'$'\\r': No such file or directory\"。")
        line("      ", "修复: 按字节读入后 replace(b'\\r\\n', b'\\n') 写回，勿用文本模式。")
    else:
        ok.append("换行符一致")
        line("OK", "全部入库文本文件均为 LF（.bat/.cmd 除外）")

    print("\n" + "=" * 68)
    print(f"  结果: {len(ok)} OK / {len(warn)} WARN / {len(fail)} FAIL")
    print("=" * 68)
    if fail:
        print("\n自检未通过，请先解决 FAIL 项再打包。")
        return 1
    print("\n自检通过，可以打包。")
    return 0


def cmd_bump(args):
    """递增 index.html 中的前端资源版本号。"""
    if not ADMIN_INDEX.exists():
        print(f"错误: 找不到 {ADMIN_INDEX}")
        return 1

    text = read_preserve_newlines(ADMIN_INDEX)
    vs = read_index_versions()
    if not vs:
        print("错误: index.html 中未找到 ?v= 版本号")
        return 1
    if len(set(vs)) > 1 and not args.version:
        print(f"错误: 存在多个不同版本号 {sorted(set(vs))}，请用 --version 统一指定")
        return 1

    new_v = args.version or next_version(vs[0])
    new_text, n = re.subn(r"\?v=[0-9A-Za-z][0-9A-Za-z.\-]*", f"?v={new_v}", text)
    if new_text == text and args.version is None:
        print("警告: 版本号未发生变化")
        return 1

    write_preserve_newlines(ADMIN_INDEX, new_text)

    # 写回后确认换行风格未被改变，避免 Windows 默认行为引入 CRLF
    if has_crlf(ADMIN_INDEX):
        print("错误: 写入过程引入了 CRLF 换行，文件已与服务器版本不一致。")
        print("      请手工检查 index.html 的换行符。")
        return 1

    print(f"版本号已更新: ?v={vs[0]}  ->  ?v={new_v}  （共 {n} 处）")
    return 0


def collect_files(args):
    """确定要打包的文件列表（项目内相对路径）。"""
    if args.files:
        return [f for f in args.files]

    if not args.all:
        print("错误: 请用 --files 指定文件，或加 --all 全量打包")
        return None

    files = []
    backend = ROOT / "backend"
    for path in backend.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(backend).as_posix()
        if any(rel == e or rel.startswith(e + "/") for e in FULL_EXCLUDE):
            continue
        # 生成态缓存文件绝不能进包（2026-09-14 真实事故）：
        # 本地 dev 环境的包发现清单 bootstrap/cache/packages.php 会把
        # nunomaduro/collision 等 require-dev 依赖的服务提供者登记进去，
        # 而生产 vendor 是 --no-dev 安装的，没有这些包。清单被带上生产后，
        # Laravel 启动即加载不存在的类，每条 artisan 命令都致命退出：
        #   Class "NunoMaduro\Collision\Adapters\Laravel\CollisionServiceProvider" not found
        # services.php 同理。只排除 .php，保留 bootstrap/cache/.gitignore。
        if rel.startswith("bootstrap/cache/") and rel.endswith(".php"):
            continue
        files.append("backend/" + rel)

    mp = ROOT / "miniprogram"
    if mp.is_dir():
        for path in mp.rglob("*"):
            if path.is_file():
                files.append(path.relative_to(ROOT).as_posix())
    return files


def write_manifest(zip_path, entries):
    """生成 md5sum -c 兼容的校验清单。

    必须显式 newline="\\n"。Windows 下 Path.write_text() 走文本模式，
    会把 \\n 翻成 \\r\\n，清单变成 CRLF 后服务端 `md5sum -c` 会把 \\r
    当成文件名的一部分，报：
        md5sum: 'app/...php'$'\\r': No such file or directory
    结果是 9 个文件全部核对失败（2026-09-10 第八轮真实发生）。
    """
    manifest = zip_path.with_suffix(zip_path.suffix + ".md5")
    lines = [f"{md5}  {arc}" for arc, md5 in entries]
    with open(manifest, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")

    # 硬性守卫：写入后仍有 CR 则直接失败，不允许带着坏清单出包
    data = manifest.read_bytes()
    if b"\r" in data:
        raise SystemExit(f"[FAIL] 清单行尾未归一，仍含 CR: {manifest}")
    return manifest


def cmd_pack(args):
    """打包。前端版本号在此处可自动递增。"""
    print("=" * 68)
    print("  PARK 打包")
    print("=" * 68)

    if cmd_check(args) != 0:
        print("\n自检未通过，打包中止。")
        return 1

    files = collect_files(args)
    if files is None:
        return 1

    # 待打包文件换行符自检。这是最直接的一道防线：打包上传的就是这些文件，
    # 任一文件含 CR 都会让服务端逐文件核对全部失败（2026-09-10 第八轮踩过）。
    bad_cr = [
        rel for rel in files
        if (ROOT / rel).is_file()
        and (ROOT / rel).suffix.lower() not in CRLF_SKIP_SUFFIX
        and has_cr(ROOT / rel)
    ]
    if bad_cr:
        print("\n[换行符] 以下待打包文件含 CR，会导致服务端校验失败，已中止:")
        for rel in bad_cr:
            print("  -", rel)
        print("\n请先按字节归一为 LF 再重试。")
        return 1

    # 打包前递增版本号：包内含前端资源时才有意义
    touches_frontend = any("public/admin" in f for f in files)
    if touches_frontend and not args.no_bump:
        print("\n[版本号]")
        rc = cmd_bump(args)
        if rc != 0:
            return rc
    elif touches_frontend:
        print("\n[版本号] 已用 --no-bump 跳过递增")

    stamp = args.stamp or datetime.now().strftime("%Y%m%d")
    name = args.name or f"PARK_部署包_{stamp}.zip"
    out = ROOT / name

    print(f"\n[打包] {len(files)} 个文件")
    entries, missing = [], []
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for rel in files:
            src = ROOT / rel
            if not src.is_file():
                missing.append(rel)
                continue
            arc = arcname_for(rel)
            if arc.startswith("/") or ".." in arc.split("/"):
                print(f"  拒绝不安全路径: {rel}")
                return 1
            z.write(src, arc)
            entries.append((arc, md5_of(src)))

    for arc, _ in entries:
        print(f"  {arc}")

    if missing:
        print("\n以下文件不存在，已跳过:")
        for m in missing:
            print("  -", m)

    manifest = write_manifest(out, entries)
    size = out.stat().st_size
    print("\n" + "=" * 68)
    print(f"  输出: {out.name}")
    print(f"  大小: {size} 字节")
    print(f"  条目: {len(entries)}")
    print(f"  清单: {manifest.name}")
    print("=" * 68)

    print("\n服务端部署（二选一）:")
    print("  [方式A · 推荐] 只上传 1 个文件（zip），服务端粘一段命令 —— 上传环节的失败点最少")
    print(f"    1. 只上传 {out.name} 到应用根目录（不必传 md5，也不必传 apply_package.sh）")
    print("    2. cd /www/wwwroot/218.25.54.60_888/  然后整段粘贴:")
    print(f"       Z={out.name}")
    print("       ls -l \"$Z\" || echo '包还没上传成功，先传上来再跑'")
    print("       cp -r public/admin \"public/admin.bak-$(date +%Y%m%d-%H%M%S)\"")
    print("       unzip -o \"$Z\"")
    print("       php artisan migrate --force")
    print("       php artisan config:clear && php artisan cache:clear && php artisan route:clear")
    print("       chown -R www:www storage bootstrap/cache && stat -c %U storage")
    print("       grep -o '?v=[0-9a-z]*' public/admin/index.html | sort -u")
    print("       php artisan migrate:status | grep -E '2026_'")
    print("       rm -f \"$Z\"")
    print("    ⚠ 三条铁律：")
    print("      ① 全程用 root 的 php 跑 artisan（它就是宝塔 8.4）。不要 su - www -c（www 是 /sbin/nologin 必失败），")
    print("         也不要 su www -s /bin/bash -c（PATH 会串到系统 php 8.1，被 platform_check 要求 >=8.4 拦死）。")
    print("      ② 跑完必须 chown -R www:www storage bootstrap/cache（否则 www 写不进日志/缓存，静默吞异常）。")
    print("      ③ 判据只看 index.html 里的 ?v= 与 migrate:status；curl 带版本号返回 200 不算证据。")
    print(f"  [方式B · 备选] 需要逐文件 MD5 核对时：额外上传 {manifest.name} 与 apply_package.sh，再 bash apply_package.sh {out.name}")
    return 0


def cmd_verify(args):
    """校验包内每个条目与磁盘是否逐字节一致。"""
    zip_path = Path(args.zip)
    if not zip_path.is_absolute():
        zip_path = ROOT / zip_path
    if not zip_path.is_file():
        print(f"错误: 找不到 {zip_path}")
        return 1

    print("=" * 68)
    print(f"  校验 {zip_path.name}")
    print("=" * 68)

    # 清单行尾自检：CRLF 会让服务端 md5sum -c 全部核对失败
    manifest = zip_path.with_suffix(zip_path.suffix + ".md5")
    manifest_bad = False
    if manifest.is_file():
        if b"\r" in manifest.read_bytes():
            manifest_bad = True
            print(f"  [FAIL] 清单 {manifest.name} 含 CR（CRLF 行尾）")
            print("         服务端 md5sum -c 会报 \"'文件名'$'\\r': No such file or directory\"")
            print("         修复: 重新 pack，或先 tr -d '\\r' 归一后再上传")
        else:
            print(f"  [OK] 清单 {manifest.name} 行尾正常（LF）")
    else:
        print(f"  [WARN] 未找到清单 {manifest.name}，服务端将跳过逐文件核对")

    ok = mismatch = unknown = 0
    with zipfile.ZipFile(zip_path) as z:
        for info in z.infolist():
            if info.is_dir():
                continue
            arc = info.filename
            # 服务端相对路径还原为项目内路径
            local = ROOT / ("backend/" + arc) if (ROOT / "backend" / arc).exists() else ROOT / arc
            if not local.is_file():
                print(f"  [??] 磁盘上找不到对应文件: {arc}")
                unknown += 1
                continue
            zip_md5 = md5_of_bytes(z.read(info))
            disk_md5 = md5_of(local)
            if zip_md5 == disk_md5:
                print(f"  [OK] {arc}")
                ok += 1
            else:
                print(f"  [FAIL] {arc}")
                print(f"         包内={zip_md5}  磁盘={disk_md5}")
                mismatch += 1

    print("-" * 68)
    print(f"  OK={ok}  FAIL={mismatch}  未对应={unknown}")
    if mismatch or manifest_bad:
        if mismatch:
            print("\n包内容与磁盘不一致，请重新打包。")
        if manifest_bad:
            print("\n清单行尾异常，服务端 md5sum -c 会失败，请重新打包。")
        return 1
    print("\n包内所有文件与磁盘逐字节一致。")
    return 0


def main():
    p = argparse.ArgumentParser(
        description="PARK 打包与校验唯一入口",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("check", help="部署前自检")

    b = sub.add_parser("bump", help="递增前端资源版本号")
    b.add_argument("--version", help="手动指定版本号，如 20260910d")

    k = sub.add_parser("pack", help="打包")
    k.add_argument("--files", nargs="+", help="要打包的文件（项目内相对路径）")
    k.add_argument("--all", action="store_true", help="全量打包后端")
    k.add_argument("--name", help="输出 zip 文件名")
    k.add_argument("--stamp", help="输出文件名中的日期，默认今天")
    k.add_argument("--version", help="手动指定前端资源版本号")
    k.add_argument("--no-bump", action="store_true", help="不自动递增版本号")

    v = sub.add_parser("verify", help="校验包与磁盘一致性")
    v.add_argument("zip", help="zip 文件路径")

    args = p.parse_args()
    handlers = {"check": cmd_check, "bump": cmd_bump, "pack": cmd_pack, "verify": cmd_verify}
    sys.exit(handlers[args.cmd](args))


if __name__ == "__main__":
    main()
