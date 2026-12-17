<?php

namespace App\Services;

use App\Models\Inspection;
use App\Models\ParkingSpace;

class InspectionService
{
    /**
     * 发送错配通知
     * 修复：原为 private 且被 InspectionController 静态调用，
     * 任何触发错配通知的巡检都会 Fatal Error 500，改为 public
     */
    public function sendMismatchNotification(ParkingSpace $space, Inspection $inspection): void
    {
        // BUG-017：resolveActiveLease 覆盖主车位 + space_ids 附加车位，
        // 避免多车位租约的附加车位错配通知被静默跳过
        $customer = $space->resolveActiveLease()?->customer;

        if (! $customer) {
            return;
        }

        // 创建站内消息（message_id 由模型 creating 钩子自动生成）
        // ParkingSpace 无 space_no 字段（历史 bug：拼出"您租赁的车位 检测到…"），车位号即 space_id
        \App\Models\Message::create([
            'customer_id' => $customer->customer_id,
            'title' => '车位车辆错配提醒',
            'content' => "您租赁的车位 {$space->space_id} 检测到车辆错配情况：{$inspection->mismatch_reason}，请尽快处理。",
            'type' => 'mismatch',
            'is_read' => false,
        ]);

        // TODO: 发送微信模板消息
    }
}
