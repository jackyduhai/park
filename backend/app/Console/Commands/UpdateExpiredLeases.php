<?php

namespace App\Console\Commands;

use App\Models\SpaceLease;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

class UpdateExpiredLeases extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'leases:update-expired
                            {--dry-run : Preview only, no actual update}
                            {--space-id= : Specific space ID}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Auto update expired lease status to expired';

    /**
     * Execute the console command.
     */
    public function handle(): int
    {
        $isDryRun = $this->option('dry-run');
        $spaceId = $this->option('space-id');

        if ($isDryRun) {
            $this->warn('[DRY RUN] No actual updates');
            $this->newLine();
        }

        // 业务口径（全系统唯一）：按「使用额度」计费，签约 N 天额度用完即结束。
        // end_date 仅为合同参考截止日，不作为过期依据，
        // 因此这里不能用 whereDate('end_date', '<', today)，否则会与模型 isExpired() 口径冲突。
        $query = SpaceLease::where('status', 'active')
            ->where('total_days', '>', 0)
            // 额度用尽即过期；used_days 为 NULL 时按 0 处理，避免 NULL 比较导致漏判
            ->exhausted();

        if ($spaceId) {
            $query->coveringSpace($spaceId);
        }

        $expiredLeases = $query->get();

        if ($expiredLeases->isEmpty()) {
            $this->info('No expired leases found');
            return Command::SUCCESS;
        }

        $this->info("Found {$expiredLeases->count()} expired leases to update");
        $this->newLine();

        // Preview
        $rows = [];
        foreach ($expiredLeases as $lease) {
            $endDate = $lease->lease_start_date->copy()->addDays($lease->total_days);
            $rows[] = [
                $lease->lease_id,
                $lease->space_id,
                $lease->customer?->name ?? '-',
                $lease->lease_start_date->format('Y-m-d'),
                $endDate->format('Y-m-d'),
                $lease->total_days,
            ];
        }

        $this->table(
            ['Lease ID', 'Space', 'Customer', 'Start', 'End', 'Days'],
            $rows
        );

        if ($isDryRun) {
            $this->newLine();
            $this->info('Dry run: leases above will be marked expired');
            return Command::SUCCESS;
        }

        // Actual update
        $this->newLine();
        $this->info('Updating...');

        $updatedCount = 0;
        $failedCount = 0;

        foreach ($expiredLeases as $lease) {
            try {
                $oldStatus = $lease->status;
                $lease->status = 'expired';
                $lease->save();

                $updatedCount++;
                $this->info("OK {$lease->lease_id} ({$lease->space_id}) updated");

                Log::info('Lease auto marked as expired', [
                    'lease_id' => $lease->lease_id,
                    'space_id' => $lease->space_id,
                    'customer_id' => $lease->customer_id,
                    'old_status' => $oldStatus,
                ]);
            } catch (\Exception $e) {
                $failedCount++;
                $this->error("FAIL {$lease->lease_id}: {$e->getMessage()}");

                Log::error('Lease expire update failed', [
                    'lease_id' => $lease->lease_id,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        $this->newLine();
        $this->info('Done!');
        $this->table(
            ['Item', 'Count'],
            [
                ['Found', $expiredLeases->count()],
                ['Updated', $updatedCount],
                ['Failed', $failedCount],
            ]
        );

        return $failedCount > 0 ? Command::FAILURE : Command::SUCCESS;
    }
}
