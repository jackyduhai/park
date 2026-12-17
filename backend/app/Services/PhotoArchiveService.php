<?php

namespace App\Services;

use App\Models\Inspection;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Log;
use Carbon\Carbon;

class PhotoArchiveService
{
    /**
     * 归档阈值（天数）：超过此天数的数据将被归档
     */
    private int $archiveThresholdDays;

    /**
     * 归档存储磁盘
     */
    private string $archiveDisk;

    /**
     * 原始存储磁盘
     */
    private string $sourceDisk;

    public function __construct()
    {
        $this->archiveThresholdDays = config('archive.photo_threshold_days', 365);
        $this->archiveDisk = config('archive.storage_disk', 'local');
        $this->sourceDisk = config('filesystems.default', 'local');
    }

    /**
     * 归档旧照片
     * 将1年前的巡检照片移动到归档存储
     *
     * @return array 归档结果统计
     */
    public function archiveOldPhotos(): array
    {
        $stats = [
            'processed' => 0,
            'archived' => 0,
            'failed' => 0,
            'skipped' => 0,
            'errors' => [],
        ];

        // 计算归档截止日期
        $cutoffDate = Carbon::now()->subDays($this->archiveThresholdDays);

        Log::info('开始照片归档任务', [
            'cutoff_date' => $cutoffDate->toDateTimeString(),
            'threshold_days' => $this->archiveThresholdDays,
        ]);

        // 查询需要归档的巡检记录
        // 使用参数化查询防止SQL注入
        $query = Inspection::query()
            ->where('created_at', '<', $cutoffDate)
            ->whereNull('photo_archive_date')
            ->whereNotNull('photo_url')
            ->where('photo_status', 'active');

        $totalCount = $query->count();
        Log::info("找到 {$totalCount} 条需要归档的巡检记录");

        // 分批处理，避免内存溢出
        // 注意：本循环会更新 photo_archive_date（查询条件之一），
        // 必须用 chunkById（稳定主键游标），chunk() 按偏移翻页会漏行
        $query->chunkById(100, function ($inspections) use (&$stats) {
            foreach ($inspections as $inspection) {
                $stats['processed']++;

                try {
                    $result = $this->archiveInspectionPhoto($inspection);

                    if ($result['success']) {
                        $stats['archived']++;
                    } else {
                        $stats['skipped']++;
                    }
                } catch (\Exception $e) {
                    $stats['failed']++;
                    $stats['errors'][] = [
                        'inspection_id' => $inspection->inspection_id,
                        'error' => $e->getMessage(),
                    ];

                    Log::error('照片归档失败', [
                        'inspection_id' => $inspection->inspection_id,
                        'error' => $e->getMessage(),
                        'trace' => $e->getTraceAsString(),
                    ]);
                }
            }
        });

        Log::info('照片归档任务完成', $stats);

        return $stats;
    }

    /**
     * 归档单条巡检记录的照片
     *
     * @param Inspection $inspection
     * @return array
     */
    private function archiveInspectionPhoto(Inspection $inspection): array
    {
        $photoUrl = $inspection->photo_url;

        // 检查照片URL是否有效
        if (empty($photoUrl)) {
            return ['success' => false, 'message' => '照片URL为空'];
        }

        // 解析存储路径
        $sourcePath = $this->extractPathFromUrl($photoUrl);

        if (!$sourcePath) {
            return ['success' => false, 'message' => '无法解析照片路径'];
        }

        // 检查源文件是否存在
        if (!Storage::disk($this->sourceDisk)->exists($sourcePath)) {
            // 文件不存在（可能已被删除或迁移）。photo_status 是 ('active','archived') 枚举，
            // 写入 'file_not_found' 会抛 SQL 错误导致该记录永远留在待归档队列里反复重试，
            // 因此统一标记为 archived 并记录日志。
            Log::warning('照片归档：源文件不存在，按已归档处理', [
                'inspection_id' => $inspection->inspection_id,
                'photo_url' => $photoUrl,
            ]);
            $this->markAsArchived($inspection, null);
            return ['success' => false, 'message' => '源文件不存在'];
        }

        // 生成归档路径
        $archivePath = $this->generateArchivePath($sourcePath, $inspection);

        // 复制文件到归档存储
        $fileContent = Storage::disk($this->sourceDisk)->get($sourcePath);
        $stored = Storage::disk($this->archiveDisk)->put($archivePath, $fileContent);

        if (!$stored) {
            throw new \RuntimeException('无法存储归档文件');
        }

        // 验证归档文件
        if (!Storage::disk($this->archiveDisk)->exists($archivePath)) {
            throw new \RuntimeException('归档文件验证失败');
        }

        // 删除原始文件（可选，根据配置）
        if (config('archive.delete_after_archive', false)) {
            Storage::disk($this->sourceDisk)->delete($sourcePath);
        }

        // 更新记录状态
        $this->markAsArchived($inspection, $archivePath);

        return ['success' => true, 'archive_path' => $archivePath];
    }

    /**
     * 从URL中提取存储路径
     *
     * @param string $url
     * @return string|null
     */
    private function extractPathFromUrl(string $url): ?string
    {
        // 移除域名部分，获取相对路径
        $parsedUrl = parse_url($url);

        if (isset($parsedUrl['path'])) {
            $path = $parsedUrl['path'];

            // 移除 /storage/ 前缀
            if (str_starts_with($path, '/storage/')) {
                return substr($path, 9);
            }

            return ltrim($path, '/');
        }

        return null;
    }

    /**
     * 生成归档路径
     *
     * @param string $originalPath
     * @param Inspection $inspection
     * @return string
     */
    private function generateArchivePath(string $originalPath, Inspection $inspection): string
    {
        $date = $inspection->created_at->format('Y/m');
        $filename = basename($originalPath);

        return "archives/inspections/{$date}/{$inspection->inspection_id}_{$filename}";
    }

    /**
     * 标记记录为已归档
     *
     * @param Inspection $inspection
     * @param string|null $archivePath
     * @param string $status
     * @return void
     */
    private function markAsArchived(Inspection $inspection, ?string $archivePath): void
    {
        // photo_key 复用为归档路径存储，否则 delete_after_archive=true 时
        // 原文件被删、归档位置无从得知，照片将永久丢失
        $inspection->update([
            'photo_archive_date' => now(),
            'photo_status' => 'archived',
            'photo_key' => $archivePath,
        ]);
    }

    /**
     * 获取归档统计信息
     *
     * @return array
     */
    public function getArchiveStatistics(): array
    {
        $cutoffDate = Carbon::now()->subDays($this->archiveThresholdDays);

        return [
            'threshold_days' => $this->archiveThresholdDays,
            'cutoff_date' => $cutoffDate->toDateString(),
            'pending_archive' => Inspection::where('created_at', '<', $cutoffDate)
                ->whereNull('photo_archive_date')
                ->whereNotNull('photo_url')
                ->count(),
            'archived' => Inspection::whereNotNull('photo_archive_date')->count(),
            'active_photos' => Inspection::whereNull('photo_archive_date')
                ->whereNotNull('photo_url')
                ->count(),
        ];
    }

    /**
     * 恢复已归档的照片
     *
     * @param string $inspectionId
     * @return array
     */
    public function restorePhoto(string $inspectionId): array
    {
        $inspection = Inspection::find($inspectionId);

        if (!$inspection) {
            return ['success' => false, 'message' => '巡检记录不存在'];
        }

        if (is_null($inspection->photo_archive_date)) {
            return ['success' => false, 'message' => '照片未归档'];
        }

        $archivePath = $inspection->photo_key;

        if (empty($archivePath) || !Storage::disk($this->archiveDisk)->exists($archivePath)) {
            return ['success' => false, 'message' => '归档文件不存在，无法恢复'];
        }

        // 归档文件名格式：archives/inspections/{Y/m}/{inspection_id}_{filename}，
        // 恢复目标即原始巡检照片目录
        $filename = basename($archivePath);
        $originalName = str_starts_with($filename, $inspectionId.'_')
            ? substr($filename, strlen($inspectionId) + 1)
            : $filename;
        $restorePath = 'inspections/'.$originalName;

        $content = Storage::disk($this->archiveDisk)->get($archivePath);

        if (!Storage::disk($this->sourceDisk)->put($restorePath, $content)) {
            return ['success' => false, 'message' => '恢复照片写入失败'];
        }

        $inspection->update([
            'photo_status' => 'active',
            'photo_archive_date' => null,
            'photo_key' => $restorePath,
        ]);

        return ['success' => true, 'message' => '照片恢复成功', 'path' => $restorePath];
    }
}
