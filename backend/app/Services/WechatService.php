<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;

class WechatService
{
    /** @var string */
    private $appId;

    /** @var string */
    private $secret;

    public function __construct()
    {
        $this->appId = config('services.wechat.mini_program.appid') ?? '';
        $this->secret = config('services.wechat.mini_program.secret') ?? '';
    }

    /**
     * 获取AccessToken
     */
    public function getAccessToken(): ?string
    {
        $cacheKey = "wechat_access_token:{$this->appId}";

        // 尝试从缓存获取
        $token = Cache::get($cacheKey);
        if ($token) {
            return $token;
        }

        // 从微信服务器获取
        $response = Http::get('https://api.weixin.qq.com/cgi-bin/token', [
            'grant_type' => 'client_credential',
            'appid' => $this->appId,
            'secret' => $this->secret,
        ]);

        $data = $response->json();

        if (isset($data['access_token'])) {
            $token = $data['access_token'];
            $expiresIn = $data['expires_in'] ?? 7200;

            // 缓存token，提前5分钟过期
            Cache::put($cacheKey, $token, $expiresIn - 300);

            return $token;
        }

        return null;
    }

    /**
     * 获取小程序码
     */
    public function getMiniCode(string $scene, string $page = '', int $width = 430): ?string
    {
        $token = $this->getAccessToken();
        if (!$token) {
            return null;
        }

        $response = Http::post("https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token={$token}", [
            'scene' => $scene,
            'page' => $page,
            'width' => $width,
        ]);

        // 如果返回的是二进制图片数据
        if ($response->header('Content-Type') === 'image/jpeg') {
            return base64_encode($response->body());
        }

        // 如果返回错误信息
        $data = $response->json();
        if (isset($data['errcode']) && $data['errcode'] !== 0) {
            return null;
        }

        return null;
    }

    /**
     * 发送订阅消息
     */
    public function sendSubscribeMessage(string $openid, string $templateId, array $data, string $page = ''): bool
    {
        $token = $this->getAccessToken();
        if (!$token) {
            return false;
        }

        $response = Http::post("https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token={$token}", [
            'touser' => $openid,
            'template_id' => $templateId,
            'page' => $page,
            'data' => $data,
        ]);

        $result = $response->json();

        return isset($result['errcode']) && $result['errcode'] === 0;
    }
}
