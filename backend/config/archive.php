<?php

return [
    /*
    |--------------------------------------------------------------------------
    | 照片归档配置
    |--------------------------------------------------------------------------
    |
    | 配置照片归档服务的相关参数
    |
    */

    // 照片归档阈值（天数）：超过此天数的数据将被归档
    'photo_threshold_days' => env('ARCHIVE_PHOTO_THRESHOLD_DAYS', 365),

    // 归档存储磁盘
    'storage_disk' => env('ARCHIVE_STORAGE_DISK', 'local'),

    // 归档后是否删除原始文件
    'delete_after_archive' => env('ARCHIVE_DELETE_AFTER_ARCHIVE', false),

    // 归档文件保留期限（天数），0表示永久保留
    'retention_days' => env('ARCHIVE_RETENTION_DAYS', 0),

    // 每次处理的最大记录数
    'batch_size' => env('ARCHIVE_BATCH_SIZE', 100),
];
