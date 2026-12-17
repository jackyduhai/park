<?php

namespace App\Providers;

use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // 强制设置 SQLite 数据库路径为绝对路径（由部署环境自行指定）
        // $this->app['config']->set('database.connections.sqlite.database', '/absolute/path/to/backend/database/database.sqlite');
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        //
    }
}
