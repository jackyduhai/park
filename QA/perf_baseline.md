# 性能基线（自动生成，请勿手改）

生成时间：2026-12-17 15:12:26

数据集：6 个区域 × 20 车位，60 条今日巡检。SQLite :memory: 下 ms 仅作横向参考。

| 端点 | HTTP | SQL 条数 | 响应字节 | 耗时(ms) |
|---|---:|---:|---:|---:|
| GET /api/areas（3 区） | 200 | 6 | 566 | 5.3 |
| GET /api/areas（6 区） | 200 | 6 | 1091 | 5.7 |
| GET /api/areas/A区/spaces | 200 | 7 | 2372 | 3.8 |
| GET /api/spaces/search?keyword=基线 | 200 | 6 | 2141 | 2.8 |
| GET /api/inspections | 200 | 6 | 6954 | 2.5 |
| GET /api/inspections/statistics | 200 | 4 | 102 | 1.9 |
| GET /api/leases/my | 200 | 6 | 7469 | 3.5 |
| GET /api/user/inspections?space_id=A区-001 | 200 | 8 | 1292 | 2.8 |
| GET /api/user/inspections/grouped?space_id=A区-001 | 200 | 4 | 336 | 2 |
| GET /api/messages | 200 | 5 | 131 | 2.2 |
| GET /api/messages/unread-count | 200 | 3 | 51 | 1 |
| GET /api/user/leases（无分页） | 200 | 4 | 1841 | 2.3 |
| GET /api/inspector/leave-requests/spaces（无分页，limit 300） | 200 | 4 | 785 | 2.3 |
| 车主首页旧模式：6 次单车位 grouped 请求 | 200 | 24 | 0 | 9.7 |
| 车主首页新模式：1 次批量 grouped（6 车位） | 200 | 4 | 414 | 1.7 |

## getExpiredLeases（全表加载证据）

- SQL 条数：1；返回租约：0 条；库内租约总量：6 条；耗时：0.2ms
- 判读：查询 1 条、命中 0 条（库内租约总量 6 条）。优化后为 SQL 层条件过滤，命中为 0 时不再把全表读进内存。
