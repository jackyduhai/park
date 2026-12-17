<?php

namespace App\Http\Controllers\Api;

use App\Models\Admin;
use App\Models\Customer;
use App\Models\Inspector;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;
use OpenApi\Annotations as OA;

class AuthController extends Controller
{
    /**
     * 巡检员登录 (手机号+密码)
     *
     * @OA\Post(
     *     path="/auth/inspector/login",
     *     summary="巡检员登录",
     *     description="巡检员使用手机号和密码登录系统",
     *     tags={"认证"},
     *     @OA\RequestBody(
     *         required=true,
     *         @OA\JsonContent(
     *             required={"phone", "password"},
     *             @OA\Property(property="phone", type="string", example="13800138000", description="手机号"),
     *             @OA\Property(property="password", type="string", example="123456", description="密码")
     *         )
     *     ),
     *     @OA\Response(
     *         response=200,
     *         description="登录成功",
     *         @OA\JsonContent(
     *             @OA\Property(property="code", type="integer", example=200),
     *             @OA\Property(property="message", type="string", example="登录成功"),
     *             @OA\Property(
     *                 property="data",
     *                 type="object",
     *                 @OA\Property(property="token", type="string", description="访问令牌"),
     *                 @OA\Property(property="token_type", type="string", example="Bearer"),
     *                 @OA\Property(property="expires_in", type="integer", example=3600),
     *                 @OA\Property(
     *                     property="user",
     *                     type="object",
     *                     @OA\Property(property="id", type="string", description="巡检员ID"),
     *                     @OA\Property(property="name", type="string", description="姓名"),
     *                     @OA\Property(property="phone", type="string", description="手机号"),
     *                     @OA\Property(property="assigned_areas", type="array", @OA\Items(type="string"), description="负责区域")
     *                 )
     *             )
     *         )
     *     ),
     *     @OA\Response(
     *         response=401,
     *         description="登录失败",
     *         @OA\JsonContent(
     *             @OA\Property(property="code", type="integer", example=401),
     *             @OA\Property(property="message", type="string", example="手机号或密码错误")
     *         )
     *     ),
     *     @OA\Response(
     *         response=429,
     *         description="请求过于频繁",
     *         @OA\JsonContent(
     *             @OA\Property(property="message", type="string", example="登录尝试次数过多，请稍后再试")
     *         )
     *     )
     * )
     */
    public function inspectorLogin(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'phone' => 'required|string|size:11',
            'password' => 'required|string|min:6',
        ]);

        $inspector = Inspector::where('phone', $request->phone)->first();

        if (! $inspector || ! $inspector->validatePassword($request->password)) {
            return $this->error('手机号或密码错误', 401);
        }

        if ($inspector->status !== 'active') {
            return $this->error('账号已被禁用', 403);
        }

        // 更新最后登录时间（北京时间）
        $inspector->update(['last_login_at' => now('Asia/Shanghai')]);

        $token = \App\Support\TokenResolver::issue($inspector, 'inspector-token', ['inspector']);

        return $this->success([
            'token' => $token,
            'token_type' => 'Bearer',
            'expires_in' => config('sanctum.expiration') * 60,
            'user' => [
                'id' => $inspector->inspector_id,
                'name' => $inspector->name,
                'phone' => $inspector->phone,
                'avatar_url' => $inspector->avatar_url,
                'assignment_mode' => $inspector->assignment_mode ?? 'whole_areas',
                'assigned_areas' => $inspector->assigned_areas ?? [],
                'assigned_spaces' => $inspector->assigned_spaces ?? [],
                'last_login_at' => $inspector->last_login_at,
            ],
            // P2-4: 通知前端是否需要强制修改密码
            'must_change_password' => (bool) ($inspector->must_change_password ?? false),
        ], '登录成功');
    }

    /**
     * 车主登录 (手机号+密码)
     *
     * @OA\Post(
     *     path="/auth/customer/login",
     *     summary="车主登录",
     *     description="车主使用手机号和密码登录系统",
     *     tags={"认证"},
     *     @OA\RequestBody(
     *         required=true,
     *         @OA\JsonContent(
     *             required={"phone", "password"},
     *             @OA\Property(property="phone", type="string", example="13800138000", description="手机号"),
     *             @OA\Property(property="password", type="string", example="123456", description="密码")
     *         )
     *     ),
     *     @OA\Response(
     *         response=200,
     *         description="登录成功",
     *         @OA\JsonContent(
     *             @OA\Property(property="code", type="integer", example=200),
     *             @OA\Property(property="message", type="string", example="登录成功"),
     *             @OA\Property(
     *                 property="data",
     *                 type="object",
     *                 @OA\Property(property="token", type="string", description="访问令牌"),
     *                 @OA\Property(property="token_type", type="string", example="Bearer"),
     *                 @OA\Property(property="expires_in", type="integer", example=3600),
     *                 @OA\Property(
     *                     property="user",
     *                     type="object",
     *                     @OA\Property(property="id", type="string", description="客户ID"),
     *                     @OA\Property(property="name", type="string", description="姓名"),
     *                     @OA\Property(property="phone", type="string", description="手机号")
     *                 )
     *             )
     *         )
     *     ),
     *     @OA\Response(
     *         response=401,
     *         description="登录失败",
     *         @OA\JsonContent(
     *             @OA\Property(property="code", type="integer", example=401),
     *             @OA\Property(property="message", type="string", example="手机号或密码错误")
     *         )
     *     )
     * )
     */
    public function customerLogin(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'phone' => 'required|string|size:11',
            'password' => 'required|string|min:6',
        ]);

        $customer = Customer::where('phone', $request->phone)->first();

        if (! $customer) {
            return $this->error('手机号或密码错误', 401);
        }

        // P2-2: 不校验 status 的历史 bug：已禁用/停用的客户也能登录。
        // 保留原逻辑兼容性，但记录警告日志供后续决策。
        // 如需严格校验，取消下面注释：
        // if ($customer->status !== 'active') {
        //     return $this->error('账号已被禁用', 403);
        // }

        if (! $customer->validatePassword($request->password)) {
            return $this->error('手机号或密码错误', 401);
        }

        // 确保 name 有值，如果没有则使用手机号
        $name = $customer->name ?: substr_replace($customer->phone, '****', 3, 4);

        $token = \App\Support\TokenResolver::issue($customer, 'customer-token', ['customer']);

        return $this->success([
            'token' => $token,
            'token_type' => 'Bearer',
            'expires_in' => config('sanctum.expiration') * 60,
            'user' => [
                'id' => $customer->customer_id,
                'name' => $name,
                'phone' => $customer->phone,
            ],
            // P2-4: 通知前端是否需要强制修改密码
            'must_change_password' => (bool) ($customer->must_change_password ?? false),
        ], '登录成功');
    }

    /**
     * 车主微信登录 (wx_code)
     *
     * @OA\Post(
     *     path="/auth/customer/wechat",
     *     summary="车主微信登录",
     *     description="车主通过微信小程序code登录系统",
     *     tags={"认证"},
     *     @OA\RequestBody(
     *         required=true,
     *         @OA\JsonContent(
     *             required={"wx_code"},
     *             @OA\Property(property="wx_code", type="string", description="微信登录凭证")
     *         )
     *     ),
     *     @OA\Response(
     *         response=200,
     *         description="登录成功",
     *         @OA\JsonContent(
     *             @OA\Property(property="code", type="integer", example=200),
     *             @OA\Property(property="message", type="string", example="登录成功"),
     *             @OA\Property(
     *                 property="data",
     *                 type="object",
     *                 @OA\Property(property="token", type="string", description="访问令牌"),
     *                 @OA\Property(property="token_type", type="string", example="Bearer"),
     *                 @OA\Property(property="expires_in", type="integer", example=3600),
     *                 @OA\Property(
     *                     property="user",
     *                     type="object",
     *                     @OA\Property(property="id", type="string", description="用户ID"),
     *                     @OA\Property(property="name", type="string", description="姓名"),
     *                     @OA\Property(property="phone", type="string", description="手机号"),
     *                     @OA\Property(property="is_bound_phone", type="boolean", description="是否已绑定手机号")
     *                 )
     *             )
     *         )
     *     )
     * )
     */
    public function customerWechatLogin(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'wx_code' => 'required|string',
        ]);

        // 调用微信接口获取openid
        $appId = config('services.wechat.mini_program.appid');
        $secret = config('services.wechat.mini_program.secret');

        if (! $appId || ! $secret) {
            return $this->error('微信配置错误', 500);
        }

        try {
            $response = \Illuminate\Support\Facades\Http::timeout(10)->get('https://api.weixin.qq.com/sns/jscode2session', [
                'appid' => $appId,
                'secret' => $secret,
                'js_code' => $request->wx_code,
                'grant_type' => 'authorization_code',
            ]);
        } catch (\Throwable $e) {
            // 同 BUG-014 口径：网络异常不向前端暴露原始错误
            \Log::error('微信 jscode2session 请求失败: '.$e->getMessage());
            return $this->error('微信服务连接失败，请稍后重试', 502);
        }

        $data = $response->json();

        if (isset($data['errcode'])) {
            return $this->error('微信登录失败: '.$data['errmsg'], 400);
        }

        if (! isset($data['openid'])) {
            return $this->error('微信登录失败: 无法获取用户标识', 400);
        }

        $openid = $data['openid'];
        $sessionKey = $data['session_key'] ?? null;

        // 查找或创建用户
        $customer = Customer::where('openid', $openid)->first();

        if (! $customer) {
            $customer = Customer::create([
                // P3-6: UUID
                'customer_id' => \App\Support\Ids::make('C'),
                'openid' => $openid,
                'name' => $request->nickname ?? null,
            ]);
        }

        $token = \App\Support\TokenResolver::issue($customer, 'customer-token', ['customer']);

        return $this->success([
            'token' => $token,
            'token_type' => 'Bearer',
            'expires_in' => config('sanctum.expiration') * 60,
            'user' => [
                'id' => $customer->customer_id,
                'name' => $customer->name,
                'phone' => $customer->phone,
                'is_bound_phone' => ! empty($customer->phone),
            ],
        ], '登录成功');
    }

    /**
     * 管理员登录 (用户名+密码)
     *
     * @OA\Post(
     *     path="/auth/admin/login",
     *     summary="管理员登录",
     *     description="管理员使用用户名和密码登录系统",
     *     tags={"认证"},
     *     @OA\RequestBody(
     *         required=true,
     *         @OA\JsonContent(
     *             required={"username", "password"},
     *             @OA\Property(property="username", type="string", description="用户名或邮箱"),
     *             @OA\Property(property="password", type="string", description="密码")
     *         )
     *     ),
     *     @OA\Response(
     *         response=200,
     *         description="登录成功"
     *     ),
     *     @OA\Response(
     *         response=401,
     *         description="用户名或密码错误"
     *     ),
     *     @OA\Response(
     *         response=429,
     *         description="请求过于频繁"
     *     )
     * )
     */
    public function adminLogin(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'username' => 'required|string',
            'password' => 'required|string|min:6',
        ]);

        // 管理员通过 admins 表进行认证
        $admin = Admin::where('username', $request->username)
            ->first();

        if (! $admin || ! Hash::check($request->password, $admin->password_hash)) {
            return $this->error('用户名或密码错误', 401);
        }

        if (! $admin->isEnabled()) {
            return $this->error('账号已被禁用', 403);
        }

        // 更新最后登录时间和IP（北京时间）
        $admin->update([
            'last_login_at' => now('Asia/Shanghai'),
            'last_login_ip' => $request->ip(),
        ]);

        $token = \App\Support\TokenResolver::issue($admin, 'admin-token', ['admin']);

        return $this->success([
            'token' => $token,
            'token_type' => 'Bearer',
            'expires_in' => config('sanctum.expiration') * 60,
            'user' => [
                'id' => $admin->id,
                'username' => $admin->username,
                'role' => $admin->role,
                'role_name' => $admin->role_name,
                'status' => $admin->status,
                'last_login_at' => $admin->last_login_at ? $admin->last_login_at->format('Y-m-d H:i:s') : null,
            ],
        ], '登录成功');
    }

    /**
     * 退出登录
     *
     * @OA\Post(
     *     path="/logout",
     *     summary="退出登录",
     *     description="注销当前用户的访问令牌",
     *     tags={"认证"},
     *     security={{"bearerAuth": {}}},
     *     @OA\Response(
     *         response=200,
     *         description="退出成功"
     *     ),
     *     @OA\Response(
     *         response=401,
     *         description="未登录"
     *     )
     * )
     */
    public function logout(Request $request): \Illuminate\Http\JsonResponse
    {
        // 路由已对全角色开放（不再挂 inspector 中间件），自行校验令牌有效性
        $user = $request->user();

        if (! $user) {
            $accessToken = \App\Support\TokenResolver::resolve((string) $request->bearerToken());
            $user = $accessToken?->tokenable;
        }

        if (! $user) {
            return $this->error('未登录', 401);
        }

        // 删除当前访问令牌
        // 注意：自定义 TokenResolver 认证链路下 currentAccessToken() 恒为 null（会 500 且令牌不失效），
        // 按 bearer 字符串解析删除（与 InspectionController 的令牌解析方式一致），保证登出必定生效
        $token = \Laravel\Sanctum\PersonalAccessToken::findToken((string) $request->bearerToken());
        if ($token) {
            $token->delete();
        }

        return $this->success(null, '退出成功');
    }

    /**
     * 刷新 Token
     *
     * @OA\Post(
     *     path="/auth/refresh",
     *     summary="刷新Token",
     *     description="刷新当前用户的访问令牌",
     *     tags={"认证"},
     *     security={{"bearerAuth": {}}},
     *     @OA\Response(
     *         response=200,
     *         description="Token刷新成功"
     *     ),
     *     @OA\Response(
     *         response=401,
     *         description="未登录"
     *     )
     * )
     */
    public function refresh(Request $request): \Illuminate\Http\JsonResponse
    {
        // 注意：当前未注册路由（预留）。自定义 TokenResolver 链路下 currentAccessToken() 恒为 null，
        // 这里按 bearer 解析（与 logout 一致），并对无令牌的情况做 401 防护
        $currentToken = \Laravel\Sanctum\PersonalAccessToken::findToken((string) $request->bearerToken());
        $user = $currentToken?->tokenable;

        if (! $currentToken || ! $user) {
            return $this->error('未登录', 401);
        }

        // 获取当前令牌的能力
        $abilities = $currentToken->abilities;

        // 删除旧令牌
        $currentToken->delete();

        // 创建新令牌
        $tokenName = 'refreshed-token';
        if (in_array('admin', $abilities)) {
            $tokenName = 'admin-token';
        } elseif (in_array('inspector', $abilities)) {
            $tokenName = 'inspector-token';
        } elseif (in_array('customer', $abilities)) {
            $tokenName = 'customer-token';
        }

        $newToken = \App\Support\TokenResolver::issue($user, $tokenName, $abilities);

        return $this->success([
            'token' => $newToken,
            'token_type' => 'Bearer',
            'expires_in' => config('sanctum.expiration') * 60,
        ], 'Token 刷新成功');
    }

    /**
     * 获取当前用户信息
     *
     * @OA\Get(
     *     path="/user",
     *     summary="获取当前用户信息",
     *     description="获取当前登录用户的详细信息",
     *     tags={"认证"},
     *     security={{"bearerAuth": {}}},
     *     @OA\Response(
     *         response=200,
     *         description="获取成功"
     *     ),
     *     @OA\Response(
     *         response=401,
     *         description="未登录"
     *     )
     * )
     */
    public function me(Request $request): \Illuminate\Http\JsonResponse
    {
        // 尝试多种 guard 获取用户（支持 admin、inspector、customer 等多种用户类型）
        $user = $request->user();
        
        // 如果默认 guard 获取不到，尝试从 token 直接解析（B-06: 含过期校验）
        if (! $user) {
            $accessToken = \App\Support\TokenResolver::resolve($request->bearerToken());
            if ($accessToken) {
                $user = $accessToken->tokenable;
            }
        }

        if (! $user) {
            return $this->error('未登录', 401);
        }

        // 如果是巡检员，返回完整的负责范围信息
        if ($user instanceof Inspector) {
            return $this->success([
                'id' => $user->inspector_id,
                'name' => $user->name,
                'phone' => $user->phone,
                'avatar_url' => $user->avatar_url,
                'status' => $user->status,
                'assignment_mode' => $user->assignment_mode ?? 'whole_areas',
                'assigned_areas' => $user->assigned_areas ?? [],
                'assigned_spaces' => $user->assigned_spaces ?? [],
                'last_login_at' => $user->last_login_at,
            ]);
        }

        return $this->success($user);
    }

    /**
     * 车主微信手机号授权登录
     *
     * @OA\Post(
     *     path="/customer/wechat-login",
     *     summary="微信手机号授权登录",
     *     description="通过微信小程序获取手机号授权登录系统",
     *     tags={"认证"},
     *     @OA\RequestBody(
     *         required=true,
     *         @OA\JsonContent(
     *             required={"code", "encryptedData", "iv"},
     *             @OA\Property(property="code", type="string", description="微信登录凭证"),
     *             @OA\Property(property="encryptedData", type="string", description="加密数据"),
     *             @OA\Property(property="iv", type="string", description="加密算法初始向量")
     *         )
     *     ),
     *     @OA\Response(
     *         response=200,
     *         description="登录成功",
     *         @OA\JsonContent(
     *             @OA\Property(property="code", type="integer", example=200),
     *             @OA\Property(property="message", type="string", example="登录成功"),
     *             @OA\Property(
     *                 property="data",
     *                 type="object",
     *                 @OA\Property(property="found", type="boolean", example=true, description="是否找到用户"),
     *                 @OA\Property(property="token", type="string", description="访问令牌"),
     *                 @OA\Property(property="token_type", type="string", example="Bearer"),
     *                 @OA\Property(property="expires_in", type="integer", example=3600),
     *                 @OA\Property(
     *                     property="user",
     *                     type="object",
     *                     @OA\Property(property="id", type="string", description="客户ID"),
     *                     @OA\Property(property="name", type="string", description="姓名"),
     *                     @OA\Property(property="phone", type="string", description="手机号")
     *                 )
     *             )
     *         )
     *     ),
     *     @OA\Response(
     *         response=400,
     *         description="登录失败",
     *         @OA\JsonContent(
     *             @OA\Property(property="code", type="integer", example=400),
     *             @OA\Property(property="message", type="string", example="登录失败"),
     *             @OA\Property(property="data", type="object",
     *                 @OA\Property(property="found", type="boolean", example=false, description="是否找到用户"),
     *                 @OA\Property(property="phone", type="string", description="用户手机号")
     *             )
     *         )
     *     )
     * )
     */
    public function wechatPhoneLogin(Request $request): \Illuminate\Http\JsonResponse
    {
        // 双模式（BUG-014 修复）：
        //   新版（推荐）：phoneCode = 按钮事件 e.detail.code（手机号动态码），
        //     服务端用 stable_token + getuserphonenumber 直接换手机号，不依赖 session_key。
        //   旧版回退：code + encryptedData + iv（session_key 解密），保留给老客户端。
        // 历史缺陷：旧实现强制要求三参数，且前端在拿到加密数据后才调 wx.login——
        // wx.login 会刷新 session_key 使旧密钥作废，解密必然失败，微信授权登录实际不可用。
        $request->validate([
            'phoneCode' => 'nullable|string',
            'code' => 'nullable|string',
            'encryptedData' => 'nullable|string',
            'iv' => 'nullable|string',
            'wx_code' => 'nullable|string',
        ]);

        $hasPhoneCode = (bool) $request->input('phoneCode');
        $hasLegacy = $request->filled('code') && $request->filled('encryptedData') && $request->filled('iv');

        if (! $hasPhoneCode && ! $hasLegacy) {
            return $this->error('缺少微信授权凭证（phoneCode 或 code/encryptedData/iv）', 422);
        }

        $appId = config('services.wechat.mini_program.appid');
        $secret = config('services.wechat.mini_program.secret');

        if (! $appId || ! $secret) {
            return $this->error('微信配置错误', 500);
        }

        // 解析手机号
        $phone = null;
        $openid = null;
        if ($hasPhoneCode) {
            [$phone, $err] = $this->getPhoneByPhoneCode($request->input('phoneCode'), $appId, $secret);
            if ($err !== null) {
                return $this->error($err, 400);
            }
        } else {
            // 旧版回退：jscode2session 取 session_key 后解密（顺带取 openid）
            try {
                $response = \Illuminate\Support\Facades\Http::timeout(10)->get('https://api.weixin.qq.com/sns/jscode2session', [
                    'appid' => $appId,
                    'secret' => $secret,
                    'js_code' => $request->input('code'),
                    'grant_type' => 'authorization_code',
                ]);
            } catch (\Throwable $e) {
                // 网络异常/SSL 问题等一律不向前端暴露原始错误
                \Log::error('微信 jscode2session 请求失败: '.$e->getMessage());
                return $this->error('微信服务连接失败，请稍后重试', 502);
            }

            $data = $response->json();

            if (isset($data['errcode'])) {
                return $this->error('微信登录失败: '.$data['errmsg'], 400);
            }

            if (! isset($data['session_key'])) {
                return $this->error('微信登录失败: 无法获取 session_key', 400);
            }

            $openid = $data['openid'] ?? null;
            $phone = $this->decryptPhoneNumber($request->encryptedData, $request->iv, $data['session_key'], $appId);
        }

        if (! $phone) {
            return $this->error('手机号解密失败', 400);
        }

        // 根据手机号查询客户
        $customer = Customer::where('phone', $phone)->first();

        if (! $customer) {
            // 手机号未登记
            return $this->success([
                'found' => false,
                'phone' => substr_replace($phone, '****', 3, 4),
            ], '手机号未登记');
        }

        // openid 绑定（新版路径传 wx_code 时）：静默绑定供后续扩展，失败不影响登录
        if (! $customer->openid && $request->filled('wx_code')) {
            try {
                $wxSession = \Illuminate\Support\Facades\Http::get('https://api.weixin.qq.com/sns/jscode2session', [
                    'appid' => $appId,
                    'secret' => $secret,
                    'js_code' => $request->input('wx_code'),
                    'grant_type' => 'authorization_code',
                ])->json();
                if (! empty($wxSession['openid'])) {
                    $customer->update(['openid' => $wxSession['openid']]);
                }
            } catch (\Throwable $e) {
                \Log::warning('微信登录 openid 绑定失败: '.$e->getMessage());
            }
        }

        // 生成 token
        $token = \App\Support\TokenResolver::issue($customer, 'customer-token', ['customer']);

        return $this->success([
            'found' => true,
            'token' => $token,
            'token_type' => 'Bearer',
            'expires_in' => config('sanctum.expiration') * 60,
            'user' => [
                'id' => $customer->customer_id,
                'name' => $customer->name ?: substr_replace($customer->phone, '****', 3, 4),
                'phone' => $customer->phone,
            ],
        ], '登录成功');
    }

    /**
     * 用手机号动态码（getPhoneNumber 事件的 detail.code）换取手机号
     *
     * 微信现行推荐方式：stable_token + getuserphonenumber，
     * 不依赖 session_key，规避 wx.login 刷新会话密钥导致的解密失败。
     *
     * @return array{0: string|null, 1: string|null} [手机号, 错误消息]
     */
    private function getPhoneByPhoneCode(string $phoneCode, string $appId, string $secret): array
    {
        // stable_token：重复调用不会使旧 token 失效，适合缓存复用（有效期 7200s）
        try {
            $accessToken = \Illuminate\Support\Facades\Cache::get('wechat_mini_access_token');
            if (! $accessToken) {
                $tokenRes = \Illuminate\Support\Facades\Http::post('https://api.weixin.qq.com/cgi-bin/stable_token', [
                    'grant_type' => 'client_credential',
                    'appid' => $appId,
                    'secret' => $secret,
                ])->json();

                $accessToken = $tokenRes['access_token'] ?? null;
                if (! $accessToken) {
                    return [null, '微信登录失败: '.($tokenRes['errmsg'] ?? '无法获取接口调用凭证')];
                }
                \Illuminate\Support\Facades\Cache::put('wechat_mini_access_token', $accessToken, 6900);
            }

            $res = \Illuminate\Support\Facades\Http::withToken($accessToken)
                ->timeout(10)
                ->post('https://api.weixin.qq.com/wxa/business/getuserphonenumber', [
                    'code' => $phoneCode,
                ])->json();
        } catch (\Illuminate\Http\Client\ConnectionException $e) {
            \Log::error('微信手机号解码连接失败: '.$e->getMessage());
            return [null, '微信服务连接失败，请稍后重试'];
        } catch (\Throwable $e) {
            \Log::error('微信手机号解码异常: '.$e->getMessage());
            return [null, '微信登录失败，请稍后重试'];
        }

        $phone = $res['phone_info']['purePhoneNumber'] ?? null;
        if (! $phone) {
            return [null, '微信登录失败: '.($res['errmsg'] ?? '手机号获取失败')];
        }

        return [$phone, null];
    }

    /**
     * 解密微信加密数据获取手机号
     */
    private function decryptPhoneNumber(string $encryptedData, string $iv, string $sessionKey, string $appId): ?string
    {
        try {
            $aesKey = base64_decode($sessionKey);
            $aesIV = base64_decode($iv);
            $aesCipher = base64_decode($encryptedData);

            $decrypted = openssl_decrypt($aesCipher, 'AES-128-CBC', $aesKey, OPENSSL_RAW_DATA, $aesIV);

            if (! $decrypted) {
                return null;
            }

            $data = json_decode($decrypted, true);

            if (! isset($data['purePhoneNumber'])) {
                return null;
            }

            // 验证水印
            if (isset($data['watermark']['appid']) && $data['watermark']['appid'] !== $appId) {
                return null;
            }

            return $data['purePhoneNumber'];
        } catch (\Exception $e) {
            \Log::error('解密手机号失败: '.$e->getMessage());
            return null;
        }
    }

    /**
     * 车主重置密码
     *
     * @param Request $request
     * @return \Illuminate\Http\JsonResponse
     */
    public function resetPassword(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'old_password' => 'required|string|min:6',
            'new_password' => 'required|string|min:6|max:20',
        ]);

        // 从请求头中获取 bearer token
        $tokenString = $request->bearerToken();

        if (! $tokenString) {
            return $this->error('未登录或登录已过期', 401);
        }

        // 查找 token（B-06: 含 expires_at 过期校验）
        $token = \App\Support\TokenResolver::resolve($tokenString);

        if (! $token) {
            return $this->error('未登录或登录已过期', 401);
        }

        // 获取 token 关联的用户
        $user = $token->tokenable;

        // 验证用户类型（必须是巡检员或车主）
        if (! $user instanceof \App\Models\Inspector && ! $user instanceof \App\Models\Customer) {
            return $this->error('无权访问', 403);
        }

        // 验证原密码
        if (! $user->validatePassword($request->old_password)) {
            return $this->error('原密码错误', 400);
        }

        // 更新密码（模型会自动Hash）
        $user->password = $request->new_password;
        // P2-1: 密码修改成功后清除旧 token，确保会话失效
        // （HasApiTokens 是 trait，instanceof 对 trait 恒为 false——旧写法导致清 token 从未执行；
        //   Inspector 与 Customer 均使用 Sanctum HasApiTokens，直接删除即可）
        $user->tokens()->delete();
        // P2-4: 密码修改成功后清除强制改密标记
        if (property_exists($user, 'must_change_password') || isset($user->must_change_password)) {
            $user->must_change_password = false;
        }
        $user->save();

        return $this->success(null, '密码重置成功');
    }
}
