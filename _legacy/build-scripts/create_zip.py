#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打包后端代码用于部署"""

import zipfile
import os
import shutil

# 源目录
source_dir = r'd:\Trea\PARK\backend'
# 临时目录
temp_dir = r'd:\Trea\PARK\backend_temp'
# 输出文件
output_zip = r'd:\Trea\PARK\backend_deploy.zip'

# 需要排除的文件和目录
exclude_list = [
    '.git',
    '.gitignore',
    '.gitattributes',
    '.editorconfig',
    '.idea',
    '.vscode',
    '.fleet',
    '.env',
    '.env.backup',
    '.env.production',
    'vendor',
    'node_modules',
    'storage/framework/cache/data',
    'storage/framework/sessions',
    'storage/framework/views',
    'storage/logs',
    'storage/app/public/inspections',
    'public/storage',
    'public/hot',
    '.phpunit.cache',
    '.phpunit.result.cache',
]

# 删除旧的临时目录
if os.path.exists(temp_dir):
    shutil.rmtree(temp_dir)

# 复制文件到临时目录
print(f'正在复制文件到临时目录...')
shutil.copytree(source_dir, temp_dir, ignore=shutil.ignore_patterns(
    '.git', '.gitignore', '.gitattributes', '.editorconfig', '.idea', '.vscode', '.fleet',
    '.env', '.env.backup', '.env.production', '.phpunit.cache', '.phpunit.result.cache',
    'vendor', 'node_modules', '__pycache__', '*.pyc'
))

# 删除临时目录中的敏感文件和缓存
def remove_excluded(directory):
    for item in exclude_list:
        full_path = os.path.join(directory, item)
        if os.path.exists(full_path):
            try:
                if os.path.isdir(full_path):
                    shutil.rmtree(full_path)
                    print(f'已删除目录: {item}')
                else:
                    os.remove(full_path)
                    print(f'已删除文件: {item}')
            except Exception as e:
                print(f'删除失败 {item}: {e}')

remove_excluded(temp_dir)

# 清理storage目录中的缓存
storage_dirs = [
    'storage/framework/cache/data',
    'storage/framework/sessions',
    'storage/framework/testing',
    'storage/framework/views',
    'storage/logs',
]

for dir_path in storage_dirs:
    full_path = os.path.join(temp_dir, dir_path)
    if os.path.exists(full_path):
        # 保留.gitignore，删除其他内容
        for item in os.listdir(full_path):
            if item != '.gitignore':
                item_path = os.path.join(full_path, item)
                try:
                    if os.path.isdir(item_path):
                        shutil.rmtree(item_path)
                    else:
                        os.remove(item_path)
                    print(f'已清理: {dir_path}/{item}')
                except Exception as e:
                    print(f'清理失败 {dir_path}/{item}: {e}')

# 确保storage/app/public存在
public_path = os.path.join(temp_dir, 'storage', 'app', 'public')
os.makedirs(public_path, exist_ok=True)

# 创建zip文件
print(f'\n正在创建压缩文件: {output_zip}')
with zipfile.ZipFile(output_zip, 'w', zipfile.ZIP_DEFLATED) as zipf:
    for root, dirs, files in os.walk(temp_dir):
        for file in files:
            file_path = os.path.join(root, file)
            arcname = os.path.relpath(file_path, temp_dir)
            zipf.write(file_path, arcname)

# 清理临时目录
shutil.rmtree(temp_dir)

# 显示结果
file_size = os.path.getsize(output_zip) / (1024 * 1024)  # MB
print(f'\n✅ 打包完成！')
print(f'📦 文件名: backend_deploy.zip')
print(f'📍 位置: d:\\Trea\\PARK\\backend_deploy.zip')
print(f'📊 大小: {file_size:.2f} MB')
print(f'\n下一步: 上传此文件到服务器并解压')
