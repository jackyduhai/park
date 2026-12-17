<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * 管理员消息的「按人已读」记录表。
     *
     * 背景：admin_messages 的 is_read 是消息行上的单一状态位，公共消息（admin_id IS NULL）
     * 被所有管理员共享，任何一人标记已读都会影响其他人，导致：
     *   - 只按 admin_id 过滤时，公共消息永远标记不掉，未读角标归不了零；
     *   - 放开公共消息后，又变成一人已读、全员已读。
     *
     * 彻底方案：公共消息的已读状态下沉到本表，按 (admin_id, message_id) 记录；
     * 专属消息（admin_id 非空）继续沿用 admin_messages.is_read，避免无谓的写入放大。
     */
    public function up(): void
    {
        Schema::create('admin_message_reads', function (Blueprint $table) {
            $table->id();
            $table->string('admin_id', 64)->comment('管理员 ID（admins.id 的字符串形式）');
            $table->string('message_id', 64)->comment('消息 ID');
            $table->timestamp('read_at')->nullable()->comment('已读时间');

            $table->unique(['admin_id', 'message_id'], 'amr_admin_message_unique');
            $table->index('message_id', 'amr_message_id_index');
        });

        // 数据兼容：把「当前已被标记为已读的公共消息」回填给所有现存管理员，
        // 避免改造后这些消息对所有人重新变成未读（最小惊讶原则）。
        // 说明：公共消息没有 per-admin 历史，无法还原到底是谁读的，只能按全员已读处理。
        $adminIds = DB::table('admins')->pluck('id');
        if ($adminIds->isEmpty()) {
            return;
        }

        $readPublicMessageIds = DB::table('admin_messages')
            ->whereNull('admin_id')
            ->where('is_read', true)
            ->pluck('message_id');

        if ($readPublicMessageIds->isEmpty()) {
            return;
        }

        $now = now('Asia/Shanghai');
        $rows = [];
        foreach ($readPublicMessageIds as $messageId) {
            foreach ($adminIds as $adminId) {
                $rows[] = [
                    'admin_id' => (string) $adminId,
                    'message_id' => (string) $messageId,
                    'read_at' => $now,
                ];
            }
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('admin_message_reads')->insertOrIgnore($chunk);
        }
    }

    public function down(): void
    {
        // 回滚时把「全员都已读」的公共消息还原成 is_read=true，尽量保持视觉一致
        try {
            $allAdminCount = DB::table('admins')->count();
            if ($allAdminCount > 0) {
                $fullyReadMessageIds = DB::table('admin_message_reads')
                    ->select('message_id')
                    ->groupBy('message_id')
                    ->havingRaw('COUNT(DISTINCT admin_id) >= ?', [$allAdminCount])
                    ->pluck('message_id');

                if ($fullyReadMessageIds->isNotEmpty()) {
                    DB::table('admin_messages')
                        ->whereNull('admin_id')
                        ->whereIn('message_id', $fullyReadMessageIds)
                        ->update(['is_read' => true, 'read_at' => now('Asia/Shanghai')]);
                }
            }
        } catch (\Throwable $e) {
            // 回滚失败不应阻断 drop
        }

        Schema::dropIfExists('admin_message_reads');
    }
};
