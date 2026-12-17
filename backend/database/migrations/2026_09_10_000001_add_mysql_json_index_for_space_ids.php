<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * B-18 修复：为 space_leases.space_ids JSON 列建立可用的 MySQL 索引。
 *
 * 背景：2026_09_09_000001 用 $table->index('space_ids') 建索引，但 MySQL
 * 不支持直接对 JSON 列建普通索引，语句抛错后被该迁移内的 try/catch 吞掉，
 * 导致生产环境 whereJsonContains('space_ids', ...)（编译为 JSON_CONTAINS）
 * 始终全表扫描。巡检提交去重、租约冲突检测、车位占用判断均命中该列。
 *
 * 方案：MySQL 8.0.17+ 的多值索引（multi-valued index）可加速
 * JSON_CONTAINS / MEMBER OF。SQLite 测试环境无此概念，跳过
 * （旧迁移在 SQLite 上已建普通索引，仅作参考）。
 *
 * 与旧迁移不同：本迁移不再吞错——索引创建语句的真实失败会让迁移显式报错，
 * 仅对「MySQL 版本不支持多值索引」这一已知场景给出明确告警后跳过。
 */
return new class extends Migration
{
    private const INDEX_NAME = 'idx_space_leases_space_ids_mv';

    public function up(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            return;
        }

        $existing = collect(DB::select('SHOW INDEX FROM space_leases'))
            ->pluck('Key_name')
            ->map(fn ($name) => (string) $name);

        // 清理旧迁移可能留下的同名普通索引（正常情况下 MySQL 上从未建成）
        if ($existing->contains('space_leases_space_ids_index')) {
            DB::statement('ALTER TABLE space_leases DROP INDEX space_leases_space_ids_index');
        }

        if ($existing->contains(self::INDEX_NAME)) {
            return;
        }

        $serverVersion = (string) DB::connection()->getPdo()
            ->getAttribute(PDO::ATTR_SERVER_VERSION);

        if (version_compare($serverVersion, '8.0.17', '<')) {
            echo "警告：MySQL {$serverVersion} 不支持 JSON 多值索引（需 8.0.17+），"
                . 'space_ids 上的 whereJsonContains 查询将继续全表扫描，请升级 MySQL 后重新执行本迁移。' . PHP_EOL;

            return;
        }

        DB::statement(
            'CREATE INDEX ' . self::INDEX_NAME . ' ON space_leases ((CAST(space_ids AS CHAR(255) ARRAY)))'
        );
    }

    public function down(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            return;
        }

        $existing = collect(DB::select('SHOW INDEX FROM space_leases'))
            ->pluck('Key_name')
            ->map(fn ($name) => (string) $name);

        if ($existing->contains(self::INDEX_NAME)) {
            DB::statement('ALTER TABLE space_leases DROP INDEX ' . self::INDEX_NAME);
        }
    }
};
