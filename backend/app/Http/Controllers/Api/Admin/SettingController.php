<?php

namespace App\Http\Controllers\Api\Admin;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class SettingController extends AdminBaseController
{
    /**
     * 获取关于我们内容
     */
    public function getAbout(): \Illuminate\Http\JsonResponse
    {
        try {
            $defaultData = [
                'app_name' => '智慧停车巡检系统',
                'version' => '1.0.0',
                'company' => '智慧停车巡检系统致力于提供高效的停车场管理解决方案，通过智能化手段提升停车场运营效率。',
                'contact' => '',
                'privacy' => '我们重视您的隐私保护。本应用收集的信息仅用于提供停车服务，不会向第三方分享您的个人信息。',
                'agreement' => '使用本应用即表示您同意我们的服务条款。请遵守停车场管理规定，文明停车。'
            ];

            // 尝试从存储中读取
            if (Storage::exists('settings/about.json')) {
                $content = Storage::get('settings/about.json');
                $data = json_decode($content, true);
                return $this->success(array_merge($defaultData, $data));
            }

            return $this->success($defaultData);
        } catch (\Exception $e) {
            \Log::error('获取关于我们内容失败: ' . $e->getMessage());
            return $this->error('获取失败', 500);
        }
    }

    /**
     * 保存关于我们内容
     */
    public function saveAbout(Request $request): \Illuminate\Http\JsonResponse
    {
        try {
            $validated = $request->validate([
                'app_name' => 'required|string|max:100',
                'version' => 'required|string|max:20',
                'company' => 'nullable|string',
                'contact' => 'nullable|string',
                'privacy' => 'nullable|string',
                'agreement' => 'nullable|string'
            ]);

            // 确保目录存在
            if (!Storage::exists('settings')) {
                Storage::makeDirectory('settings');
            }

            // 保存到文件
            Storage::put('settings/about.json', json_encode($validated, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

            return $this->success(['message' => '保存成功']);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return $this->error($e->validator->errors()->first(), 422);
        } catch (\Exception $e) {
            \Log::error('保存关于我们内容失败: ' . $e->getMessage());
            return $this->error('保存失败: ' . $e->getMessage(), 500);
        }
    }
}
