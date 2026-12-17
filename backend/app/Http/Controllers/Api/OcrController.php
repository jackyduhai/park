<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

class OcrController extends Controller
{
    /**
     * 车牌识别
     */
    public function recognize(Request $request): \Illuminate\Http\JsonResponse
    {
        $request->validate([
            'image' => 'required|image|mimes:jpeg,jpg,png,gif,webp|max:10240', // 最大10MB
        ]);

        \Log::info('[OCR] 开始车牌识别');

        // 保存上传的图片
        $path = $request->file('image')->store('ocr', 'public');
        $fullPath = Storage::disk('public')->path($path);
        $fileSize = filesize($fullPath);
        \Log::info('[OCR] 图片已保存', ['path' => $path, 'size' => $fileSize]);

        try {
            // P2-1: 调用百度OCR API，失败时最多重试1次（共2次），避免瞬时网络抖动导致直接500
            $result = $this->callBaiduOcrWithRetry($fullPath, 2);

            // 删除临时文件
            Storage::disk('public')->delete($path);

            if ($result['success']) {
                \Log::info('[OCR] 识别成功', ['plate' => $result['plate_number']]);
                return $this->success([
                    'plate_number' => $result['plate_number'],
                    'plate_number_formatted' => $this->formatPlateNumber($result['plate_number']),
                    'confidence' => $result['confidence'],
                ], '识别成功');
            } else {
                \Log::error('[OCR] 识别失败', ['message' => $result['message']]);
                // 返回明确错误码，前端可据此降级为手动录入
                return $this->error('识别失败: '.$result['message'].'（可点击"手动输入"跳过）', 400);
            }
        } catch (\Exception $e) {
            // 删除临时文件
            Storage::disk('public')->delete($path);
            \Log::error('[OCR] 识别异常', ['error' => $e->getMessage(), 'trace' => $e->getTraceAsString()]);
            return $this->error('识别服务异常: '.$e->getMessage().'（可点击"手动输入"跳过）', 500);
        }
    }

    /**
     * 带重试的OCR调用
     * @param int $attempts 最多尝试次数
     */
    private function callBaiduOcrWithRetry(string $imagePath, int $attempts = 2): array
    {
        $lastResult = ['success' => false, 'message' => '未知错误'];
        for ($i = 1; $i <= $attempts; $i++) {
            if ($i > 1) {
                \Log::info("[OCR] 第 {$i} 次重试");
                usleep(500000); // 重试前等待 0.5s，避免连续请求
            }
            $lastResult = $this->callBaiduOcr($imagePath);
            // 网络类错误（非业务识别失败）才值得重试
            if ($lastResult['success']) {
                return $lastResult;
            }
            $isNetworkError = str_contains($lastResult['message'], '网络请求失败')
                || str_contains($lastResult['message'], 'Connection')
                || str_contains($lastResult['message'], 'timeout');
            if (! $isNetworkError) {
                // 业务错误（如未识别到车牌、token无效）重试无意义，直接返回
                return $lastResult;
            }
        }
        return $lastResult;
    }

    /**
     * 调用百度OCR API
     */
    private function callBaiduOcr(string $imagePath): array
    {
        // 获取access_token
        \Log::info('[OCR] 开始获取百度Access Token');
        $accessToken = $this->getBaiduAccessToken();

        if (! $accessToken) {
            \Log::error('[OCR] 无法获取百度Access Token');
            return ['success' => false, 'message' => '无法获取访问令牌，请检查API配置'];
        }
        \Log::info('[OCR] 获取Access Token成功');

        // 读取图片并转base64
        $imageBase64 = base64_encode(file_get_contents($imagePath));
        $base64Length = strlen($imageBase64);
        \Log::info('[OCR] 图片转Base64完成', ['length' => $base64Length]);

        try {
            // 调用车牌识别API
            \Log::info('[OCR] 开始调用百度车牌识别API');
            
            // 开发环境禁用SSL验证（仅用于本地开发）
            $httpOptions = [
                'timeout' => 30,
            ];
            if (config('app.env') === 'local') {
                $httpOptions['verify'] = false;
            }
            
            $response = Http::withOptions($httpOptions)->asForm()->post(
                'https://aip.baidubce.com/rest/2.0/ocr/v1/license_plate',
                [
                    'access_token' => $accessToken,
                    'image' => $imageBase64,
                ]
            );

            $data = $response->json();
            // 安全：不记录完整响应（含图片数据），只记录错误码
            \Log::info('[OCR] 百度API调用完成', ['has_error' => isset($data['error_code']), 'has_result' => isset($data['words_result'])]);

            if (isset($data['error_code'])) {
                \Log::error('[OCR] 百度API返回错误', ['code' => $data['error_code'], 'msg' => $data['error_msg'] ?? '未知错误']);
                return ['success' => false, 'message' => $data['error_msg'] ?? '未知错误'];
            }

            if (isset($data['words_result'])) {
                $plateNumber = $data['words_result']['number'] ?? '';
                $confidence = $data['words_result']['probability'] ?? 0;

                \Log::info('[OCR] 识别到车牌', ['plate' => $plateNumber, 'confidence' => $confidence]);

                // 清理车牌号（去除空格和特殊字符）
                $plateNumber = $this->cleanPlateNumber($plateNumber);

                return [
                    'success' => true,
                    'plate_number' => $plateNumber,
                    'confidence' => $confidence,
                ];
            }

            \Log::warning('[OCR] 未识别到车牌', ['error_code' => $data['error_code'] ?? null]);
            return ['success' => false, 'message' => '未识别到车牌'];
        } catch (\Exception $e) {
            \Log::error('[OCR] 调用百度API异常', ['error' => $e->getMessage()]);
            return ['success' => false, 'message' => '网络请求失败: '.$e->getMessage()];
        }
    }

    /**
     * 获取百度API访问令牌
     */
    private function getBaiduAccessToken(): ?string
    {
        $apiKey = config('services.baidu.ocr.api_key');
        $secretKey = config('services.baidu.ocr.secret_key');

        \Log::info('[OCR] API配置检查', ['has_key' => !empty($apiKey), 'has_secret' => !empty($secretKey)]);

        if (! $apiKey || ! $secretKey) {
            \Log::error('[OCR] API Key或Secret Key未配置');
            return null;
        }

        try {
            // 开发环境禁用SSL验证（仅用于本地开发）
            $httpOptions = [
                'timeout' => 10,
            ];
            if (config('app.env') === 'local') {
                $httpOptions['verify'] = false;
            }

            $response = Http::withOptions($httpOptions)->asForm()->post(
                'https://aip.baidubce.com/oauth/2.0/token',
                [
                    'grant_type' => 'client_credentials',
                    'client_id' => $apiKey,
                    'client_secret' => $secretKey,
                ]
            );

            $data = $response->json();
            // 安全：不记录完整响应（含 access_token），只记录关键字段
            \Log::info('[OCR] Token获取结果', ['success' => isset($data['access_token'])]);

            if (isset($data['error'])) {
                \Log::error('[OCR] 获取Token失败', ['error' => $data['error'], 'desc' => $data['error_description'] ?? '']);
                return null;
            }

            return $data['access_token'] ?? null;
        } catch (\Exception $e) {
            \Log::error('[OCR] 获取Token异常', ['error' => $e->getMessage()]);
            return null;
        }
    }

    /**
     * 清理车牌号
     */
    private function cleanPlateNumber(string $plateNumber): string
    {
        // 去除空格、点等特殊字符
        $plateNumber = str_replace([' ', '·', '.', '-'], '', $plateNumber);

        // 转换为大写
        $plateNumber = strtoupper($plateNumber);

        return $plateNumber;
    }

    /**
     * 格式化车牌号显示
     */
    private function formatPlateNumber(?string $plateNumber): ?string
    {
        if (! $plateNumber || strlen($plateNumber) < 7) {
            return $plateNumber;
        }

        $province = mb_substr($plateNumber, 0, 1);
        $city = mb_substr($plateNumber, 1, 1);
        $number = mb_substr($plateNumber, 2);

        return "{$province} {$city} · {$number}";
    }
}
