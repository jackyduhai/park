<?php

namespace App\Http\Middleware;

use Illuminate\Http\Middleware\TrustProxies as Middleware;
use Illuminate\Http\Request;

class TrustProxies extends Middleware
{
    /**
     * The trusted proxies for this application.
     *
     * nginx 以 fastcgi 方式把请求转给本机 php-fpm，REMOTE_ADDR 恒为 127.0.0.1。
     * 原值为 null（不信任任何代理）→ $request->ip() 永远拿到 127.0.0.1，导致
     * 登录限流的 IP 维度失效、operation_logs.ip_address / admins.last_login_ip 审计无意义。
     * 这里只信任本机回环（不要用 '*'，否则 X-Forwarded-For 可被外部伪造）。
     *
     * @var array<int, string>|string|null
     */
    protected $proxies = ['127.0.0.1', '::1'];

    /**
     * The headers that should be used to detect proxies.
     *
     * @var int
     */
    protected $headers =
        Request::HEADER_X_FORWARDED_FOR |
        Request::HEADER_X_FORWARDED_HOST |
        Request::HEADER_X_FORWARDED_PORT |
        Request::HEADER_X_FORWARDED_PROTO |
        Request::HEADER_X_FORWARDED_AWS_ELB;
}
