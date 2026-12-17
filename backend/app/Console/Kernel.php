<?php

namespace App\Console;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Console\Kernel as ConsoleKernel;

class Kernel extends ConsoleKernel
{
    /**
     * Define the application's command schedule.
     */
    protected function schedule(Schedule $schedule): void
    {
        // 每天凌晨1:00自动更新已过期的租赁合同状态
        $schedule->command('leases:update-expired')
            ->dailyAt('01:00')
            ->withoutOverlapping()
            ->onOneServer()
            ->appendOutputTo(storage_path('logs/schedule-update-expired-leases.log'));

        // 每天凌晨2:00更新所有租赁的剩余天数
        $schedule->command('leases:update-remaining-days')
            ->dailyAt('02:00')
            ->withoutOverlapping()
            ->onOneServer()
            ->appendOutputTo(storage_path('logs/schedule-update-remaining-days.log'));

        // 每天上午9:00发送到期提醒（只在剩余7天、3天、1天时发送）
        $schedule->command('reminders:send-expiry --specific-days=7,3,1')
            ->dailyAt('09:00')
            ->withoutOverlapping()
            ->onOneServer()
            ->appendOutputTo(storage_path('logs/schedule-send-expiry-reminders.log'));

        // 每天凌晨3:00执行照片归档任务
        $schedule->command('photos:archive --force')
            ->dailyAt('03:00')
            ->withoutOverlapping()
            ->onOneServer()
            ->appendOutputTo(storage_path('logs/schedule-archive-photos.log'));
    }

    /**
     * Register the commands for the application.
     */
    protected function commands(): void
    {
        $this->load(__DIR__.'/Commands');

        require base_path('routes/console.php');
    }
}
