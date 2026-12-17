"""按同步去向，把工作区未同步改动分类导出为 Markdown 清单。"""
import subprocess
import os

ROOT = r"D:\Trea\PARK"

out = subprocess.run(
    ["git", "-c", "core.quotepath=false", "status", "--short"],
    cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
)
lines = [l.rstrip() for l in out.stdout.splitlines() if l.strip()]

groups = {"server_backend": [], "server_admin": [], "miniprogram": [], "local": []}
STATUS = {"M": "改", "D": "删", "A": "增"}

for line in lines:
    st = line[:2].strip() or "?"
    path = line[2:].strip().strip('"')
    if st == "??":
        st = "A"
    if path.startswith("backend/public/admin/"):
        g = "server_admin"
    elif path.startswith(("backend/app/", "backend/routes/", "backend/database/migrations/")):
        g = "server_backend"
    elif path.startswith("miniprogram/"):
        g = "miniprogram"
    else:
        g = "local"
    groups[g].append((STATUS.get(st, st), path))


def block(key):
    return "\n".join(f"| {s} | `{p}` |" for s, p in sorted(groups[key], key=lambda x: x[1]))


print("### BACKEND\n| 状态 | 文件 |\n|---|---|\n" + block("server_backend"))
print("\n### ADMIN\n| 状态 | 文件 |\n|---|---|\n" + block("server_admin"))
print("\n### MINIPROGRAM\n| 状态 | 文件 |\n|---|---|\n" + block("miniprogram"))
print("\n### LOCAL\n| 状态 | 文件 |\n|---|---|\n" + block("local"))
print("\n### COUNTS", {k: len(v) for k, v in groups.items()})
