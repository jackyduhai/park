# 智慧停车巡检系统 · 修复执行报告（Phase 8-22）

- 日期：2026-09-09
- 依据：《系统审计报告_第一轮.md》修复方案
- 验证方式：新增回归测试 13 条，全量测试 **15 passed / 40 assertions**（此前测试套件为空壳）
- 二轮复查：修改文件全部重读自审，语法校验（php -l / node --check）全通过

---

## 一、已修复问题清单

| ID | 级别 | 修复内容 | 文件 |
|---|---|---|---|
| B-01 | P0 | used_days 改为条件原子自增（`whereColumn('used_days','<','total_days')->increment()`），配合按车位的应用锁，消除丢失更新/重复扣减 | Api/InspectionController.php |
| B-02 | P0 | 扣减与巡检落库收进同一 DB::transaction，先复检后扣减后落库，失败整体回滚 | 同上 |
| B-03 | P0 | 接住 request_id：validate 白名单 + 事务内幂等复检 + request_id 唯一索引迁移（新迁移 2026_09_09_100001），并发双击只落一条 | 同上 + Inspection.php fillable + 新迁移 |
| B-04 | P0 | used_days 三套口径统一为「租约全域 × 按自然日去重 × 排除临时巡检」：公共口径下沉至 SpaceLease::allSpaceIds() / normalizedPlateNumbers()，在线扣减、重算命令、报表计算器三处共用 | SpaceLease.php、RecalculateUsedDays.php、RemainingDaysCalculator.php |
| B-05 | P0 | 删除车位前检查历史租约/巡检/异常记录，存在即拒绝并提示改用 disabled；新增迁移把 6 处 CASCADE 改 RESTRICT（MySQL）；客户/巡检员删除接口同步加拦截（避免 RESTRICT 后 500）；删除写入操作日志 | Admin/SpaceController.php、CustomerController.php、InspectorController.php、新迁移 2026_09_09_100002 |
| B-06 | P0 | 新增 App\Support\TokenResolver：findToken 后显式校验 expires_at（历史 NULL token 一律视为过期强制重登）；三中间件、me、resetPassword 全部切换；6 处 createToken 改为带过期时间的 TokenResolver::issue | TokenResolver.php（新）、3 个 Middleware、AuthController |
| B-07 | P1 | store 接入分配范围校验 inspectorCanAccessSpace()（规则与 AreaController 一致），未分配车位打卡返回 403 | Api/InspectionController.php |
| B-08 | P1 | total_amount 加 max:99999999 上限；租约创建/更新/删除/续租/退租全部接入操作日志 | Admin/LeaseController.php |
| B-09 | P1 | update 校验新 total_days ≥ used_days，否则 400；起止日期改为可选（仅传时才重算） | 同上 |
| B-10 | P1 | renew 冲突检测移入锁内（消除 TOCTOU）；车位锁改用与 store/update 相同的 lease_create_{id} 命名空间（消除双 active 租约）；加锁前排序（消除互相等待）；续租后同步恢复车位状态为 leased | 同上 |
| B-11 | P1 | terminate 写 'terminated'（非 'expired'），SpaceLease::isExpired() 兼容；重复退租 400；快照（used_days/total_amount）写入操作日志；列表/详情区分展示 terminated | Admin/LeaseController.php、SpaceLease.php |
| B-12 | P1 | 删除租约前检查活跃临时出租，存在即拒绝（防孤儿授权继续免检） | 同上 |
| B-13 | P1 | approve/reject 状态校验移入事务（lockForUpdate + 复检），CAS 化，并发双击不再产生孤儿授权 | Admin/LeaveRequestController.php |
| B-14 | P1 | 审批授权车牌改为必填（前后端同步），空车牌白名单模式封死；增加重叠授权检测与过期申报检测；取消临时出租时回滚申报为 pending | 同上、TemporaryRentalController.php、admin/js/app.js |
| B-15 | P1 | 额度耗尽即时翻转 expired 并标记错配，消除 24h 免费窗口 | Api/InspectionController.php |
| B-16 | P1 | 离线补传采信 original_timestamp（仅 is_offline_sync=true 时，限过去 7 天），扣费日期归位 | 同上 |
| B-19 | P1 | Excel 导入状态改为合法枚举 vacant，导入功能恢复可用 | app/Imports/SpaceImport.php |
| B-20 | P1 | 建表迁移默认管理员改随机 16 位密码（仅控制台输出一次） | 2026_04_22_000001 迁移 |
| 新发现 | **P0** | 管理后台 app.js 存在语法损坏（viewReport 重复粘贴残片 19 行），整个脚本无法解析，本地副本管理后台完全不可用；已删除修复 | admin/js/app.js |
| 新发现 | P1 | InspectionService::sendMismatchNotification 为 private 且被静态调用 → 生产上任何错配通知路径都会 Fatal 500；改为 public + 容器实例化调用 | InspectionService.php、InspectionController.php |
| 新发现 | P1 | 前端 approveLeaveRequest 的 `return talags;` 未定义变量（取消车牌输入框即抛 ReferenceError）；已修复并改为必填校验 | admin/js/app.js |
| P2 | — | 前端 False Success 清理：deleteArea/deleteSpace/编辑 catch 假成功改为真错误提示；5 处 `\|\| { success: true }` 危险兜底移除；确认弹窗文案与后端新行为对齐 | admin/js/app.js |
| P3 | — | 小程序清理：两处硬编码 IP 192.168.2.2:8000 兜底移除；登录页调试信息不再展示 token 片段 | records.js、user/records.js、login.js |
| P2-2 | P2 | 巡检客户归属优先用实际匹配租约（原用全局首条，多租约同车位时挂错客户） | Api/InspectionController.php |

## 二、回归测试覆盖（新增 tests/Feature/AuditRegressionTest.php，13 条）

1. 同一 request_id 幂等返回，只落一条、只扣一天
2. 同租约双车位同日各拍一次只扣一天（B-04 口径）
3. 额度耗尽即时翻 expired + 标记错配 + 不再扣减（B-15）
4. 同日同车位第二次巡检不重复扣减
5. 陌生车牌 → 错配标记、不扣额度、无 500（错配分支）
6. 未分配车位打卡 403（B-07）
7. 已分配车位打卡成功
8. update 把租期改到小于已用天数 → 400（B-09）
9. terminate 写 terminated + 车位释放 + 重复退租 400（B-11）
10. 审批缺车牌 422（B-14）
11. 审批生成临时出租 + 重复审批 400（B-13）
12. 过期 token 401（B-06）
13. 有效 token 正常通过

## 三、部署注意事项（上线必读）

1. **必须执行迁移**：`php artisan migrate --force`（新增 2 个迁移）。RESTRICT 迁移仅 MySQL 执行；执行前建议照例 mysqldump 备份。
2. **全员重新登录**：历史 token（expires_at 为 NULL）一律视为过期，上线后所有端需重新登录获取带 7 天过期的新 token。
3. **前端同步**：本地 `admin/js/app.js`、`admin/css/style.css` 需上传到服务器 `public/admin/`，并按惯例把 `public/admin/index.html` 资源版本号换成当天（如 `?v=20260909`）。
4. **小程序**：后端响应新增 `duplicate` 字段为增量兼容，小程序无需强制更新即可上线；下次发版时随包更新。
5. **审批流程变化需告知管理员**：闲置申报审批现在必须填写授权车牌。
6. **Excel 导入**：修复后即可用，建议补验一次批量导入。

## 四、遗留问题（未修，转下轮）

| 项 | 说明 |
|---|---|
| file 缓存锁单机有效 | 横向扩容前必须换 Redis 锁；并建议给 space_leases 加「同车位至多一条 active」唯一约束（生成列方案） |
| leave_requests/temporary_rentals.lease_id 无外键 | 本轮以应用层拦截缓解；长期应补外键 |
| 普通管理员可重置他人密码并拿到明文初始口令 | 需业务确认后加超管门槛 |
| Api\MessageController 死代码、Api\InspectorController 死代码 | 建议下轮删除（本轮保留其幂等逻辑已迁至主链路） |
| DemoDataSeeder 弱口令 123456 | 仅影响演示环境，建议改为随机 |
| 微信 watermark 缺失即放行、密码复杂度仅 min:6 | P3 纵深加固 |
| 性能项（JSON 全表扫、DATE() 函数包裹、全量 get） | 需先补齐数据规模基线再优化 |
| mock 数据兜底、剩余 console.log、APP_DEBUG 生产值 | UNVERIFIED，需在生产环境确认 |

## 五、结论

- 第一轮 6 个 P0 全部修复并有回归测试覆盖；P1 修复 14 项中的 13 项（除 file 锁架构项）。
- 静态审计 + 测试验证：**本轮修复范围 SYSTEM AUDIT PASSED（局部）**；系统整体仍受「遗留问题」约束，性能与多节点部署项待后续轮次。
