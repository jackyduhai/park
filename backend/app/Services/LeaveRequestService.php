<?php

namespace App\Services;

use App\Models\LeaveRequest;
use App\Models\SpaceLease;
use Carbon\Carbon;
use Illuminate\Support\Str;

/**
 * 闲置申报服务。
 *
 * 统一承载申报单的创建与业务校验，供以下三个入口复用，避免逻辑漂移：
 *   1. 车主自助申报（Api\User\LeaveRequestController）
 *   2. 巡检员上报（Api\Inspector\LeaveRequestController）
 *   3. 系统自动识别（Console\Commands\DetectIdleSpaces）
 */
class LeaveRequestService
{
    /**
     * 上报来源字典
     */
    public const REPORTER_TYPES = ['customer', 'inspector', 'system'];

    /**
     * 提交一条闲置申报。
     *
     * @param array $payload 必填：space_id / start_date / end_date
     *                       选填：customer_id / reason / reporter_type / reporter_id / reporter_name / evidence
     * @return array{ok: bool, message: string, data: LeaveRequest|null}
     */
    public static function submit(array $payload): array
    {
        // 基础字段校验
        foreach (['space_id', 'start_date', 'end_date'] as $field) {
            if (empty($payload[$field])) {
                return self::fail("缺少必要参数：{$field}");
            }
        }

        $spaceId = (string) $payload['space_id'];
        $startDate = Carbon::parse($payload['start_date'])->startOfDay();
        $endDate = Carbon::parse($payload['end_date'])->startOfDay();

        if ($endDate->lt($startDate)) {
            return self::fail('结束日期不能早于开始日期');
        }

        $reporterType = $payload['reporter_type'] ?? 'customer';
        if (! in_array($reporterType, self::REPORTER_TYPES, true)) {
            return self::fail("未知的上报来源类型：{$reporterType}");
        }

        // 定位租约：车主自助限本人租约，其余来源按车位定位当前有效租约
        $lease = self::resolveActiveLease($spaceId, $payload['customer_id'] ?? null);
        if (! $lease) {
            return self::fail('该车位当前没有有效的租赁合约');
        }

        // 额度制口径校验（不用不扣减、时间顺延）：
        // end_date 只是合同参考截止日，不能作为申报窗口边界——租户中间长期未停时，
        // 剩余额度仍然有效、车位实质仍被其占用，闲置申报正是处置这种空置的正确手段。
        // 申报窗口的合理上界 = 今天 + 剩余额度（一天最多消耗 1 天额度），
        // 超出它时额度必然已耗尽、租约到期、车位归属将发生变化。
        $horizon = self::resolveQuotaHorizon($lease);
        if ($horizon && $endDate->gt($horizon)) {
            return self::fail('申报结束日期超出该租约剩余可用额度范围（可申报至 ' . $horizon->toDateString() . '），请调整后重新提交');
        }

        // 不可与已存在的未处理申报时间重叠
        $overlap = LeaveRequest::where('space_id', $spaceId)
            ->whereIn('status', ['pending', 'approved'])
            ->where('start_date', '<=', $endDate->toDateString())
            ->where('end_date', '>=', $startDate->toDateString())
            ->exists();
        if ($overlap) {
            return self::fail('该日期范围内已有未处理的闲置申报');
        }

        $request = LeaveRequest::create([
            'request_id' => \App\Support\Ids::make('LR'),
            'customer_id' => $lease->customer_id,
            'space_id' => $spaceId,
            'lease_id' => $lease->lease_id,
            'start_date' => $startDate->toDateString(),
            'end_date' => $endDate->toDateString(),
            'reason' => $payload['reason'] ?? null,
            'status' => 'pending',
            'reporter_type' => $reporterType,
            'reporter_id' => $payload['reporter_id'] ?? null,
            'reporter_name' => $payload['reporter_name'] ?? null,
            'evidence' => $payload['evidence'] ?? null,
        ]);

        return self::ok($request, '申报已提交，管理员审批后将自动生成临时出租窗口');
    }

    /**
     * 定位指定车位当前有效的租约。
     *
     * @param string $spaceId
     * @param string|null $customerId 传值则限定为该客户的租约（车主自助申报场景）
     */
    public static function resolveActiveLease(string $spaceId, ?string $customerId = null): ?SpaceLease
    {
        // BUG-017：统一口径，coveringSpace 覆盖主车位 + space_ids 附加车位
        $q = SpaceLease::where('status', 'active')
            ->coveringSpace($spaceId);

        if ($customerId) {
            $q->where('customer_id', $customerId);
        }

        return $q->orderByDesc('lease_start_date')->first();
    }

    /**
     * 解析租约闲置申报窗口的上界（额度制口径）。
     *
     * end_date 仅是合同参考日；只要剩余额度未用完（used_days < total_days），
     * 租约就持续有效。一天最多消耗 1 天额度，因此剩余额度最晚可用到
     * 「今天 + remaining_days」，闲置申报窗口不应超出该日期。
     * total_days <= 0（未设额度）的合约视为无上界，返回 null。
     *
     * @return Carbon|null
     */
    public static function resolveQuotaHorizon(SpaceLease $lease): ?Carbon
    {
        $total = (int) $lease->total_days;
        if ($total <= 0) {
            return null;
        }

        $remaining = max(0, $total - (int) ($lease->used_days ?? 0));

        return Carbon::today()->copy()->addDays($remaining);
    }

    /**
     * 解析租约的有效期起止。
     *
     * end_date 在 MySQL 下是生成列，SQLite 等环境可能为空，
     * 因此回退为 起始日期 + total_days 计算。
     *
     * @return array{0: Carbon|null, 1: Carbon|null}
     */
    public static function resolveLeaseRange(SpaceLease $lease): array
    {
        $start = $lease->lease_start_date ? Carbon::parse($lease->lease_start_date)->startOfDay() : null;

        $end = $lease->end_date ? Carbon::parse($lease->end_date)->startOfDay() : null;
        if (! $end && $start && $lease->total_days) {
            $end = $start->copy()->addDays((int) $lease->total_days);
        }

        return [$start, $end];
    }

    private static function ok(?LeaveRequest $request, string $message): array
    {
        return ['ok' => true, 'message' => $message, 'data' => $request];
    }

    private static function fail(string $message): array
    {
        return ['ok' => false, 'message' => $message, 'data' => null];
    }
}
