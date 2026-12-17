<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\Support\Providers\RouteServiceProvider as ServiceProvider;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

class RouteServiceProvider extends ServiceProvider
{
    /**
     * The path to your application's "home" route.
     *
     * Typically, users are redirected here after authentication.
     *
     * @var string
     */
    public const HOME = '/home';

    /**
     * Define your route model bindings, pattern filters, and other route configuration.
     */
    public function boot(): void
    {
        // 登录接口限流：5次/分钟，按账号+IP维度
        RateLimiter::for('login', function (Request $request) {
            $account = $request->input('phone')
                ?: $request->input('username')
                ?: $request->input('email')
                ?: '';

            return Limit::perMinute(5)
                ->by($account.'|'.$request->ip())
                ->response(function (Request $request, array $headers) {
                    return response()->json([
                        'message' => '登录尝试次数过多，请稍后再试',
                        'retry_after' => $headers['Retry-After']
                    ], 429, $headers);
                });
        });

        // 普通API限流：100次/分钟
        RateLimiter::for('api', function (Request $request) {
            return Limit::perMinute((int) env('API_RATE_LIMIT', 100))
                ->by($request->user()?->id ?: $request->ip())
                ->response(function (Request $request, array $headers) {
                    return response()->json([
                        'message' => '请求过于频繁，请稍后再试',
                        'retry_after' => $headers['Retry-After']
                    ], 429, $headers);
                });
        });

        // 导出接口限流：1次/分钟
        RateLimiter::for('export', function (Request $request) {
            return Limit::perMinute(1)
                ->by($request->user()?->id ?: $request->ip())
                ->response(function (Request $request, array $headers) {
                    return response()->json([
                        'message' => '导出请求过于频繁，请稍后再试',
                        'retry_after' => $headers['Retry-After']
                    ], 429, $headers);
                });
        });

        // 严格限流：10次/分钟（用于敏感操作）
        RateLimiter::for('strict', function (Request $request) {
            return Limit::perMinute(10)
                ->by($request->user()?->id ?: $request->ip())
                ->response(function (Request $request, array $headers) {
                    return response()->json([
                        'message' => '操作过于频繁，请稍后再试',
                        'retry_after' => $headers['Retry-After']
                    ], 429, $headers);
                });
        });

        $this->routes(function () {
            Route::middleware('api')
                ->prefix('api')
                ->group(base_path('routes/api.php'));

            Route::middleware('web')
                ->group(base_path('routes/web.php'));
        });
    }
}
