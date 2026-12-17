<?php

namespace App\Http\Controllers\Api\Admin;

use App\Models\Customer;
use App\Models\LeaveRequest;
use App\Models\SpaceLease;
use App\Models\TemporaryRental;
use App\Services\OperationLogService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class LeaveRequestController extends AdminBaseController
{
    /**
     * 列表（管理员后台）
     */
    public function index(Request $request): JsonResponse
    {
        $q = LeaveRequest::with(['customer', 'space', 'lease'])
            ->orderBy('created_at', 'desc');

        if ($status = $request->input('status')) {
            $q->where('status', $status);
        }
        if ($customerId = $request->input('customer_id')) {
            $q->where('customer_id', $customerId);
        }
        // 按上报来源筛选：customer=车主自助 / inspector=巡检员上报 / system=系统识别
        if ($reporterType = $request->input('reporter_type')) {
            $q->where('reporter_type', $reporterType);
        }

        // 按申报起始日期区间筛选（与异常记录页的日期区间筛选能力对齐）
        $request->validate([
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
        ]);
        if ($request->filled('start_date')) {
            $q->where('start_date', '>=', $request->input('start_date'));
        }
        if ($request->filled('end_date')) {
            $q->where('start_date', '<=', $request->input('end_date'));
        }

        // 同 TemporaryRentalController：去掉硬编码 limit(200) 造成的"第 200 条后不可见"，
        // 同时保持数组返回以兼容现有前端。
        if ($request->filled('page')) {
            $page = max(1, (int) $request->input('page', 1));
            $pageSize = (int) $request->input('pageSize', 20);
            $total = (clone $q)->count();
            $paged = $q->skip(($page - 1) * $pageSize)->take($pageSize)->get();
            self::enrichLeaveRows($paged);

            return $this->paginate($paged, $total, $page, $pageSize);
        }

        $rows = $q->limit((int) $request->input('limit', 200))->get();
        self::enrichLeaveRows($rows);

        return $this->success($rows);
    }

    /**
     * 列表行补充展示字段（审批页优化）：
     *   - reporter_name：车主来源的发起人显示租户姓名（此前恒为 '-'）
     *   - reviewed_by_name：审批人姓名（此前只落 ID，前端无法展示）
     *   - rental_plates：已批准的授权车牌（来自生成的临时出租窗口）
     *   - lease_plates：租约登记车牌（审批弹窗的预填默认值——闲置窗口的白名单
     *     默认就是租户自己的车，管理员可增删）
     */
    private static function enrichLeaveRows($rows): void
    {
        $adminIds = $rows->pluck('reviewed_by')->filter()->unique()->values();
        $adminNames = $adminIds->isNotEmpty()
            ? \App\Models\Admin::whereIn('id', $adminIds)->pluck('username', 'id')
            : collect();
        $rentalIds = $rows->pluck('rental_id')->filter()->unique()->values();
        $rentals = $rentalIds->isNotEmpty()
            ? \App\Models\TemporaryRental::whereIn('rental_id', $rentalIds)->get()->keyBy('rental_id')
            : collect();

        $rows->each(function ($row) use ($adminNames, $rentals) {
            $row->reporter_type_text = $row->reporter_type_text;
            // 发起人：车主自助申报显示租户姓名（此前显示 '-'）
            if ($row->reporter_type === 'customer' && $row->customer) {
                $row->reporter_name = $row->customer->name ?: $row->customer->phone;
            }
            // 审批人姓名
            $row->reviewed_by_name = $row->reviewed_by ? ($adminNames[$row->reviewed_by] ?? null) : null;
            // 授权车牌：已批准 → 窗口车牌；待审批 → 租约车牌（作为审批预填参考）
            $row->rental_plates = $row->rental_id ? ($rentals[$row->rental_id]->plate_numbers ?? null) : null;
            $row->lease_plates = $row->lease?->plate_numbers;
        });
    }

    /**
     * 车牌归一化：与 TemporaryRental::coversSpace、InspectionController::normalizePlateNumber
     * 保持同一口径（去分隔符与空白后转大写），否则「辽A·12345」与「辽A12345」会被判成两个车牌。
     */
    private static function normalizePlate(string $plate): string
    {
        return strtoupper(preg_replace('/[\s\x{00B7}\x{30FB}\x{2022}\x{FF65}\-]/u', '', $plate));
    }

    /**
     * 审批：通过（自动生成临时出租窗口）
     *
     * B-13/B-14 修复：
     * - 状态校验移入事务内（lockForUpdate + 复检），并发双击不再产生孤儿临时出租
     * - 授权车牌改为必填：空车牌 = 白名单模式会让该车位授权期内任意车牌免检免扣费
     * - 增加重叠授权与过期申报检测
     */
    public function approve(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'review_note' => 'nullable|string|max:200',
            // 授权车牌语义（按产品确认）：仅用于登记**非登记车辆的临时使用人**免扣，
            // 允许为空（纯闲置登记）。登记车辆停放照常扣减，巡检端会收到闲置提醒。
            // coversSpace 已修复"空名单=任意车牌免检"后门，空名单安全。
            'plate_numbers' => 'nullable|array|max:10',
            'plate_numbers.*' => 'string|max:20',
            'temp_customer_name' => 'nullable|string|max:50',
            'temp_customer_phone' => 'nullable|string|max:20',
        ]);
        $validated['plate_numbers'] = $validated['plate_numbers'] ?? [];

        $adminId = (string) ($this->getAdminId() ?? '');

        try {
            $result = DB::transaction(function () use ($request, $id, $adminId, $validated) {
                // B-13: 锁定申报行后再校验状态，消除并发双击竞态
                $leave = LeaveRequest::where('request_id', $id)->lockForUpdate()->first();
                if (! $leave) {
                    throw new \Illuminate\Database\Eloquent\ModelNotFoundException();
                }
                if ($leave->status !== 'pending') {
                    throw new \RuntimeException('该申报已处理，请刷新列表');
                }

                // P3-6: 已过期的申报不再允许补批（防止为过去日期补建免检授权）
                if ($leave->end_date && $leave->end_date->lt(now('Asia/Shanghai')->startOfDay())) {
                    throw new \RuntimeException('该申报的闲置期已结束，无法审批');
                }

                // 授权车牌只豁免**非登记车辆**：把该车位的登记车牌填进来不但无效
                // （巡检端按「登记车牌优先」处理，停放照常扣减），还会给管理员
                //「该车本期已豁免」的错误印象，因此在入口直接拒绝并说明清楚。
                $plates = $validated['plate_numbers'] ?? [];
                if ($plates !== []) {
                    $lease = $leave->lease
                        ?: SpaceLease::where('status', 'active')->coveringSpace($leave->space_id)->first();
                    if ($lease) {
                        $registered = $lease->normalizedPlateNumbers();
                        $offending = array_values(array_filter(
                            $plates,
                            fn ($p) => in_array(self::normalizePlate((string) $p), $registered, true)
                        ));
                        if ($offending !== []) {
                            throw new \RuntimeException(
                                '授权车牌仅用于非登记车辆：'.implode('、', $offending)
                                .' 是该车位的登记车牌，停放照常扣减额度，请移除后再提交'
                            );
                        }
                    }
                }

                // P2-5: 同车位重叠授权检测
                // 并发补强：上面锁的是"申报行"，两条不同申报指向同一车位时仍会同时通过检测。
                // 这里再锁车位行，使同车位的授权创建串行化。
                \App\Models\ParkingSpace::where('space_id', $leave->space_id)
                    ->lockForUpdate()
                    ->first();

                $overlap = TemporaryRental::where('space_id', $leave->space_id)
                    ->where('status', 'active')
                    ->where('start_date', '<=', $leave->end_date)
                    ->where('end_date', '>=', $leave->start_date)
                    ->exists();
                if ($overlap) {
                    throw new \RuntimeException('该车位在所选时段内已存在生效中的临时出租授权');
                }

                $rental = TemporaryRental::create([
                    'rental_id' => \App\Support\Ids::make('TR'),
                    'space_id' => $leave->space_id,
                    'lease_id' => $leave->lease_id,
                    'start_date' => $leave->start_date,
                    'end_date' => $leave->end_date,
                    'plate_numbers' => $validated['plate_numbers'],
                    'temp_customer_name' => $validated['temp_customer_name'] ?? null,
                    'temp_customer_phone' => $validated['temp_customer_phone'] ?? null,
                    'status' => 'active',
                    'created_by' => $adminId,
                    'remark' => "由闲置申报 {$leave->request_id} 自动生成",
                ]);

                $leave->status = 'approved';
                $leave->reviewed_by = $adminId;
                $leave->reviewed_at = now('Asia/Shanghai');
                $leave->review_note = $validated['review_note'] ?? null;
                $leave->rental_id = $rental->rental_id;
                $leave->save();

                return ['leave' => $leave, 'rental' => $rental];
            });

            $leave = $result['leave'];
            $rental = $result['rental'];
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            // 注意：ModelNotFoundException 是 RuntimeException 的子类，必须先于其捕获，
            // 否则"申报不存在"永远落到 400 空消息分支
            return $this->error('申报记录不存在', 404);
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 400);
        } catch (\Throwable $e) {
            \Log::error('审批失败', ['error' => $e->getMessage()]);
            return $this->error('审批失败，请稍后重试', 500);
        }

        OperationLogService::logUpdate('leave_request', $leave->request_id, ['status' => 'pending'], ['status' => 'approved', 'rental_id' => $rental->rental_id], $request);

        return $this->success([
            'request_id' => $leave->request_id,
            'rental_id' => $rental->rental_id,
            'rental' => $rental,
        ], '审批通过，已生成临时出租窗口');
    }

    /**
     * 审批：驳回（B-13: 状态校验移入事务内，CAS 化）
     */
    public function reject(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'review_note' => 'required|string|max:200',
        ]);

        try {
            $leave = DB::transaction(function () use ($request, $id, $validated) {
                $leave = LeaveRequest::where('request_id', $id)->lockForUpdate()->first();
                if (! $leave) {
                    throw new \Illuminate\Database\Eloquent\ModelNotFoundException();
                }
                if ($leave->status !== 'pending') {
                    throw new \RuntimeException('该申报已处理，请刷新列表');
                }

                $leave->status = 'rejected';
                $leave->reviewed_by = (string) ($this->getAdminId() ?? '');
                $leave->reviewed_at = now('Asia/Shanghai');
                $leave->review_note = $validated['review_note'];
                $leave->save();

                return $leave;
            });
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            // ModelNotFoundException 是 RuntimeException 子类，须先捕获（见 approve 注释）
            return $this->error('申报记录不存在', 404);
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), 400);
        } catch (\Throwable $e) {
            \Log::error('驳回失败', ['error' => $e->getMessage()]);
            return $this->error('驳回失败，请稍后重试', 500);
        }

        OperationLogService::logUpdate('leave_request', $leave->request_id, ['status' => 'pending'], ['status' => 'rejected'], $request);

        return $this->success(null, '已驳回申报');
    }
}
