<?php

use PhpOffice\PhpSpreadsheet\Reader\Csv;

return [
    /*
    |--------------------------------------------------------------------------
    | Import Settings
    |--------------------------------------------------------------------------
    |
    *  重要：Laravel Excel 实际读取的配置路径是 `excel.imports.*`
    *（见 Maatwebsite\Excel\Imports\HeadingRowFormatter::format，
    *  读取 config('excel.imports.heading_row.formatter', 'slug')）。
    *
    *  历史事故：本文件曾把 heading_row 写在顶层（excel.heading_row），
    *  该键不在包内结构里，被框架静默忽略，运行时依旧走包内默认的 slug，
    *  于是所有中文表头被 Str::slug() 清成空字符串（「车位编号」→ ""），
    *  导致车位导入、客户导入 100% 逐行失败（报「车位编号不能为空」）。
    *
    *  另外 formatter 的合法取值只有 none / slug（或自定义注册），
    *  写 'original' 会在赋值时抛 InvalidArgumentException。
    *  中文表头场景必须用 none。
    */
    'imports' => [
        'read_only' => true,
        'ignore_empty' => false,

        'heading_row' => [
            // none：保留原始中文表头；slug：会把中文剥成空串，禁止使用
            'formatter' => 'none',
        ],

        'csv' => [
            'delimiter' => null,
            'enclosure' => '"',
            'escape_character' => '\\',
            'contiguous' => false,
            'input_encoding' => Csv::GUESS_ENCODING,
        ],

        'properties' => [
            'creator' => '',
            'lastModifiedBy' => '',
            'title' => '',
            'description' => '',
            'subject' => '',
            'keywords' => '',
            'category' => '',
            'manager' => '',
            'company' => '',
        ],

        'cells' => [
            'middleware' => [],
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Export Settings
    |--------------------------------------------------------------------------
    */
    'exports' => [
        'csv' => [
            'delimiter' => ',',
            'enclosure' => '"',
            'line_ending' => PHP_EOL,
        ],
        'xlsx' => [
            'auto_size' => true,
        ],
    ],
];
