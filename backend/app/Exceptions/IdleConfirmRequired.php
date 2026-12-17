<?php

namespace App\Exceptions;

/**
 * 闲置申报两段式巡检确认（按产品确认的兜底场景）：
 * 车位处于闲置申报窗口（pending/approved）且登记车辆实际停放时，
 * 巡检端首次提交返回 need_confirm，巡检员确认后携带 confirm_idle 重发才落库扣减。
 */
class IdleConfirmRequired extends \RuntimeException
{
    public string $idleUntil;

    public function __construct(string $idleUntil)
    {
        parent::__construct('该车位已申报闲置，登记车辆实际停放将正常扣减额度');
        $this->idleUntil = $idleUntil;
    }
}
