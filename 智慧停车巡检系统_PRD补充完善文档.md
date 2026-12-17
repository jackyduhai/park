# 智慧停车巡检系统 PRD 补充完善文档

> **文档说明**: 本文档基于现有PRD进行分析，汇总所有需要补充、完善和逻辑确认的内容，供产品评审和开发参考。
> 
> **生成时间**: 2026-04-14

---

## 一、文档概述部分补充

### 1.1 产品背景补充

#### 1.1.1 业务痛点
当前停车场管理存在以下核心问题：

1. **人工巡检效率低**：传统纸质记录方式，巡检员需要手写记录车牌号，平均每个车位耗时2-3分钟，易出错且难以追溯
2. **错停车辆难发现**：非租户占用停车位的情况难以及时发现，导致租户投诉和车位资源浪费
3. **到期管理混乱**：车位到期提醒不及时，续费流程不规范，影响客户体验和收入
4. **数据孤岛**：巡检数据分散，无法形成有效的数据分析支撑管理决策

#### 1.1.2 预期业务规模

| 指标 | 数值 | 说明 |
|------|------|------|
| 车位总数 | 500-1000个 | 一期覆盖范围 |
| 日均巡检量 | 800-1500次 | 按每个车位日均1-2次巡检计算 |
| 并发巡检员 | 10-20人 | 高峰期同时在线 |
| 车主用户数 | 300-500人 | 按车位租赁率60%-80%估算 |
| 管理后台用户 | 5-10人 | 管理员+客服人员 |

#### 1.1.3 项目里程碑

| 阶段 | 时间节点 | 交付内容 |
|------|----------|----------|
| 第一阶段 | 2026-05-15 | 巡检员端上线（P0功能） |
| 第二阶段 | 2026-05-30 | 管理后台上线（客户管理、巡检记录） |
| 第三阶段 | 2026-06-15 | 车主端上线 |
| 第四阶段 | 2026-06-30 | 数据统计、完整功能上线 |

---

## 二、用户角色权限矩阵（新增）

### 2.1 角色定义

| 角色 | 说明 | 数量 |
|------|------|------|
| 超级管理员 | 系统最高权限，可管理所有功能和数据 | 1-2人 |
| 普通管理员 | 日常运营管理，无系统配置权限 | 3-5人 |
| 巡检员 | 执行巡检任务，查看分配区域 | 10-20人 |
| 车主 | 租赁车位的客户，查看自己车辆信息 | 300-500人 |

### 2.2 权限矩阵表

| 功能模块 | 超级管理员 | 普通管理员 | 巡检员 | 车主 |
|----------|:----------:|:----------:|:------:|:----:|
| **客户管理** |
| 查看客户列表 | ✓ | ✓ | ✗ | ✗ |
| 新增/编辑客户 | ✓ | ✓ | ✗ | ✗ |
| 删除客户 | ✓ | ✗ | ✗ | ✗ |
| 导出客户数据 | ✓ | ✓ | ✗ | ✗ |
| **车位管理** |
| 查看所有车位 | ✓ | ✓ | ✗ | ✗ |
| 查看分配区域车位 | ✓ | ✓ | ✓ | ✗ |
| 新增/编辑车位 | ✓ | ✓ | ✗ | ✗ |
| 删除车位 | ✓ | ✗ | ✗ | ✗ |
| **巡检记录** |
| 查看所有记录 | ✓ | ✓ | ✗ | ✗ |
| 查看自己提交记录 | ✓ | ✓ | ✓ | ✗ |
| 提交巡检记录 | ✗ | ✗ | ✓ | ✗ |
| 导出巡检记录 | ✓ | ✓ | ✗ | ✗ |
| **巡检员管理** |
| 查看巡检员列表 | ✓ | ✓ | ✗ | ✗ |
| 新增/编辑巡检员 | ✓ | ✗ | ✗ | ✗ |
| 分配巡检区域 | ✓ | ✓ | ✗ | ✗ |
| **车主端功能** |
| 查看自己车辆 | ✗ | ✗ | ✗ | ✓ |
| 查看自己巡检记录 | ✗ | ✗ | ✗ | ✓ |
| 接收消息通知 | ✗ | ✗ | ✗ | ✓ |
| **系统配置** |
| 系统参数配置 | ✓ | ✗ | ✗ | ✗ |
| 数据备份/恢复 | ✓ | ✗ | ✗ | ✗ |
| 操作日志查看 | ✓ | ✓ | ✗ | ✗ |

### 2.3 数据权限规则

1. **巡检员数据隔离**：巡检员只能查看和操作自己负责的区域，不能查看其他区域的车位和巡检记录
2. **车主数据隔离**：车主只能查看自己绑定的车辆和对应车位的巡检记录，不能查看其他车主信息
3. **管理员数据范围**：普通管理员可以查看所有数据，但不能进行系统级配置（如删除车位、删除巡检员等）

---

## 三、核心业务规则细化

### 3.1 车位核心计算规则（细化版）

#### 3.1.1 已使用天数计算规则

**规则定义**：
- 已使用天数 = 租约开始日期至今，有巡检记录的**自然日**数量（去重）
- 同一天多次巡检同一车位，只计算为1天
- 租约开始日期前的巡检记录不计入已使用天数

**计算公式**：
```
剩余天数 = 签约总天数 - COUNT(DISTINCT DATE(inspect_time))
WHERE inspect_time >= lease_start_date
AND space_id = 当前车位
```

**示例**：
| 场景 | 租约开始 | 巡检记录 | 已使用天数 | 剩余天数 |
|------|----------|----------|------------|----------|
| 正常 | 2026-01-01 | 2026-01-01、2026-01-03、2026-01-03（2次） | 2天 | 签约天数-2 |
| 跨月 | 2026-01-15 | 2026-01-20、2026-02-01 | 2天 | 签约天数-2 |

#### 3.1.2 状态流转规则

```
正常(normal) → 即将到期(expiring): 剩余天数 ≤ 7天
正常(normal) → 已到期(expired): 剩余天数 ≤ 0
即将到期(expiring) → 已到期(expired): 剩余天数 ≤ 0
已到期(expired) → 正常(normal): 续租成功，重置剩余天数
```

### 3.2 错配判定规则（细化版）

#### 3.2.1 错配检测触发时机
- 每次巡检提交时自动触发错配检测
- 检测到车牌后，查询该车牌所属客户
- 判断当前车位是否在该客户的租赁车位列表中

#### 3.2.2 错配判定逻辑

```
IF 识别到车牌 THEN
    查询该车牌绑定的客户
    IF 客户存在 THEN
        查询该客户租赁的所有车位
        IF 当前车位在租赁列表中 THEN
            标记为正常
        ELSE
            标记为错配(mismatch)
            记录错配原因："车辆XXX停在非租赁车位"
        END IF
    ELSE
        标记为"未知车辆"
        记录错配原因："未登记车辆"
    END IF
ELSE
    标记为"未识别"
    记录错配原因："车牌识别失败"
END IF
```

#### 3.2.3 错配处理流程

| 场景 | 处理方式 | 通知机制 |
|------|----------|----------|
| 错配（非租户停车） | 标记错配，记录巡检信息 | 后台记录，管理员可查看 |
| 未知车辆 | 标记为"待确认"，支持人工录入 | 后台记录 |
| 未识别车牌 | 提示巡检员手动输入 | 无 |
| 临时车辆 | 标记为"临时车"，不计入错配 | 无 |

#### 3.2.4 临时车辆处理
- 支持巡检员标记为"临时车辆"
- 临时车辆不触发错配检测
- 临时车辆记录保存30天后自动清理

### 3.3 到期处理规则（细化版）

#### 3.3.1 到期提醒机制

| 提醒类型 | 触发条件 | 提醒时间 | 提醒方式 | 接收人 |
|----------|----------|----------|----------|--------|
| 即将到期提醒 | 剩余天数 ≤ 7天 | 每天上午9:00 | 微信模板消息 | 车主 |
| 到期提醒 | 剩余天数 = 0 | 当天 | 微信模板消息+短信 | 车主+管理员 |
| 缓冲期提醒 | 剩余天数 < 0 | 每天 | 微信模板消息 | 车主 |

#### 3.3.2 缓冲期处理规则

- **缓冲期定义**：剩余天数 ≤ 0 后的7天内
- **缓冲期内**：
  - 车主可以继续停车
  - 系统标记为"已到期"状态
  - 巡检员端显示红色警示
  - 管理后台高亮显示
- **缓冲期结束后**：
  - 车位状态变为"空闲(vacant)"
  - 租约状态变为"过期(expired)"
  - 不再接受该车辆的巡检记录

#### 3.3.3 续租流程

1. 车主联系管理员申请续租
2. 管理员在后台为客户办理续租
3. 续租成功后：
   - 更新space_leases表的total_days
   - 重置剩余天数计算
   - 发送续租成功通知给车主

### 3.4 照片存储规则（细化版）

#### 3.4.1 存储策略

| 阶段 | 存储时长 | 存储类型 | 访问方式 |
|------|----------|----------|----------|
| 热存储 | 0-1年 | 标准存储 | 直接访问 |
| 冷存储 | 1-2年 | 低频访问 | 24小时内恢复 |
| 归档存储 | 2年以上 | 归档存储 | 需申请恢复 |

#### 3.4.2 照片压缩策略

- **原始照片**：保存原图，用于OCR识别
- **压缩照片**：生成压缩版本（最大宽度1080px），用于列表展示
- **缩略图**：生成缩略图（200x200px），用于快速预览

#### 3.4.3 归档后查看机制

- 归档后的照片查看需要"解冻"操作
- 解冻时间：24小时内
- 解冻后保留7天可访问时间
- 支持管理员紧急解冻（2小时内）

#### 3.4.4 隐私合规

- 照片存储采用私有Bucket，不公开访问
- 访问照片需要临时签名URL（有效期15分钟）
- 照片不包含人脸等敏感信息（车牌已脱敏处理）
- 车主只能查看自己车辆的巡检照片

---

## 四、功能模块设计补充

### 4.1 巡检员端补充功能

#### 4.1.1 登录/登出流程

**登录流程**：
1. 输入手机号和密码
2. 后端验证身份和状态（active/resigned/suspended）
3. 返回JWT Token和巡检员信息
4. 缓存分配区域列表

**登出流程**：
1. 清除本地Token
2. 可选：调用后端使Token失效

#### 4.1.2 离线模式支持

- 网络异常时，巡检记录本地缓存
- 网络恢复后自动同步
- 支持查看已缓存的车位列表
- 离线状态下提交的记录标记为"待同步"

#### 4.1.3 拍照质量校验

- **模糊检测**：照片清晰度检测，模糊时提示重拍
- **光线检测**：光线过暗时提示开启闪光灯
- **车牌位置检测**：提示将车牌放在取景框内
- **文件大小限制**：单张照片不超过5MB

#### 4.1.4 OCR识别失败处理

- 识别失败时提示"识别失败，请手动输入"
- 弹出车牌输入键盘（支持新能源车牌）
- 手动输入的车牌标记为"人工录入"

#### 4.1.5 异常上报功能

巡检员可上报以下异常情况：
- 车位被占用（非停车状态）
- 车位设施损坏
- 其他异常情况

### 4.2 车主端补充功能

#### 4.2.1 车主注册/绑定流程

**首次登录**：
1. 微信授权获取手机号
2. 系统自动匹配车牌（通过手机号关联客户表）
3. 匹配成功：自动绑定车辆
4. 匹配失败：提示联系管理员绑定

#### 4.2.2 多车辆绑定

- 一个车主可绑定多辆车
- 每辆车对应一个或多个租赁车位
- 按车位分组展示巡检记录

#### 4.2.3 消息通知类型

| 通知类型 | 触发条件 | 内容示例 |
|----------|----------|----------|
| 到期提醒 | 剩余天数≤7天 | "您的车位C2003即将到期，剩余3天，请及时续费" |
| 错停提醒 | 车辆被标记错配 | "您的车辆辽A12345停在非租赁车位，请及时处理" |
| 巡检通知 | 每次巡检后 | "您的车辆于14:30完成巡检，状态正常" |
| 续费成功 | 续租完成后 | "续费成功，车位C2003有效期延长至2026-12-31" |

#### 4.2.4 历史记录查询限制

- 默认查询最近3个月记录
- 支持自定义时间范围（最长1年）
- 超过1年的记录需要申请查询

### 4.3 管理后台补充功能

#### 4.3.1 登录认证方案

- 支持账号密码登录
- 支持飞书扫码登录（可选）
- 登录后返回JWT Token
- Token有效期：8小时

#### 4.3.2 仪表盘/数据统计

**核心指标**：
- 今日巡检次数
- 错配车辆数量
- 即将到期车位数
- 已到期车位数
- 巡检员活跃度排行

**图表展示**：
- 近7天巡检趋势图
- 各区域巡检热力图
- 错配率趋势图

#### 4.3.3 操作日志审计

记录以下操作：
- 登录/登出
- 数据新增/修改/删除
- 导出操作
- 系统配置变更

日志字段：操作人、操作时间、操作类型、操作对象、变更前后值

#### 4.3.4 数据导入导出模板

**客户导入模板**：
| 姓名 | 手机号 | 车牌号 | 车位号 | 签约天数 | 开始日期 |

**车位导入模板**：
| 车位号 | 区域 | 位置描述 | 状态 |

#### 4.3.5 批量操作功能

- 批量导入客户
- 批量分配车位
- 批量续租
- 批量导出数据

---

## 五、数据模型索引设计（新增）

### 5.1 客户表 (customers)

```sql
-- 主键
PRIMARY KEY (customer_id)

-- 唯一索引
UNIQUE KEY uk_phone (phone)

-- 普通索引
KEY idx_name (name)
KEY idx_created_at (created_at)
```

### 5.2 车辆表 (vehicles)

```sql
-- 主键
PRIMARY KEY (vehicle_id)

-- 唯一索引
UNIQUE KEY uk_plate_number (plate_number)

-- 普通索引
KEY idx_customer_id (customer_id)
KEY idx_created_at (created_at)
```

### 5.3 车位表 (parking_spaces)

```sql
-- 主键
PRIMARY KEY (space_id)

-- 普通索引
KEY idx_area (area)
KEY idx_status (status)
KEY idx_created_at (created_at)
```

### 5.4 车位租赁表 (space_leases)

```sql
-- 主键
PRIMARY KEY (lease_id)

-- 普通索引
KEY idx_space_id (space_id)
KEY idx_customer_id (customer_id)
KEY idx_status (status)
KEY idx_lease_start_date (lease_start_date)
KEY idx_created_at (created_at)

-- 复合索引
KEY idx_space_status (space_id, status)
```

### 5.5 巡检记录表 (inspections)

```sql
-- 主键
PRIMARY KEY (inspection_id)

-- 普通索引
KEY idx_space_id (space_id)
KEY idx_plate_number (plate_number)
KEY idx_inspector_id (inspector_id)
KEY idx_inspect_time (inspect_time)
KEY idx_is_mismatch (is_mismatch)
KEY idx_photo_status (photo_status)
KEY idx_created_at (created_at)

-- 复合索引（高频查询场景）
KEY idx_space_time (space_id, inspect_time)
KEY idx_inspector_time (inspector_id, inspect_time)
KEY idx_plate_time (plate_number, inspect_time)
```

### 5.6 巡检员表 (inspectors)

```sql
-- 主键
PRIMARY KEY (inspector_id)

-- 唯一索引
UNIQUE KEY uk_phone (phone)

-- 普通索引
KEY idx_status (status)
KEY idx_created_at (created_at)
```

### 5.7 字段优化建议

| 字段 | 优化建议 |
|------|----------|
| inspections.inspect_time | 使用DATETIME类型，存储北京时间（东八区） |
| vehicles.plate_number | 增加格式校验规则，支持新能源车牌（8位） |
| 所有表 | 增加`deleted_at`字段支持软删除（可选） |
| 核心表 | 增加`updated_at`字段记录最后更新时间 |

---

## 六、接口规范定义（新增）

### 6.1 统一响应格式

```json
{
  "code": 200,
  "message": "success",
  "data": {},
  "timestamp": 1713091200000,
  "request_id": "req_xxx"
}
```

### 6.2 错误码定义

| 错误码 | 说明 | HTTP状态码 |
|--------|------|------------|
| 200 | 成功 | 200 |
| 400 | 请求参数错误 | 400 |
| 401 | 未授权/Token过期 | 401 |
| 403 | 权限不足 | 403 |
| 404 | 资源不存在 | 404 |
| 409 | 资源冲突 | 409 |
| 429 | 请求过于频繁 | 429 |
| 500 | 服务器内部错误 | 500 |

### 6.3 分页参数规范

```
GET /api/xxx?page=1&size=20
```

**响应格式**：
```json
{
  "code": 200,
  "message": "success",
  "data": {
    "list": [],
    "pagination": {
      "page": 1,
      "size": 20,
      "total": 100,
      "total_pages": 5
    }
  }
}
```

### 6.4 接口鉴权方案

- 使用JWT Token进行身份认证
- Token在Header中传递：`Authorization: Bearer <token>`
- Token有效期：8小时
- 刷新机制：支持Token刷新接口

### 6.5 新增接口清单

#### 6.5.1 文件上传接口

```
POST /api/upload/image
Content-Type: multipart/form-data

参数：
- file: 图片文件（jpg/png，最大5MB）
- type: 图片类型（inspection/avatar/other）

返回：
{
  "code": 200,
  "data": {
    "url": "临时访问URL",
    "key": "存储Key"
  }
}
```

#### 6.5.2 导出任务状态查询

```
GET /api/export/status?task_id=xxx

返回：
{
  "code": 200,
  "data": {
    "task_id": "xxx",
    "status": "pending/processing/completed/failed",
    "progress": 50,
    "download_url": "xxx",
    "expire_at": "2026-04-15T10:00:00Z"
  }
}
```

#### 6.5.3 系统配置接口

```
GET /api/config/enums

返回：
{
  "code": 200,
  "data": {
    "space_status": [
      {"value": "vacant", "label": "空闲"},
      {"value": "leased", "label": "已租"},
      {"value": "maintenance", "label": "维修中"},
      {"value": "disabled", "label": "停用"}
    ],
    "areas": ["A区", "B区", "C区"]
  }
}
```

#### 6.5.4 数据统计接口

```
GET /api/admin/statistics/dashboard

返回：
{
  "code": 200,
  "data": {
    "today_inspection_count": 150,
    "mismatch_count": 5,
    "expiring_count": 12,
    "expired_count": 3,
    "inspector_ranking": []
  }
}
```

---

## 七、非功能性需求补充

### 7.1 性能要求细化

| 指标 | 目标值 | 说明 |
|------|--------|------|
| OCR识别响应时间 | ≤ 2秒 | 从上传照片到返回识别结果 |
| 巡检记录提交 | ≤ 1秒 | 正常网络环境下 |
| 管理后台列表查询 | ≤ 500ms | 单表查询，数据量<10万 |
| 并发用户数 | 50人 | 同时在线巡检员+管理员 |
| QPS目标 | 100 | 每秒请求数 |
| 单次导出最大记录 | 10万条 | 超过时分批次导出 |

### 7.2 数据库优化建议

- 连接池配置：最小5，最大20
- 慢查询阈值：1秒
- 高频查询使用Redis缓存（TTL：5分钟）
- 照片元数据缓存（TTL：1小时）

### 7.3 安全要求补充

#### 7.3.1 密码安全（重要）

**建议升级**：将MD5加密升级为bcrypt加密

```javascript
// 密码加密（bcrypt）
const bcrypt = require('bcrypt');
const saltRounds = 10;

// 加密
const hashedPassword = await bcrypt.hash(password, saltRounds);

// 验证
const isValid = await bcrypt.compare(password, hashedPassword);
```

#### 7.3.2 接口限流策略

| 接口类型 | 限流规则 | 说明 |
|----------|----------|------|
| 登录接口 | 5次/分钟/IP | 防止暴力破解 |
| 普通API | 100次/分钟/用户 | 正常访问限制 |
| 导出接口 | 1次/分钟/用户 | 防止资源占用 |
| 上传接口 | 10次/分钟/用户 | 防止滥用 |

#### 7.3.3 其他安全措施

- **SQL注入防护**：使用参数化查询，禁止字符串拼接SQL
- **XSS防护**：对用户输入进行转义，使用Content Security Policy
- **敏感数据脱敏**：
  - 手机号：138****8888
  - 车牌号：辽A****45
  - 身份证号：110**********1234
- **操作审计**：记录所有敏感操作日志，保留180天

### 7.4 容灾备份方案

#### 7.4.1 数据库备份

| 备份类型 | 频率 | 保留时长 | 存储位置 |
|----------|------|----------|----------|
| 全量备份 | 每天凌晨2:00 | 30天 | 异地存储 |
| 增量备份 | 每4小时 | 7天 | 本地+异地 |
| 实时备份 | 持续 | - | 主从复制 |

#### 7.4.2 照片存储备份

- 对象存储多副本（3副本）
- 跨区域复制（可选）

#### 7.4.3 服务降级方案

- OCR服务故障时，降级为人工输入模式
- 数据库故障时，启用只读模式，暂停写入操作
- 核心功能（巡检提交）优先保障

---

## 八、关键问题确认清单

### 8.1 需要业务方确认的问题

| 序号 | 问题 | 建议方案 | 优先级 |
|------|------|----------|--------|
| 1 | 已使用天数计算方式 | 按有巡检记录的自然日计算，同一天多次去重 | P0 |
| 2 | 缓冲期内是否允许停车 | 允许停车，但标记"已到期"状态 | P1 |
| 3 | 到期提醒方式 | 微信模板消息+短信（到期时） | P1 |
| 4 | 临时车辆处理 | 支持标记为"临时车"，不触发错配 | P1 |
| 5 | 密码加密方案 | 建议从MD5升级到bcrypt | P1 |
| 6 | 巡检员数据权限 | 只能查看自己提交的记录 | P1 |
| 7 | 归档照片恢复时效 | 24小时内恢复 | P2 |
| 8 | 是否支持多停车场 | 一期暂不支持，预留扩展字段 | P2 |

### 8.2 技术方案确认

| 序号 | 技术方案 | 确认状态 |
|------|----------|----------|
| 1 | OCR：百度飞桨OCR离线部署 | 已确认 |
| 2 | 后端：Node.js + Express | 已确认 |
| 3 | 数据库：MySQL 8.0 | 已确认 |
| 4 | 前端：微信小程序原生 + Vue3 | 已确认 |
| 5 | 缓存：Redis | 待确认 |
| 6 | 对象存储：腾讯云COS/阿里云OSS | 待确认 |

---

## 九、业务流程图（建议绘制）

### 9.1 建议绘制的流程图

1. **核心巡检流程图**：从巡检员登录→选择区域→选择车位→拍照→OCR识别→提交记录的完整流程
2. **错配处理流程图**：错配检测→标记→通知→处理的流程
3. **到期处理流程图**：到期检测→提醒→缓冲期→释放的流程
4. **系统架构图**：前后端、数据库、OCR服务、对象存储的架构关系
5. **数据模型关系图**：各表之间的关系（ER图）

---

## 十、附录：SQL计算逻辑补充

### 10.1 客户列表查询（带分页）

```sql
-- 客户列表：按车位维度展开（带分页）
SELECT 
    c.customer_id,
    c.name as customer_name,
    c.phone,
    GROUP_CONCAT(DISTINCT v.plate_number) as vehicles,
    s.space_id,
    s.area,
    l.total_days,
    COUNT(DISTINCT DATE(i.inspect_time)) as used_days,
    (l.total_days - COUNT(DISTINCT DATE(i.inspect_time))) as remaining_days,
    CASE 
        WHEN (l.total_days - COUNT(DISTINCT DATE(i.inspect_time))) <= 0 THEN 'expired'
        WHEN (l.total_days - COUNT(DISTINCT DATE(i.inspect_time))) <= 7 THEN 'expiring'
        ELSE 'normal'
    END as space_status,
    MAX(i.inspect_time) as last_inspection_time
FROM customers c
JOIN space_leases l ON c.customer_id = l.customer_id
JOIN parking_spaces s ON l.space_id = s.space_id
LEFT JOIN vehicles v ON c.customer_id = v.customer_id
LEFT JOIN inspections i ON s.space_id = i.space_id 
    AND i.inspect_time >= l.lease_start_date
    AND DATE(i.inspect_time) <= DATE_ADD(l.lease_start_date, INTERVAL l.total_days DAY)
WHERE l.status = 'active'
GROUP BY c.customer_id, s.space_id, l.total_days, l.lease_start_date
ORDER BY 
    CASE 
        WHEN (l.total_days - COUNT(DISTINCT DATE(i.inspect_time))) <= 0 THEN 0
        WHEN (l.total_days - COUNT(DISTINCT DATE(i.inspect_time))) <= 7 THEN 1
        ELSE 2
    END,
    c.name, s.space_id
LIMIT 20 OFFSET 0;
```

### 10.2 错配检测查询

```sql
-- 错配检测：查询某车牌的租赁车位
SELECT 
    v.plate_number,
    c.customer_id,
    c.name as customer_name,
    GROUP_CONCAT(DISTINCT s.space_id) as leased_spaces,
    CASE 
        WHEN COUNT(DISTINCT CASE WHEN s.space_id = ? THEN 1 END) = 0 THEN TRUE
        ELSE FALSE
    END as is_mismatch
FROM vehicles v
JOIN customers c ON v.customer_id = c.customer_id
JOIN space_leases l ON c.customer_id = l.customer_id AND l.status = 'active'
JOIN parking_spaces s ON l.space_id = s.space_id
WHERE v.plate_number = ?
GROUP BY v.plate_number, c.customer_id, c.name;
```

### 10.3 巡检统计查询

```sql
-- 按车位分组的巡检统计
SELECT 
    s.space_id,
    s.area,
    c.name as customer_name,
    COUNT(i.inspection_id) as total_count,
    SUM(CASE WHEN i.is_mismatch = TRUE THEN 1 ELSE 0 END) as mismatch_count,
    MAX(i.inspect_time) as last_inspection_time
FROM parking_spaces s
LEFT JOIN space_leases l ON s.space_id = l.space_id AND l.status = 'active'
LEFT JOIN customers c ON l.customer_id = c.customer_id
LEFT JOIN inspections i ON s.space_id = i.space_id
    AND i.inspect_time >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
GROUP BY s.space_id, s.area, c.name
ORDER BY s.area, s.space_id;
```

---

**文档结束**

如有任何问题或需要进一步细化，请联系产品团队。
