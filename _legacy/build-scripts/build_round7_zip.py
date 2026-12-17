"""第七轮修复打包脚本

用途：按服务端目录层级（无 backend/ 前缀）打包本轮改动文件。
注意：第六轮 zip 曾因缺少目录层级导致解压落点错误，此脚本用显式映射避免重演。
"""
import os
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))

# (本地路径, 包内路径)  包内路径 = 服务端相对路径（服务端 Laravel 根目录直接解压）
FILES = [
    ("backend/app/Http/Controllers/Api/Admin/CustomerController.php",
     "app/Http/Controllers/Api/Admin/CustomerController.php"),
    ("backend/app/Http/Controllers/Api/Admin/SpaceController.php",
     "app/Http/Controllers/Api/Admin/SpaceController.php"),
    ("backend/app/Exports/CustomerExport.php", "app/Exports/CustomerExport.php"),
    ("backend/app/Exports/SpaceExport.php", "app/Exports/SpaceExport.php"),
    ("backend/app/Imports/CustomerImport.php", "app/Imports/CustomerImport.php"),
    ("backend/app/Imports/SpaceImport.php", "app/Imports/SpaceImport.php"),
    ("backend/config/excel.php", "config/excel.php"),
    ("backend/routes/api.php", "routes/api.php"),
    ("backend/public/admin/index.html", "public/admin/index.html"),
    ("backend/public/admin/js/app.js", "public/admin/js/app.js"),
    ("backend/public/admin/js/import.js", "public/admin/js/import.js"),
    ("backend/public/admin/js/export.js", "public/admin/js/export.js"),
    ("backend/tests/Feature/EndToEndAcceptanceTest.php",
     "tests/Feature/EndToEndAcceptanceTest.php"),
    ("miniprogram/utils/api.js", "miniprogram/utils/api.js"),
    ("miniprogram/utils/offline.js", "miniprogram/utils/offline.js"),
]

out = os.path.join(ROOT, "PARK_第七轮E2E验收修复_20260910.zip")
missing = []

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for local, arc in FILES:
        src = os.path.join(ROOT, local)
        if not os.path.exists(src):
            missing.append(local)
            continue
        z.write(src, arc)

print(f"输出: {out}")
print(f"大小: {os.path.getsize(out)} 字节")
if missing:
    print("缺失文件:")
    for m in missing:
        print("  -", m)

print("\n包内结构:")
with zipfile.ZipFile(out) as z:
    for i in z.infolist():
        print(f"  {i.file_size:>7}  {i.filename}")
    print(f"  共 {len(z.infolist())} 个条目")
