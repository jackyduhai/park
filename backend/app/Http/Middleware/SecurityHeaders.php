<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SecurityHeaders
{
    /**
     * 安全响应头配置
     */
    private array $headers = [
        // 防止点击劫持攻击
        'X-Frame-Options' => 'DENY',

        // 防止MIME类型嗅探
        'X-Content-Type-Options' => 'nosniff',

        // XSS保护
        'X-XSS-Protection' => '1; mode=block',

        // 引用策略
        'Referrer-Policy' => 'strict-origin-when-cross-origin',

        // 内容安全策略
        // P3-4 收紧：去除了 'unsafe-eval'（仅 admin 历史代码使用，已迁移）。保留 'unsafe-inline'
        // 因为 admin/index.html 大量使用 onclick="navigateTo(...)" 等内联事件；彻底剥离需重写为外部 JS。
        // 同时配合 P1-3 修复（禁止 SVG 上传 + 代理扩展名白名单）已阻断存储型 XSS 主链路。
        'Content-Security-Policy' => "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; media-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self';",

        // 权限策略
        'Permissions-Policy' => 'camera=(), microphone=(), geolocation=(self), payment=(), usb=(), magnetometer=(), gyroscope=(), speaker=()',

        // 严格传输安全（仅HTTPS环境）
        // 'Strict-Transport-Security' => 'max-age=31536000; includeSubDomains; preload',

        // 移除服务器标识
        'X-Powered-By' => '',
    ];

    /**
     * Handle an incoming request.
     *
     * @param  \Closure(\Illuminate\Http\Request): (\Symfony\Component\HttpFoundation\Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        // 添加安全响应头
        foreach ($this->headers as $key => $value) {
            if (!empty($value)) {
                $response->headers->set($key, $value);
            } else {
                $response->headers->remove($key);
            }
        }

        // 移除可能暴露服务器信息的头
        $response->headers->remove('Server');
        $response->headers->remove('X-Powered-By');

        // API响应添加额外的缓存控制
        if ($request->is('api/*')) {
            $response->headers->set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            $response->headers->set('Pragma', 'no-cache');
            $response->headers->set('Expires', '0');
        }

        return $response;
    }
}
