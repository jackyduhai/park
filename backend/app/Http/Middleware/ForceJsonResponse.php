<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * 强制 API 请求走 JSON 语义。
 *
 * 小程序 wx.request / 部分客户端不发送 Accept: application/json，
 * 导致校验失败(422)/认证失败(401)被 Laravel 渲染为 302 重定向到首页 HTML，
 * 前端拿到 200+HTML 后 JSON 解析失败，产生大量难以排查的"请求失败"。
 * 此中间件为所有 api/* 请求补上 Accept 头，确保错误统一以 JSON 返回。
 */
class ForceJsonResponse
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->is('api/*') && ! str_contains((string) $request->header('Accept'), 'json')) {
            $request->headers->set('Accept', 'application/json');
        }

        return $next($request);
    }
}
