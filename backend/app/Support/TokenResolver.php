<?php

namespace App\Support;

use Laravel\Sanctum\PersonalAccessToken;

/**
 * B-06 修复：带过期校验的 Bearer Token 解析器
 *
 * 背景：Sanctum 的 PersonalAccessToken::findToken() 只按哈希查行，
 * 不校验 expires_at（过期校验在 auth:sanctum 守卫内进行，本项目三套
 * 自定义中间件不走守卫）。若不显式校验，token 一旦签发即永久有效。
 *
 * 语义：
 * - expires_at 已过期 → 返回 null（401）
 * - expires_at 为 NULL 且 sanctum.expiration > 0 → 视为历史遗留 token，
 *   一律拒绝（强制重新登录，获取带过期时间的新 token）
 * - expires_at 为 NULL 且 sanctum.expiration = 0（未启用过期）→ 放行
 */
class TokenResolver
{
    public static function resolve(?string $tokenString): ?PersonalAccessToken
    {
        if (! $tokenString) {
            return null;
        }

        $accessToken = PersonalAccessToken::findToken($tokenString);

        if (! $accessToken) {
            return null;
        }

        $expirationMinutes = (int) config('sanctum.expiration', 0);
        $expiresAt = $accessToken->expires_at;

        if ($expiresAt === null) {
            return $expirationMinutes > 0 ? null : $accessToken;
        }

        if ($expiresAt->isPast()) {
            return null;
        }

        return $accessToken;
    }

    /**
     * 按 sanctum.expiration 配置生成带过期时间的访问令牌
     */
    public static function issue($user, string $name, array $abilities = ['*']): string
    {
        $expirationMinutes = (int) config('sanctum.expiration', 0);
        $expiresAt = $expirationMinutes > 0 ? now()->addMinutes($expirationMinutes) : null;

        return $user->createToken($name, $abilities, $expiresAt)->plainTextToken;
    }
}
