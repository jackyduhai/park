"""校验部署包内容与当前磁盘文件是否一致（防止打包后又改了文件）"""
import hashlib
import os
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
ZIP = os.path.join(ROOT, "PARK_第七轮E2E验收修复_20260910.zip")

# 包内路径 -> 本地路径
MAPPING = {
    "app/Http/Controllers/Api/Admin/CustomerController.php": "backend/app/Http/Controllers/Api/Admin/CustomerController.php",
    "app/Http/Controllers/Api/Admin/SpaceController.php": "backend/app/Http/Controllers/Api/Admin/SpaceController.php",
    "app/Exports/CustomerExport.php": "backend/app/Exports/CustomerExport.php",
    "app/Exports/SpaceExport.php": "backend/app/Exports/SpaceExport.php",
    "app/Imports/CustomerImport.php": "backend/app/Imports/CustomerImport.php",
    "app/Imports/SpaceImport.php": "backend/app/Imports/SpaceImport.php",
    "config/excel.php": "backend/config/excel.php",
    "routes/api.php": "backend/routes/api.php",
    "public/admin/index.html": "backend/public/admin/index.html",
    "public/admin/js/app.js": "backend/public/admin/js/app.js",
    "public/admin/js/import.js": "backend/public/admin/js/import.js",
    "public/admin/js/export.js": "backend/public/admin/js/export.js",
    "tests/Feature/EndToEndAcceptanceTest.php": "backend/tests/Feature/EndToEndAcceptanceTest.php",
    "miniprogram/utils/api.js": "miniprogram/utils/api.js",
    "miniprogram/utils/offline.js": "miniprogram/utils/offline.js",
}


def md5(data):
    return hashlib.md5(data).hexdigest()


ok = True
with zipfile.ZipFile(ZIP) as z:
    names = set(z.namelist())
    for arc, local in MAPPING.items():
        if arc not in names:
            print(f"  [缺] 包内无此条目: {arc}")
            ok = False
            continue
        packed = z.read(arc)
        disk_path = os.path.join(ROOT, local)
        if not os.path.exists(disk_path):
            print(f"  [缺] 本地文件不存在: {local}")
            ok = False
            continue
        with open(disk_path, "rb") as f:
            disk = f.read()
        if md5(packed) == md5(disk):
            print(f"  [一致] {arc}")
        else:
            print(f"  [不一致] {arc}  包内={md5(packed)[:8]} 磁盘={md5(disk)[:8]}")
            ok = False

    extra = names - set(MAPPING)
    if extra:
        print(f"  [多余条目] {sorted(extra)}")

print()
print("结论:", "部署包与磁盘文件完全一致，可交付" if ok else "存在不一致，请重新打包")
