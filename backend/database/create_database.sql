-- 创建智慧停车巡检系统数据库
CREATE DATABASE IF NOT EXISTS parking_inspection
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE parking_inspection;

-- 显示创建成功
SELECT 'Database parking_inspection created successfully!' AS message;
