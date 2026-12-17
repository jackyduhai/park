<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    |
    | Here you may configure your settings for cross-origin resource sharing
    | or "CORS". This determines what cross-origin operations may execute
    | in web browsers. You are free to adjust these settings as needed.
    |
    | To learn more: https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
    |
    */

    'paths' => ['api/*', 'sanctum/csrf-cookie', 'storage/*'],

    'allowed_methods' => ['*'],

    'allowed_origins' => [
        // P2-3: 由环境变量注入可信前端域名；默认仅允许同源。
        // 生产环境请在 .env 中设置 FRONTEND_ORIGINS=https://admin.example.com,https://www.example.com
        env('FRONTEND_ORIGINS', 'http://localhost:5173'),
    ],

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 0,

    // P2-3: API 使用 Bearer Token 鉴权，无需 Cookie/Session 凭据，关闭 supports_credentials
    'supports_credentials' => false,

];
