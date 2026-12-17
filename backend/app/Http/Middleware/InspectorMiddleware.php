<?php

namespace App\Http\Middleware;

use App\Models\Inspector;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

class InspectorMiddleware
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

        // 检查是否为巡检员模型
        if (! $user instanceof Inspector) {
            return response()->json([
                'code' => 403,
                'message' => '无权访问，需要巡检员权限',
            ], 403);
        }

        // 检查巡检员状态
        if ($user->status !== 'active') {
            return response()->json([
                'code' => 403,
                'message' => '账号已被禁用，请联系管理员',
            ], 403);
        }

        // 将用户信息设置到请求中，方便控制器使用
        $request->setUserResolver(function ($guard = null) use ($user) {
            return $user;
        });

        return $next($request);
    }
}
