<?php

namespace App\Http\Middleware;

use App\Models\Admin;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

class AdminMiddleware
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = null;
        $token = $request->bearerToken();

        if ($token) {
            // B-06: 解析并校验 token 过期时间（findToken 本身不校验 expires_at）
            $accessToken = \App\Support\TokenResolver::resolve($token);
            if ($accessToken) {
                $user = $accessToken->tokenable;
            }
        }

        if (! $user) {
            return response()->json([
                'code' => 401,
                'message' => '未登录或登录已过期',
            ], 401);
        }

        $isAdmin = $user instanceof Admin ||
                   (isset($accessToken->tokenable_type) && $accessToken->tokenable_type === Admin::class) ||
                   $user->getTable() === 'admins';

        if (! $isAdmin) {
            return response()->json([
                'code' => 403,
                'message' => '无权访问，需要管理员权限',
            ], 403);
        }

        if (! $user->isEnabled()) {
            return response()->json([
                'code' => 403,
                'message' => '账号已被禁用',
            ], 403);
        }

        $request->setUserResolver(function () use ($user) {
            return $user;
        });

        return $next($request);
    }
}
