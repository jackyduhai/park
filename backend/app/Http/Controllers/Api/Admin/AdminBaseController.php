<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\Admin;
use Illuminate\Http\JsonResponse;
use Laravel\Sanctum\PersonalAccessToken;

abstract class AdminBaseController extends Controller
{
    // success() / error() / paginate() 一律继承父类 App\Http\Controllers\Api\Controller。
    //
    // 历史问题：本类曾把这三个方法整份复制一遍，且 paginate() 返回结构与父类不同
    //（本类 list+pagination，父类平铺 data+total），形成「两套分页结构」。
    // 前端读错层级时不会报错、只表现为列表恒空，属于难排查的静默缺陷。
    // 2026-09-10 已删除重复实现，统一走父类，保证全项目只有一套结构。

    /**
     * 获取当前管理员用户
     * 使用与 AdminMiddleware 相同的方式解析 token
     */
    protected function getAdminUser()
    {
        // 优先从请求的用户解析器获取（由 AdminMiddleware 设置）
        $request = request();
        $user = $request->user();
        
        if ($user && ($user instanceof Admin || $user->getTable() === 'admins')) {
            return $user;
        }
        
        // 如果解析器没有，直接解析 token
        $token = $request->bearerToken();
        if ($token) {
            $accessToken = PersonalAccessToken::findToken($token);
            if ($accessToken) {
                $tokenable = $accessToken->tokenable;
                if ($tokenable instanceof Admin || $tokenable->getTable() === 'admins') {
                    return $tokenable;
                }
            }
        }
        
        return null;
    }

    /**
     * 获取当前管理员ID
     */
    protected function getAdminId(): ?int
    {
        $user = $this->getAdminUser();
        return $user ? $user->id : null;
    }
}
