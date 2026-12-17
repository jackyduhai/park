<?php

namespace App\Console\Commands;

use App\Services\RemainingDaysCalculator;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

class UpdateRemainingDays extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'leases:update-remaining-days
                            {--lease-id= : 指定更新的租赁ID}
                            {--dry-run : 仅预览，不实际更新}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = '更新所有租赁的剩余天数';

    /**
     * 剩余天数计算器
     */
    protected RemainingDaysCalculator $calculator;

    public function __construct(RemainingDaysCalculator $calculator)
    {
        parent::__construct();
        $this->calculator = $calculator;
    }

    /**
     * Execute the console command.
     */
    public function handle(): int
    {
        $isDryRun = $this->option('dry-run');
        $specificLeaseId = $this->option('lease-id');

        if ($isDryRun) {
            $this->warn('【预览模式】不会实际更新数据');
            $this->newLine();
        }

        // 如果指定了租赁ID，只更新单个
        if ($specificLeaseId) {
            return $this->updateSingleLease($specificLeaseId, $isDryRun);
        }

        // 批量更新所有租赁
        return $this->updateAllLeases($isDryRun);
    }

    /**
     * 更新单个租赁
     */
    protected function updateSingleLease(string $leaseId, bool $isDryRun): int
    {
        $this->info("正在处理租赁: {$leaseId}");

        $lease = \App\Models\SpaceLease::find($leaseId);

        if (! $lease) {
            $this->error("未找到租赁记录: {$leaseId}");

            return Command::FAILURE;
        }

        // 显示当前统计信息
        $stats = $this->calculator->getLeaseStatistics($lease);

        $this->table(
            ['项目', '数值'],
            [
                ['租赁ID', $stats['lease_id']],
                ['总天数', $stats['total_days']],
                ['已使用天数', $stats['used_days']],
                ['剩余天数', $stats['remaining_days']],
                ['使用率', $stats['usage_rate'].'%'],
                ['开始日期', $stats['start_date']],
                ['预计结束日期', $stats['expected_end_date']],
                ['当前状态', $stats['status']],
            ]
        );

        if (! $isDryRun) {
            $success = $this->calculator->updateLeaseRemainingDays($lease);

            if ($success) {
                $this->info('更新成功');
                Log::info('手动更新租赁剩余天数成功', ['lease_id' => $leaseId]);

                return Command::SUCCESS;
            } else {
                $this->error('更新失败');
                Log::error('手动更新租赁剩余天数失败', ['lease_id' => $leaseId]);

                return Command::FAILURE;
            }
        }

        return Command::SUCCESS;
    }

    /**
     * 批量更新所有租赁
     */
    protected function updateAllLeases(bool $isDryRun): int
    {
        $this->info('开始批量更新租赁剩余天数...');
        $this->newLine();

        if ($isDryRun) {
            // 预览模式：显示即将更新的内容
            $leases = \App\Models\SpaceLease::whereIn('status', ['active', 'pending'])->get();

            $rows = [];
            foreach ($leases as $lease) {
                $stats = $this->calculator->getLeaseStatistics($lease);
                $rows[] = [
                    $stats['lease_id'],
                    $stats['total_days'],
                    $stats['used_days'],
                    $stats['remaining_days'],
                    $stats['status'],
                ];
            }

            $this->table(
                ['租赁ID', '总天数', '已使用', '剩余', '状态'],
                $rows
            );

            $this->info("共 {$leases->count()} 条记录将被处理");

            return Command::SUCCESS;
        }

        // 实际执行更新
        $startTime = microtime(true);
        $stats = $this->calculator->updateAllLeases();
        $duration = round(microtime(true) - $startTime, 2);

        $this->newLine();
        $this->info('更新完成！');
        $this->newLine();

        $this->table(
            ['统计项', '数值'],
            [
                ['总记录数', $stats['total']],
                ['更新成功', $stats['updated']],
                ['更新失败', $stats['failed']],
                ['新过期', $stats['expired']],
                ['执行时间', $duration.'秒'],
            ]
        );

        // 记录日志
        Log::info('定时任务：批量更新租赁剩余天数完成', array_merge($stats, [
            'duration' => $duration,
        ]));

        // 如果有失败记录，返回警告状态
        if ($stats['failed'] > 0) {
            $this->warn("警告：有 {$stats['failed']} 条记录更新失败");

            return Command::SUCCESS; // 仍然返回成功，因为大部分可能已更新
        }

        return Command::SUCCESS;
    }
}
