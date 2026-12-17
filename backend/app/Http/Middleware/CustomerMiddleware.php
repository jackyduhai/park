<?php

namespace App\Http\Middleware;

use App\Models\Customer;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

class CustomerMiddleware
{
    /**
     * Handle an incoming request.
     *
     * @param  \Closure(\Illuminate\Http\Request): (\Symfony\Component\HttpFoundation\Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        // 从请求头中获取 bearer token
        $tokenString = $request->bearerToken();

        if (! $tokenString) {
            return response()->json([
                'code' => 401,
                'message' => '未登录或登录已过期',
            ], 401);
        }

        // 查找 token（B-06: 含 expires_at 过期校验）
        $token = \App\Support\TokenResolver::resolve($tokenString);

        if (! $token) {
            return response()->json([
                'code' => 401,
                'message' => '未登录或登录已过期',
            ], 401);
        }

        // 获取 token 关联的用户
        $user = $token->tokenable;

        // 检查是否为车主模型
        if (! $user instanceof Customer) {
            return response()->json([
                'code' => 403,
                'message' => '无权访问，需要车主权限',
            ], 403);
        }

        // 检查账户是否被禁用（status 必须明确为 active，null/其他值一律拒绝）
        if ($user->status !== 'active') {
            return response()->json([
                'code' => 403,
                'message' => '账号已被禁用或未激活',
            ], 403);
        }

        // 将用户信息设置到请求中
        $request->setUserResolver(function ($guard = null) use ($user) {
            return $user;
        });

        return $next($request);
    }
}
