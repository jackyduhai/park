<?php

namespace App\Exceptions;

use Illuminate\Foundation\Exceptions\Handler as ExceptionHandler;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Validation\ValidationException;
use Throwable;

class Handler extends ExceptionHandler
{
    /**
     * The list of the inputs that are never flashed to the session on validation exceptions.
     *
     * @var array<int, string>
     */
    protected $dontFlash = [
        'current_password',
        'password',
        'password_confirmation',
    ];

    /**
     * Register the exception handling callbacks for the application.
     */
    public function register(): void
    {
        $this->reportable(function (Throwable $e) {
            //
        });
    }

    /**
     * 处理未认证异常（对 API 请求返回 JSON）
     */
    protected function unauthenticated($request, AuthenticationException $exception)
    {
        \Log::info('[Handler] unauthenticated', [
            'path' => $request->path(),
            'is_api' => $request->is('api/*'),
            'expects_json' => $request->expectsJson(),
        ]);

        if ($request->expectsJson() || $request->is('api/*') || $request->ajax()) {
            return response()->json([
                'code' => 401,
                'message' => '未登录或登录已过期',
                'data' => null
            ], 401);
        }

        // 如果没有定义 login 路由，返回 JSON 而不是报错
        try {
            return redirect()->guest(route('login'));
        } catch (\Exception $e) {
            return response()->json([
                'code' => 401,
                'message' => '未登录或登录已过期',
                'data' => null
            ], 401);
        }
    }

    /**
     * 处理验证异常（对 API 请求返回 JSON）
     */
    protected function invalidJson($request, ValidationException $exception)
    {
        return response()->json([
            'code' => 422,
            'message' => '验证失败：' . $exception->getMessage(),
            'errors' => $exception->errors(),
            'data' => null
        ], 422);
    }
}
