<?php

namespace App\Console\Commands;

use App\Services\PhotoArchiveService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

class ArchiveOldPhotos extends Command
{
    /**
     * 命令名称和签名
     *
     * @var string
     */
    protected $signature = 'photos:archive
                            {--dry-run : 仅模拟运行，不实际执行归档操作}
                            {--days= : 覆盖默认的归档天数阈值}
                            {--force : 强制执行，忽略时间限制}';

    /**
     * 命令描述
     *
     * @var string
     */
    protected $description = '归档1年前的巡检照片到冷存储';

    /**
     * 照片归档服务
     */
    private PhotoArchiveService $archiveService;

    /**
     * 创建命令实例
     */
    public function __construct(PhotoArchiveService $archiveService)
    {
        parent::__construct();
        $this->archiveService = $archiveService;
    }

    /**
     * 执行命令
     */
    public function handle(): int
    {
        $this->info('========================================');
        $this->info('      照片归档任务开始执行');
        $this->info('========================================');

        $isDryRun = $this->option('dry-run');
        $force = $this->option('force');

        // 检查是否在允许的时段运行（可选的安全检查）
        if (!$force && !$this->isAllowedTime()) {
            $this->warn('当前不在建议的执行时间段（凌晨1:00-5:00），使用 --force 强制运行');
            Log::warning('照片归档任务在非建议时段被阻止运行');
            return self::FAILURE;
        }

        // 显示归档统计信息
        $this->info('');
        $this->info('当前归档统计:');
        $stats = $this->archiveService->getArchiveStatistics();
        $this->table(
            ['指标', '数值'],
            [
                ['归档阈值（天）', $stats['threshold_days']],
                ['截止日期', $stats['cutoff_date']],
                ['待归档数量', $stats['pending_archive']],
                ['已归档数量', $stats['archived']],
                ['活跃照片数量', $stats['active_photos']],
            ]
        );

        if ($isDryRun) {
            $this->warn('');
            $this->warn('【模拟模式】不会实际执行归档操作');
            $this->warn('');
            return self::SUCCESS;
        }

        // 确认执行
        if ($stats['pending_archive'] === 0) {
            $this->info('');
            $this->info('没有需要归档的照片');
            return self::SUCCESS;
        }

        if (!$force && !$this->confirm("确认归档 {$stats['pending_archive']} 张照片?")) {
            $this->info('操作已取消');
            return self::SUCCESS;
        }

        // 执行归档
        $this->info('');
        $this->info('开始归档...');
        $this->info('');

        $startTime = microtime(true);

        try {
            $result = $this->archiveService->archiveOldPhotos();

            $duration = round(microtime(true) - $startTime, 2);

            // 显示结果
            $this->info('');
            $this->info('========================================');
            $this->info('      归档任务执行完成');
            $this->info('========================================');
            $this->info('');

            $this->table(
                ['指标', '数值'],
                [
                    ['处理记录数', $result['processed']],
                    ['成功归档', $result['archived']],
                    ['跳过', $result['skipped']],
                    ['失败', $result['failed']],
                    ['耗时（秒）', $duration],
                ]
            );

            // 显示错误详情
            if (!empty($result['errors'])) {
                $this->error('');
                $this->error('错误详情:');
                foreach (array_slice($result['errors'], 0, 10) as $error) {
                    $this->error("  - {$error['inspection_id']}: {$error['error']}");
                }
                if (count($result['errors']) > 10) {
                    $this->error('  ... 还有 ' . (count($result['errors']) - 10) . ' 个错误');
                }
            }

            // 记录日志
            Log::info('照片归档命令执行完成', [
                'result' => $result,
                'duration' => $duration,
            ]);

            $this->info('');
            $this->info('归档任务完成！');

            return self::SUCCESS;

        } catch (\Exception $e) {
            $this->error('');
            $this->error('归档任务执行失败: ' . $e->getMessage());

            Log::error('照片归档命令执行失败', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return self::FAILURE;
        }
    }

    /**
     * 检查当前是否在允许的执行时段
     */
    private function isAllowedTime(): bool
    {
        $hour = now('Asia/Shanghai')->hour;
        // 允许在凌晨1点到5点之间执行
        return $hour >= 1 && $hour < 5;
    }
}
