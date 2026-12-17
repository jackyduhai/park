<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller as BaseController;
use Illuminate\Http\JsonResponse;
use OpenApi\Annotations as OA;

/**
 * @OA\Info(
 *     version="1.0.0",
 *     title="PARK 停车场管理系统 API",
 *     description="智慧停车场管理系统的 RESTful API 接口文档",
 *     @OA\Contact(
 *         email="admin@example.com",
 *         name="技术支持"
 *     ),
 *     @OA\License(
 *         name="MIT",
 *         url="https://opensource.org/licenses/MIT"
 *     )
 * )
 *
 * @OA\Server(
 *     url="/api",
 *     description="本地服务器"
 * )
 *
 * @OA\SecurityScheme(
 *     type="http",
 *     scheme="bearer",
 *     bearerFormat="JWT",
 *     securityScheme="bearerAuth",
 *     description="请输入 JWT Token，格式：Bearer {token}"
 * )
 *
 * @OA\Tag(
 *     name="认证",
 *     description="用户登录、登出、Token刷新等认证相关接口"
 * )
 *
 * @OA\Tag(
 *     name="车位",
 *     description="车位查询、管理相关接口"
 * )
 *
 * @OA\Tag(
 *     name="巡检",
 *     description="巡检记录相关接口"
 * )
 *
 * @OA\Tag(
 *     name="租赁",
 *     description="车位租赁管理相关接口"
 * )
 *
 * @OA\Tag(
 *     name="统计",
 *     description="数据统计、报表相关接口"
 * )
 *
 * @OA\Tag(
 *     name="管理后台",
 *     description="管理员专用接口"
 * )
 *
 * ===== 接口日期/时间格式约定（全项目强制）=====
 * 1. 日期一律 'YYYY-MM-DD'（例：2026-09-11），不要带时分秒、不要用 'YYYY/MM/DD'
 * 2. 时间一律 'YYYY-MM-DD HH:mm:ss'
 * 3. 前后端「今天」的口径统一为应用时区 Asia/Shanghai：
 *    - 后端校验用 after_or_equal:today（跟应用时区走）
 *    - 小程序端用 utils/date.js 的 startOfToday()（设备本地零点）
 *    - 后台管理端用 public/admin/js/date-utils.js 的 getLocalDateStr()
 *      （禁止再使用 toISOString().split('T')[0] 取日，那是 UTC 日，
 *        东八区 08:00 前会算成前一天）
 * 4. 列表类接口的日期筛选统一支持 start_date / end_date 区间参数，
 *    不传即「全部」，不要用空字符串表达「全部」（会退化成 ' 00:00:00' 查询）
 */
abstract class Controller extends BaseController
{
    /**
     * 成功响应
     */
    protected function success($data = null, string $message = 'success'): JsonResponse
    {
        return response()->json([
            'code' => 200,
            'message' => $message,
            'data' => $data,
        ]);
    }

    /**
     * 错误响应
     */
    protected function error(string $message = 'error', int $code = 400, $data = null): JsonResponse
    {
        return response()->json([
            'code' => $code,
            'message' => $message,
            'data' => $data,
        ], $code);
    }

    /**
     * 分页响应（全项目唯一实现）
     *
     * 统一结构：{ list: [...], pagination: { total, page, pageSize, totalPages } }
     *
     * 历史问题：本方法与 Api\Admin\AdminBaseController::paginate 曾各返回一套结构
     * （此处平铺 data/total，管理员端嵌套 list/pagination），前端极易读错层级，
     * 且读错时不会报错、只表现为列表恒空（静默取空）。
     * 2026-09-10 起统一为上面的单一结构，AdminBaseController 不再重写本方法。
     *
     * 小程序端读取请使用 utils/api.js 的 pickList(res) / pickTotal(res)，
     * 不要直接取 res.data —— 那正是当年踩坑的写法。
     */
    protected function paginate($items, $total, $page, $pageSize): JsonResponse
    {
        return $this->success([
            'list' => $items,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'pageSize' => $pageSize,
                'totalPages' => $pageSize > 0 ? ceil($total / $pageSize) : 0,
            ],
        ]);
    }
}
