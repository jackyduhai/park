# 智慧停车巡检系统 产品需求文档（PRD）

> **文档版本**: v1.0  
> **编制日期**: 2026-04-14  
> **编制人**: 产品团队  
> **密级**: 内部文档

---

## 目录

1. [文档概述](#1-文档概述)
2. [产品背景与目标](#2-产品背景与目标)
3. [用户角色与权限](#3-用户角色与权限)
4. [核心业务规则](#4-核心业务规则)
5. [功能模块设计](#5-功能模块设计)
6. [数据模型设计](#6-数据模型设计)
7. [接口需求](#7-接口需求)
8. [非功能性需求](#8-非功能性需求)
9. [开发优先级](#9-开发优先级)
10. [附录](#10-附录)

---

## 1. 文档概述

### 1.1 文档目的

本文档旨在明确智慧停车巡检系统的业务需求、功能规格和技术要求，为开发团队提供清晰的产品定义和实现指导。

### 1.2 适用范围

本文档适用于产品经理、开发人员、测试人员、运维人员及相关业务方。

### 1.3 术语定义

| 术语 | 定义 |
|------|------|
| 巡检 | 巡检员对车位进行拍照并记录车牌信息的过程 |
| 错配 | 车辆停在非租赁车位的状态 |
| 剩余天数 | 车位租赁剩余的有效天数 |
| OCR | 光学字符识别，用于自动识别车牌号码 |

### 1.4 技术方案确认

| 模块 | 技术选型 | 说明 |
|------|----------|------|
| OCR识别 | 百度飞桨OCR | 离线部署，保障数据安全 |
| 后端服务 | PHP 8.1 + Laravel 10 | RESTful API，支持队列、缓存、ORM |
| 数据库 | MySQL 8.0 | 主从复制，保障高可用 |
| 缓存 | Redis | 高频数据缓存，Laravel Cache驱动 |
| 对象存储 | 腾讯云COS/阿里云OSS | 照片存储，Laravel Filesystem适配 |
| 消息队列 | Laravel Queue + Redis | 异步任务处理（导出、通知） |
| 巡检员端 | 微信小程序原生开发 | WXML + WXSS + JavaScript |
| 车主端 | 微信小程序原生开发 | WXML + WXSS + JavaScript |
| 管理后台 | Vue3 + Element Plus | PC Web端 |

#### 1.4.1 微信小程序前端技术栈说明

**技术选型：微信小程序原生开发**

微信小程序**不支持直接使用HTML+CSS**，而是使用微信自有的技术方案：

| 技术 | 说明 | 对应Web技术 |
|------|------|-------------|
| **WXML** | 微信小程序标记语言 | 类似HTML，但语法有差异 |
| **WXSS** | 微信小程序样式语言 | 类似CSS，支持rpx响应式单位 |
| **JavaScript** | 逻辑处理 | 标准JavaScript，支持ES6+ |

**为什么不使用HTML+CSS**：
- 微信小程序运行在微信客户端，使用独立的渲染引擎
- 为了性能和安全考虑，微信限制了HTML+CSS的直接使用
- WXML/WXSS是微信专门为小程序设计的，更轻量、更高效

**WXML与HTML的主要区别**：
```xml
<!-- HTML -->
<div class="container">
  <img src="photo.jpg" alt="照片">
  <span class="text">车牌号</span>
</div>

<!-- WXML -->
<view class="container">
  <image src="photo.jpg" mode="aspectFit"></image>
  <text class="text">车牌号</text>
</view>
```

**WXSS与CSS的主要区别**：
```css
/* CSS - 使用px单位 */
.container {
  width: 375px;
  font-size: 16px;
}

/* WXSS - 使用rpx单位（响应式） */
.container {
  width: 750rpx;  /* 全屏宽度 */
  font-size: 32rpx;  /* 约16px */
}
```

**组件库推荐（可选）**：
虽然使用原生开发，但可以引入第三方组件库提升开发效率：

| 组件库 | 说明 | 适用场景 |
|--------|------|----------|
| **Vant Weapp** | 有赞出品，组件丰富 | 推荐，适合本项目 |
| **WeUI** | 微信官方样式库 | 风格统一，但组件较少 |
| **iView Weapp** |  TalkingData出品 | 组件丰富，文档完善 |

**本项目建议**：
- 使用**微信小程序原生开发** + **Vant Weapp组件库**
- Vant Weapp提供的车牌号输入组件、键盘组件可快速实现需求
- 老年人友好设计需要自定义样式，原生开发更灵活

**车牌号输入组件实现参考（Vant Weapp）**：
```xml
<!-- 使用Vant的车牌号键盘 -->
<van-license-keyboard
  show="{{ showKeyboard }}"
  value="{{ plateNumber }}"
  bind:change="onPlateChange"
  bind:confirm="onPlateConfirm"
/>
```

**如果不使用原生开发的替代方案**：

| 方案 | 技术栈 | 优缺点 |
|------|--------|--------|
| **uni-app** | Vue3 + 编译到小程序 | 一套代码多端运行，但性能略低 |
| **Taro** | React/Vue + 编译到小程序 | 京东出品，生态丰富 |
| **kbone** | Vue/React + 适配层 | 微信官方，可部分使用Web技术 |

**推荐**：本项目使用**微信小程序原生开发**，原因：
1. 交互复杂（自定义车牌号键盘），原生开发更灵活
2. 性能要求高（老年人友好，响应要快）
3. 功能相对独立，不需要跨平台
4. 便于后期维护和迭代

### 1.5 PHP技术架构说明

#### 1.5.1 框架选择：Laravel 10

**选择理由**：
- **成熟的ORM**：Eloquent ORM简化数据库操作
- **内置认证**：Laravel Sanctum提供JWT Token认证
- **队列系统**：内置队列支持异步处理导出任务
- **缓存支持**：支持Redis、文件等多种缓存驱动
- **文件存储**：统一的Storage接口，支持本地/云存储
- **Artisan命令**：方便的数据迁移、定时任务管理

#### 1.5.2 核心组件

| 组件 | 用途 | 说明 |
|------|------|------|
| Laravel Sanctum | API认证 | JWT Token生成与验证 |
| Laravel Queue | 异步队列 | 导出任务、消息通知异步处理 |
| Laravel Cache | 数据缓存 | Redis缓存高频查询数据 |
| Laravel Storage | 文件存储 | 统一接口支持本地/COS/OSS |
| Eloquent ORM | 数据库操作 | 模型关联、查询构造器 |
| Laravel Migration | 数据库迁移 | 版本控制数据库结构 |
| Laravel Schedule | 定时任务 | 到期提醒、数据归档 |

#### 1.5.3 目录结构建议

```
app/
├── Http/
│   ├── Controllers/
│   │   ├── Api/                    # API控制器
│   │   │   ├── InspectorController.php
│   │   │   ├── UserController.php
│   │   │   └── AdminController.php
│   │   └── AuthController.php
│   ├── Middleware/
│   │   ├── JwtAuth.php             # JWT认证中间件
│   │   ├── RoleAuth.php            # 角色权限中间件
│   │   └── RateLimiter.php         # 接口限流中间件
│   └── Requests/                   # 表单请求验证
├── Models/                         # Eloquent模型
│   ├── Customer.php
│   ├── Vehicle.php
│   ├── ParkingSpace.php
│   ├── SpaceLease.php
│   ├── Inspection.php
│   └── Inspector.php
├── Services/                       # 业务逻辑层
│   ├── InspectionService.php
│   ├── MismatchDetector.php
│   ├── RemainingDaysCalculator.php
│   └── ExportService.php
├── Jobs/                           # 队列任务
│   ├── ExportInspections.php
│   └── SendNotification.php
└── Console/
    └── Commands/                   # Artisan命令
        ├── ArchivePhotos.php
        └── SendExpiryReminders.php

config/
├── app.php
├── database.php
├── cache.php
├── queue.php
└── filesystems.php

database/
├── migrations/                     # 数据库迁移文件
└── seeders/                        # 数据填充

routes/
├── api.php                         # API路由
└── console.php                     # 命令路由
```

#### 1.5.4 关键技术实现

**1. JWT认证（Laravel Sanctum）**

```php
<?php
// 登录生成Token
public function login(Request $request)
{
    $inspector = Inspector::where('phone', $request->phone)->first();
    
    if (!$inspector || !password_verify($request->password, $inspector->password_hash)) {
        return response()->json(['code' => 401, 'message' => '账号或密码错误']);
    }
    
    $token = $inspector->createToken('inspector-token')->plainTextToken;
    
    return response()->json([
        'code' => 200,
        'data' => [
            'token' => $token,
            'expires_in' => 28800,
            'inspector_info' => $inspector
        ]
    ]);
}
```

**2. 接口限流（Laravel RateLimiter）**

```php
<?php
// 在RouteServiceProvider中配置
RateLimiter::for('login', function (Request $request) {
    return Limit::perMinute(5)->by($request->ip());
});

RateLimiter::for('api', function (Request $request) {
    return Limit::perMinute(100)->by($request->user()?->id ?: $request->ip());
});

// 路由中使用
Route::post('/inspector/login', [AuthController::class, 'login'])
    ->middleware('throttle:login');
```

**3. 队列任务（导出数据）**

```php
<?php
// 创建队列任务
class ExportInspections implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;
    
    protected $filters;
    protected $adminId;
    
    public function handle()
    {
        $inspections = Inspection::filter($this->filters)->get();
        $filePath = $this->generateExcel($inspections);
        
        // 通知管理员
        ExportCompleted::dispatch($this->adminId, $filePath);
    }
}

// 分发任务
ExportInspections::dispatch($filters, auth()->id());
```

**4. 缓存使用**

```php
<?php
// 缓存区域列表
$areas = Cache::remember('inspector:' . $inspectorId . ':areas', 300, function () use ($inspector) {
    return $inspector->assigned_areas;
});

// 缓存车位状态
$spaceStatus = Cache::remember('space:' . $spaceId . ':status', 60, function () use ($spaceId) {
    return Inspection::where('space_id', $spaceId)
        ->whereDate('inspect_time', today())
        ->exists();
});
```

**5. 定时任务（到期提醒）**

```php
<?php
// app/Console/Commands/SendExpiryReminders.php
class SendExpiryReminders extends Command
{
    protected $signature = 'reminders:send';
    
    public function handle()
    {
        // 查询即将到期的车位
        $expiringLeases = SpaceLease::with('customer', 'space')
            ->where('status', 'active')
            ->get()
            ->filter(function ($lease) {
                return $lease->remaining_days <= 7 && $lease->remaining_days > 0;
            });
        
        foreach ($expiringLeases as $lease) {
            SendExpiryNotification::dispatch($lease);
        }
    }
}

// 注册定时任务（app/Console/Kernel.php）
protected function schedule(Schedule $schedule)
{
    $schedule->command('reminders:send')->dailyAt('09:00');
    $schedule->command('photos:archive')->dailyAt('02:00');
}
```

**6. Eloquent模型关联**

```php
<?php
// app/Models/Inspection.php
class Inspection extends Model
{
    protected $fillable = [
        'space_id', 'plate_number', 'inspector_id', 
        'photo_url', 'inspect_time', 'is_mismatch'
    ];
    
    // 关联车位
    public function space()
    {
        return $this->belongsTo(ParkingSpace::class, 'space_id', 'space_id');
    }
    
    // 关联巡检员
    public function inspector()
    {
        return $this->belongsTo(Inspector::class, 'inspector_id', 'inspector_id');
    }
    
    // 关联车辆
    public function vehicle()
    {
        return $this->belongsTo(Vehicle::class, 'plate_number', 'plate_number');
    }
}
```

---

## 2. 产品背景与目标

### 2.1 业务痛点

当前停车场管理存在以下核心问题：

1. **人工巡检效率低**：传统纸质记录方式，巡检员需要手写记录车牌号，平均每个车位耗时2-3分钟，易出错且难以追溯
2. **错配车辆难发现**：非租户占用停车位（错配）的情况难以及时发现，导致租户投诉和车位资源浪费
3. **到期管理混乱**：车位到期提醒不及时，续费流程不规范，影响客户体验和收入
4. **车主信息不透明**：车主无法随时查看自己的租赁详情（剩余天数、历史巡检记录等），需要频繁联系管理员查询，体验差

### 2.2 产品目标

1. **提升巡检效率**：通过OCR自动识别，将单车位巡检时间缩短至30秒以内
2. **实时错配发现**：自动检测并标记错停车辆，及时通知相关人员
3. **智能到期管理**：自动计算剩余天数，提前提醒续费，减少车位空置
4. **信息透明化**：车主可随时在微信小程序查看租赁详情、巡检记录，提升客户体验
5. **数据可视化**：提供数据统计和分析，支撑管理决策（为管理层提供决策依据）

### 2.3 预期业务规模

| 指标 | 数值 | 说明 |
|------|------|------|
| 车位总数 | 500-1000个 | 一期覆盖范围 |
| 日均巡检量 | 800-1500次 | 按每个车位日均1-2次巡检计算 |
| 并发巡检员 | 10-20人 | 高峰期同时在线 |
| 车主用户数 | 300-500人 | 按车位租赁率60%-80%估算 |
| 管理后台用户 | 5-10人 | 管理员+客服人员 |

### 2.4 项目里程碑

| 阶段 | 时间节点 | 交付内容 | 优先级 |
|------|----------|----------|--------|
| 第一阶段 | 2026-05-15 | 巡检员端上线（P0功能） | P0 |
| 第二阶段 | 2026-05-30 | 管理后台上线（客户管理、巡检记录） | P1 |
| 第三阶段 | 2026-06-15 | 车主端上线 | P2 |
| 第四阶段 | 2026-06-30 | 数据统计、完整功能上线 | P2 |

---

## 3. 用户角色与权限

### 3.1 角色定义

| 角色 | 说明 | 数量 | 主要职责 |
|------|------|------|----------|
| 超级管理员 | 系统最高权限 | 1-2人 | 系统配置、用户管理、数据备份 |
| 普通管理员 | 日常运营管理 | 3-5人 | 客户管理、车位管理、巡检记录查看 |
| 巡检员 | 执行巡检任务 | 10-20人 | 车位巡检、拍照上传、异常上报 |
| 车主 | 租赁车位的客户 | 300-500人 | 查看巡检记录、接收通知 |

### 3.2 权限矩阵表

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

### 3.3 数据权限规则

1. **巡检员数据隔离**：巡检员只能查看和操作自己负责的区域，不能查看其他区域的车位和巡检记录
2. **车主数据隔离**：车主只能查看自己绑定的车辆和对应车位的巡检记录，不能查看其他车主信息
3. **管理员数据范围**：普通管理员可以查看所有数据，但不能进行系统级配置（如删除车位、删除巡检员等）

---

## 4. 核心业务规则

### 4.1 车位核心计算规则

#### 4.1.1 核心公式

```
剩余天数 = 签约总天数 - 已使用天数

已使用天数 = COUNT(DISTINCT DATE(inspect_time))
WHERE inspect_time >= lease_start_date
AND space_id = 当前车位
```

#### 4.1.2 计算规则说明

- **已使用天数**：租约开始日期至今，有巡检记录的**自然日**数量（去重）
- **同一天多次巡检**：同一车位同一天多次巡检，只计算为1天
- **租约前巡检**：租约开始日期前的巡检记录不计入已使用天数
- **跨月/跨年**：按自然日计算，不受月份/年份影响

#### 4.1.3 计算示例

| 场景 | 租约开始 | 巡检记录 | 已使用天数 | 剩余天数 |
|------|----------|----------|------------|----------|
| 正常 | 2026-01-01 | 2026-01-01、2026-01-03（2次） | 2天 | 签约天数-2 |
| 跨月 | 2026-01-15 | 2026-01-20、2026-02-01 | 2天 | 签约天数-2 |

#### 4.1.4 状态流转规则

```
正常(normal) → 即将到期(expiring): 剩余天数 ≤ 7天
正常(normal) → 已到期(expired): 剩余天数 ≤ 0
即将到期(expiring) → 已到期(expired): 剩余天数 ≤ 0
已到期(expired) → 正常(normal): 续租成功，重置剩余天数
```

### 4.2 错配判定规则

#### 4.2.1 错配定义

错配是指车辆停在非其租赁的车位上的状态。

#### 4.2.2 错配检测流程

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

#### 4.2.3 错配处理机制

| 场景 | 处理方式 | 通知机制 | 后续处理 |
|------|----------|----------|----------|
| 错配（非租户停车） | 标记错配，记录巡检信息 | 后台记录，管理员可查看 | 管理员联系车主移车 |
| 未知车辆 | 标记为"待确认"，支持人工录入 | 后台记录 | 管理员核实车辆信息 |
| 未识别车牌 | 提示巡检员手动输入 | 无 | 人工录入后正常记录 |
| 临时车辆 | 标记为"临时车"，不计入错配 | 无 | 30天后自动清理 |

#### 4.2.4 临时车辆处理

- 支持巡检员标记为"临时车辆"
- 临时车辆不触发错配检测
- 临时车辆记录保存30天后自动清理

### 4.3 到期处理规则

#### 4.3.1 到期提醒机制

| 提醒类型 | 触发条件 | 提醒时间 | 提醒方式 | 接收人 |
|----------|----------|----------|----------|--------|
| 即将到期提醒 | 剩余天数 ≤ 7天 | 每天上午9:00 | 微信模板消息 | 车主 |
| 到期提醒 | 剩余天数 = 0 | 当天 | 微信模板消息+短信 | 车主+管理员 |
| 缓冲期提醒 | 剩余天数 < 0 | 每天 | 微信模板消息 | 车主 |

#### 4.3.2 缓冲期处理规则

- **缓冲期定义**：剩余天数 ≤ 0 后的7天内
- **缓冲期内处理**：
  - 车主可以继续停车
  - 系统标记为"已到期"状态
  - 巡检员端显示红色警示
  - 管理后台高亮显示
- **缓冲期结束后**：
  - 车位状态变为"空闲(vacant)"
  - 租约状态变为"过期(expired)"
  - 不再接受该车辆的巡检记录

#### 4.3.3 续租流程

1. 车主联系管理员申请续租
2. 管理员在后台为客户办理续租
3. 续租成功后：
   - 更新space_leases表的total_days
   - 重置剩余天数计算
   - 发送续租成功通知给车主

### 4.4 照片存储规则

#### 4.4.1 存储策略

| 阶段 | 存储时长 | 存储类型 | 访问方式 |
|------|----------|----------|----------|
| 热存储 | 0-1年 | 标准存储 | 直接访问 |
| 冷存储 | 1-2年 | 低频访问 | 24小时内恢复 |
| 归档存储 | 2年以上 | 归档存储 | 需申请恢复 |

#### 4.4.2 照片压缩策略

- **原始照片**：保存原图，用于OCR识别
- **压缩照片**：生成压缩版本（最大宽度1080px），用于列表展示
- **缩略图**：生成缩略图（200x200px），用于快速预览

#### 4.4.3 归档后查看机制

- 归档后的照片查看需要"解冻"操作
- 解冻时间：24小时内（普通）/ 2小时内（紧急）
- 解冻后保留7天可访问时间

#### 4.4.4 隐私合规

- 照片存储采用私有Bucket，不公开访问
- 访问照片需要临时签名URL（有效期15分钟）
- 车主只能查看自己车辆的巡检照片

---

## 5. 功能模块设计

### 5.1 巡检员微信小程序端（极简版）

#### 5.1.1 登录页

- 手机号输入框
- 密码输入框（支持显示/隐藏切换）
- 登录按钮
- 记住密码选项

**交互说明**：
- 登录成功后缓存Token和巡检员信息
- 登录失败提示具体原因（账号不存在/密码错误/账号已停用）

#### 5.1.2 首页：区域选择

- 显示巡检员姓名和工号
- 显示当前日期
- 区域列表（仅显示分配的区域）
- 每个区域显示车位总数和今日已巡检数

**交互说明**：
- 点击区域进入车位选择页
- 下拉刷新区域数据
- 网络异常时显示离线提示

#### 5.1.3 车位选择页

- 区域标题
- 车位网格展示（按车位号排序）
- 车位状态标识：
  - 绿色：已巡检今日
  - 灰色：未巡检
  - 红色：错配
  - 黄色：已到期
- 快速筛选：全部/未巡检/错配

**交互说明**：
- 点击车位进入拍照识别页
- 支持搜索车位号
- 上滑加载更多

#### 5.1.4 拍照识别页（核心页面）

- 相机取景框（带车牌位置引导框）
- 拍照按钮（大按钮，老年人友好）
- **手动录入按钮**（OCR失败或无法拍照时使用）
- 重拍按钮
- 确认按钮
- 车牌号显示/编辑区

**拍照流程**：
1. 点击拍照按钮拍摄照片
2. 系统进行OCR识别（显示加载中）
3. 识别成功：显示车牌号，可编辑
4. 识别失败：提示"识别失败，请手动输入"
5. 点击确认提交巡检记录

**质量校验**：
- 模糊检测：照片清晰度不足时提示重拍
- 光线检测：光线过暗时提示开启闪光灯
- 文件大小：单张照片不超过5MB

---

#### 5.1.5 手动录入车牌号页

**入口**：
- 拍照识别页点击"手动录入"按钮
- OCR识别失败时自动跳转

**录入界面设计**：

采用分模块录入方式，类似停车场收费系统交互：

```
┌─────────────────────────────────────┐
│         手动录入车牌号               │
├─────────────────────────────────────┤
│                                     │
│   省份    城市      车牌号码         │
│  ┌───┐   ┌───┐   ┌───────────┐     │
│  │ 辽 │   │ A │   │ 1 2 3 4 5 │     │
│  └───┘   └───┘   └───────────┘     │
│   点击    点击      点击输入         │
│                                     │
├─────────────────────────────────────┤
│         ┌─────────┐                 │
│         │  确认   │                 │
│         └─────────┘                 │
│                                     │
└─────────────────────────────────────┘
```

**录入规则**：

| 模块 | 说明 | 示例 |
|------|------|------|
| 省份 | 中国各省简称，下拉选择 | 辽、京、沪、粤等 |
| 城市 | 城市字母代码，下拉选择 | A、B、C等 |
| 车牌号码 | 数字+字母组合，键盘输入 | 12345、A1234等 |

**省份选择列表**：
```
京、津、冀、晋、蒙、辽、吉、黑、沪、苏、浙、皖、闽、赣、鲁、
豫、鄂、湘、粤、桂、琼、渝、川、贵、云、藏、陕、甘、青、宁、新
```

**城市字母选择**：
```
A、B、C、D、E、F、G、H、J、K、L、M、N、P、Q、R、S、T、U、V、W、X、Y、Z
```

**车牌号码输入规则**：
- 车牌号码：5-7位（数字+字母，不含I、O）
- 支持键盘类型切换：数字键盘/字母键盘
- 不区分普通车牌和新能源车牌，统一处理

**交互说明**：
1. 点击省份区域 → 弹出省份选择器（网格展示）
2. 点击城市区域 → 弹出字母选择器（网格展示）
3. 点击车牌号码区域 → 弹出自定义键盘（数字+字母）
4. 实时预览完整车牌格式：`辽 A · 12345`
5. 点击确认后返回拍照页，填充车牌号

**完整车牌格式显示**：
- 显示格式：`省份 城市 · 号码`
- 示例：`辽 A · 12345`、`京 A · D12345`、`沪 A · 123456`
- 中间点号（·）用于分隔，提高可读性

**数据验证**：
- 省份不能为空
- 城市不能为空
- 车牌号码长度5-7位
- 符合车牌号码规则（正则校验：数字+字母组合，不含I、O）

---

#### 5.1.6 我的记录页

- 日期筛选器
- 记录列表，每条显示：
  - 巡检时间
  - 车位号
  - 车牌号（按规范格式显示：`辽 A · 12345`）
  - 是否错配标识
  - 缩略图
- 点击可查看详情和大图

**数据权限**：
- 仅显示自己提交的巡检记录
- 默认显示最近7天记录
- 支持查询最近3个月记录

---

#### 5.1.7 异常上报功能

巡检员可上报以下异常情况：
- 车位被占用（非停车状态）
- 车位设施损坏
- 其他异常情况

**上报内容**：
- 异常类型选择
- 照片上传（可选）
- 文字描述

**上报流程**：
1. 点击"异常上报"按钮
2. 选择异常类型（车位被占用/设施损坏/其他）
3. 选择对应车位
4. 上传照片（可选）
5. 填写文字描述
6. 提交上报

**处理机制**：
- 上报后管理员后台实时收到通知
- 管理员可查看上报详情并处理
- 处理结果反馈给巡检员

---

#### 5.1.8 离线模式支持

- 网络异常时，巡检记录本地缓存
- 网络恢复后自动同步
- 支持查看已缓存的车位列表
- 离线状态下提交的记录标记为"待同步"

### 5.2 车主微信小程序端

#### 5.2.1 登录与自动关联

**首次登录流程**：
1. 微信授权获取手机号
2. 系统自动匹配车牌（通过手机号关联客户表）
3. 匹配成功：自动绑定车辆，进入首页
4. 匹配失败：提示"未找到绑定信息，请联系管理员"

#### 5.2.2 首页（我的租赁概览）

**页面布局**：

```
┌─────────────────────────────────────┐
│  头像    张三                       │
│         138****8888                 │
├─────────────────────────────────────┤
│         我的租赁                    │
├─────────────────────────────────────┤
│  ┌─────────────────────────────┐   │
│  │  车牌：辽 A · 12345         │   │
│  │  车位：C区 - C2003          │   │
│  │  状态：● 正常               │   │
│  │                             │   │
│  │  剩余天数：45天             │   │
│  │  到期日期：2026-06-30       │   │
│  │                             │   │
│  │  [查看详情]  [巡检记录]     │   │
│  └─────────────────────────────┘   │
│                                     │
│  ┌─────────────────────────────┐   │
│  │  车牌：辽 A · 67890         │   │
│  │  车位：D区 - D1001          │   │
│  │  状态：● 即将到期           │   │
│  │                             │   │
│  │  剩余天数：5天              │   │
│  │  到期日期：2026-04-19       │   │
│  │                             │   │
│  │  [查看详情]  [巡检记录]     │   │
│  └─────────────────────────────┘   │
└─────────────────────────────────────┘
```

**展示内容**：
- 车主姓名和手机号（脱敏显示）
- 车辆列表卡片（支持多车辆）
- 每张卡片显示：
  - 车牌号（格式化显示：`辽 A · 12345`）
  - 租赁车位号（区域+车位号）
  - 租赁状态（正常/即将到期/已到期）
  - 剩余天数（实时计算）
  - 到期日期
  - 操作按钮：查看详情、巡检记录

**状态标识颜色**：
| 状态 | 颜色 | 说明 |
|------|------|------|
| 正常 | 绿色 | 剩余天数 > 7天 |
| 即将到期 | 橙色 | 剩余天数 ≤ 7天且 > 0 |
| 已到期 | 红色 | 剩余天数 ≤ 0 |

---

#### 5.2.3 租赁详情页

**入口**：首页点击"查看详情"按钮

**展示内容**（按车位维度展示）：

```
┌─────────────────────────────────────┐
│  < 返回      租赁详情               │
├─────────────────────────────────────┤
│                                     │
│  车位信息（核心展示）               │
│  ┌─────────────────────────────┐   │
│  │                             │   │
│  │    C区 - C2003              │   │
│  │                             │   │
│  │    ● 正常                   │   │
│  │                             │   │
│  │    剩余 45 天               │   │
│  │                             │   │
│  └─────────────────────────────┘   │
│                                     │
│  租赁信息                           │
│  ┌─────────────────────────────┐   │
│  │  客户姓名：张三              │   │
│  │  绑定车牌：辽 A · 12345      │   │
│  │                             │   │
│  │  签约天数：365天             │   │
│  │  已使用天数：320天           │   │
│  │  剩余天数：45天              │   │
│  │                             │   │
│  │  开始日期：2025-05-15        │   │
│  │  到期日期：2026-05-15        │   │
│  └─────────────────────────────┘   │
│                                     │
│  本月巡检统计                       │
│  ┌─────────────────────────────┐   │
│  │  本月已巡检：12次            │   │
│  │  最近巡检：2026-04-14 14:30  │   │
│  │  巡检员：张三                │   │
│  └─────────────────────────────┘   │
│                                     │
│  快捷操作                           │
│  ┌─────────────────────────────┐   │
│  │  [查看本月巡检记录]          │   │
│  │  [查看历史巡检记录]          │   │
│  │  [联系管理员]                │   │
│  └─────────────────────────────┘   │
│                                     │
└─────────────────────────────────────┘
```

**核心数据**（按车位维度）：
- **车位号**（大字号突出显示，如：C区 - C2003）
- **租赁状态**（正常/即将到期/已到期）
- **剩余天数**（醒目展示）
- 客户信息（姓名、绑定车牌号）
- 租赁统计（签约天数、已使用天数、剩余天数）
- 时间信息（开始日期、到期日期）
- 本月巡检统计（次数、最近时间、巡检员）
- 快捷操作入口

**说明**：
- 一个车位可能绑定多个车牌（多辆车轮换停），但租赁关系是针对车位的
- 详情页以车位为核心，展示该车位的租赁信息和巡检记录
- 绑定的车牌号作为关联信息展示

---

#### 5.2.4 巡检记录查询

**入口**：
- 首页点击"巡检记录"按钮
- 租赁详情页点击"查看巡检记录"

**功能**：
- 按车位筛选（多车辆时）
- 月份筛选器（默认当月，支持历史月份）
- 巡检记录列表，每条显示：
  - 巡检日期时间
  - 车牌号
  - 巡检员姓名
  - 照片缩略图（点击放大查看）
- 月度统计：本月巡检次数、巡检覆盖率

**查询限制**：
- 默认查询最近3个月记录
- 支持自定义时间范围（最长1年）
- 超过1年的记录需要申请查询

**空状态提示**：
- 当月无巡检记录时显示："本月暂无巡检记录，请联系管理员"

#### 5.2.5 消息通知

**通知类型**：

| 通知类型 | 触发条件 | 内容示例 | 接收方式 |
|----------|----------|----------|----------|
| 到期提醒 | 剩余天数≤7天 | "您的车位C2003即将到期，剩余3天，请及时续费" | 微信模板消息 |
| 到期当天提醒 | 剩余天数=0 | "您的车位C2003已到期，请尽快续费" | 微信模板消息+短信 |
| 错停提醒 | 车辆被标记错配 | "您的车辆辽 A · 12345停在非租赁车位，请及时处理" | 微信模板消息 |
| 巡检通知 | 每次巡检后 | "您的车位C2003于14:30完成巡检，状态正常" | 微信模板消息（可选） |
| 续费成功 | 续租完成后 | "续费成功，车位C2003有效期延长至2026-12-31" | 微信模板消息 |

**通知设置**：
- 车主可在设置中开启/关闭巡检通知
- 到期提醒和错停提醒为强制通知，不可关闭

**通知历史**：
- 提供消息中心查看历史通知
- 支持按类型筛选
- 保留最近90天通知记录

### 5.3 管理后台（PC Web）

#### 5.3.1 登录页

- 支持账号密码登录
- 支持飞书扫码登录（可选）
- 登录后返回JWT Token（有效期8小时）

#### 5.3.2 仪表盘

**核心指标展示**：
- 今日巡检次数
- 错配车辆数量
- 即将到期车位数
- 已到期车位数
- 巡检员活跃度排行

**图表展示**：
- 近7天巡检趋势图
- 各区域巡检热力图
- 错配率趋势图

#### 5.3.3 客户信息管理（按车位展开）

**列表展示字段**：
- 客户姓名
- 手机号（脱敏）
- 车牌号
- 车位号
- 签约总天数
- 已使用天数
- 剩余天数
- 状态（正常/即将到期/已到期）

**筛选条件**：
- 客户姓名（模糊搜索）
- 手机号
- 车牌号
- 车位号（多选）
- 状态
- 剩余天数范围

**操作功能**：
- 新增客户
- 编辑客户信息
- 删除客户（仅超级管理员）
- 导出Excel
- 批量导入（通过模板）

#### 5.3.4 巡检信息管理（按车位分组）

**列表展示字段**：
- 巡检时间
- 车位号
- 区域
- 车牌号
- 客户姓名
- 巡检员
- 是否错配
- 照片状态

**筛选条件**：
- 时间范围
- 巡检员（多选）
- 区域（多选）
- 车位号（多选）
- 客户姓名
- 车牌号
- 是否错配
- 照片状态

**操作功能**：
- 查看详情
- 查看照片（支持归档照片恢复）
- 导出Excel
- 批量导出

#### 5.3.5 车位管理模块

**列表展示字段**：
- 车位号
- 区域
- 位置描述
- 状态（空闲/已租/维修中/停用）
- 当前租户
- 剩余天数

**操作功能**：
- 新增车位
- 编辑车位信息
- 删除车位（仅超级管理员）
- 批量导入（通过模板）

#### 5.3.6 巡检员管理模块

**列表展示字段**：
- 工号
- 姓名
- 手机号（脱敏）
- 状态（在职/离职/停用）
- 负责区域
- 今日巡检数
- 创建时间

**操作功能**：
- 新增巡检员
- 编辑巡检员信息
- 重置密码
- 分配巡检区域
- 删除巡检员（仅超级管理员）
- 查看巡检员工作统计

---

#### 5.3.7 异常上报管理

**功能说明**：
管理巡检员提交的异常上报，及时处理车位问题。

**列表展示字段**：
- 上报时间
- 巡检员
- 车位号
- 异常类型
- 处理状态（待处理/处理中/已解决）
- 处理人

**操作功能**：
- 查看上报详情（含照片、描述）
- 标记处理状态
- 填写处理备注
- 通知巡检员处理结果

**处理流程**：
1. 巡检员提交异常上报
2. 管理员收到通知（实时/定时汇总）
3. 管理员查看详情并处理
4. 标记处理状态并填写备注
5. 系统自动通知巡检员处理结果

---

#### 5.3.8 操作日志审计

**记录内容**：
- 登录/登出
- 数据新增/修改/删除
- 导出操作
- 系统配置变更

**日志字段**：
- 操作人
- 操作时间
- 操作类型
- 操作对象
- 变更前后值
- IP地址

**查询筛选**：
- 操作人
- 操作类型
- 时间范围
- 操作对象

#### 5.3.9 数据导入导出模板

**客户导入模板**：
| 姓名 | 手机号 | 车牌号 | 车位号 | 签约天数 | 开始日期 |

**车位导入模板**：
| 车位号 | 区域 | 位置描述 | 状态 |

**巡检员导入模板**：
| 工号 | 姓名 | 手机号 | 负责区域（多个用逗号分隔） |

**导入说明**：
- 支持Excel格式（.xlsx）
- 数据校验：必填字段、格式校验、重复校验
- 导入结果反馈：成功数、失败数、失败原因
- 大数据量导入使用异步队列处理

---

## 6. 数据模型设计

### 6.1 核心实体关系

```
客户(1) ───< 车辆(N)
  │
  │
  └──< 车位租赁(N) >─── 车位(1)
            │
            │
            └──< 巡检记录(N) >─── 巡检员(1)
```

### 6.2 数据表结构

#### 6.2.1 客户表 (customers)

| 字段 | 类型 | 说明 |
|------|------|------|
| customer_id | varchar(32) | 主键 |
| name | varchar(50) | 客户姓名 |
| phone | varchar(20) | 手机号（唯一） |
| created_at | datetime | 创建时间 |
| updated_at | datetime | 更新时间 |

**索引**：
```sql
PRIMARY KEY (customer_id)
UNIQUE KEY uk_phone (phone)
KEY idx_name (name)
KEY idx_created_at (created_at)
```

#### 6.2.2 车辆表 (vehicles)

| 字段 | 类型 | 说明 |
|------|------|------|
| vehicle_id | varchar(32) | 主键 |
| customer_id | varchar(32) | 外键，关联客户 |
| plate_number | varchar(20) | 车牌号（唯一），存储格式：辽A12345（不含分隔符） |
| color | varchar(20) | 车身颜色 |
| vehicle_type | varchar(20) | 车辆类型 |
| created_at | datetime | 创建时间 |
| updated_at | datetime | 更新时间 |

**索引**：
```sql
PRIMARY KEY (vehicle_id)
UNIQUE KEY uk_plate_number (plate_number)
KEY idx_customer_id (customer_id)
KEY idx_created_at (created_at)
```

#### 6.2.3 车位表 (parking_spaces)

| 字段 | 类型 | 说明 |
|------|------|------|
| space_id | varchar(20) | 主键，车位编号 |
| area | varchar(50) | 所属区域 |
| location_desc | varchar(200) | 位置描述 |
| status | enum | vacant/leased/maintenance/disabled |
| created_at | datetime | 创建时间 |
| updated_at | datetime | 更新时间 |

**索引**：
```sql
PRIMARY KEY (space_id)
KEY idx_area (area)
KEY idx_status (status)
KEY idx_created_at (created_at)
```

#### 6.2.4 车位租赁表 (space_leases)

| 字段 | 类型 | 说明 |
|------|------|------|
| lease_id | varchar(32) | 主键 |
| space_id | varchar(20) | 外键，车位号 |
| customer_id | varchar(32) | 外键，客户ID |
| total_days | int | 签约总天数 |
| lease_start_date | date | 租约开始日期 |
| status | enum | active/expired/terminated |
| created_at | datetime | 创建时间 |
| updated_at | datetime | 更新时间 |

**索引**：
```sql
PRIMARY KEY (lease_id)
KEY idx_space_id (space_id)
KEY idx_customer_id (customer_id)
KEY idx_status (status)
KEY idx_lease_start_date (lease_start_date)
KEY idx_created_at (created_at)
KEY idx_space_status (space_id, status)
```

#### 6.2.5 巡检记录表 (inspections)

| 字段 | 类型 | 说明 |
|------|------|------|
| inspection_id | varchar(32) | 主键 |
| space_id | varchar(20) | 巡检车位 |
| plate_number | varchar(20) | 车牌号 |
| vehicle_id | varchar(32) | 关联车辆ID（可选） |
| customer_id | varchar(32) | 关联客户ID（可选） |
| inspector_id | varchar(32) | 巡检员ID |
| inspector_name | varchar(50) | 巡检员姓名（冗余） |
| photo_url | varchar(500) | 照片URL |
| photo_key | varchar(200) | 照片存储Key |
| inspect_time | datetime | 巡检时间（北京时间） |
| is_mismatch | boolean | 是否错配 |
| mismatch_reason | varchar(200) | 错配原因 |
| is_temporary | boolean | 是否临时车辆 |
| photo_status | enum | active/archived |
| photo_archive_date | date | 照片归档日期 |
| sync_status | enum | synced/pending | 同步状态 |
| created_at | datetime | 创建时间 |

**索引**：
```sql
PRIMARY KEY (inspection_id)
KEY idx_space_id (space_id)
KEY idx_plate_number (plate_number)
KEY idx_inspector_id (inspector_id)
KEY idx_inspect_time (inspect_time)
KEY idx_is_mismatch (is_mismatch)
KEY idx_photo_status (photo_status)
KEY idx_created_at (created_at)
KEY idx_space_time (space_id, inspect_time)
KEY idx_inspector_time (inspector_id, inspect_time)
KEY idx_plate_time (plate_number, inspect_time)
```

#### 6.2.6 巡检员表 (inspectors)

| 字段 | 类型 | 说明 |
|------|------|------|
| inspector_id | varchar(32) | 主键，工号 |
| name | varchar(50) | 姓名 |
| phone | varchar(20) | 手机号（唯一） |
| password_hash | varchar(128) | bcrypt加密密码 |
| status | enum | active/resigned/suspended |
| assigned_areas | json | 负责区域数组 |
| last_login_at | datetime | 最后登录时间 |
| created_at | datetime | 创建时间 |
| updated_at | datetime | 更新时间 |

**索引**：
```sql
PRIMARY KEY (inspector_id)
UNIQUE KEY uk_phone (phone)
KEY idx_status (status)
KEY idx_created_at (created_at)
```

### 6.3 字段优化说明

| 字段 | 优化建议 |
|------|----------|
| inspections.inspect_time | 使用DATETIME类型，存储北京时间（东八区） |
| vehicles.plate_number | 存储格式：辽A12345（不含分隔符），显示时格式化为`辽 A · 12345` |
| inspectors.password | 使用bcrypt加密，而非MD5 |
| 所有表 | 增加updated_at字段记录最后更新时间 |

---

## 7. 接口需求

### 7.1 接口规范

#### 7.1.1 统一响应格式

```json
{
  "code": 200,
  "message": "success",
  "data": {},
  "timestamp": 1713091200000,
  "request_id": "req_xxx"
}
```

#### 7.1.2 错误码定义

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

#### 7.1.3 分页参数规范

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

#### 7.1.4 接口鉴权方案

- 使用JWT Token进行身份认证
- Token在Header中传递：`Authorization: Bearer <token>`
- Token有效期：8小时
- 刷新机制：支持Token刷新接口

### 7.2 巡检员端API

#### 7.2.1 登录

```
POST /api/inspector/login

参数：
{
  "phone": "13800138000",
  "password": "xxxxxx"
}

返回：
{
  "code": 200,
  "data": {
    "token": "jwt_token",
    "expires_in": 28800,
    "inspector_info": {
      "inspector_id": "I001",
      "name": "张三",
      "phone": "13800138000",
      "assigned_areas": ["A区", "B区"]
    }
  }
}
```

#### 7.2.2 获取区域列表

```
GET /api/inspector/areas

返回：
{
  "code": 200,
  "data": {
    "areas": [
      {
        "area": "A区",
        "total_spaces": 100,
        "inspected_today": 45
      }
    ]
  }
}
```

#### 7.2.3 获取车位列表

```
GET /api/inspector/spaces?area=A区&page=1&size=50

返回：
{
  "code": 200,
  "data": {
    "list": [
      {
        "space_id": "A001",
        "area": "A区",
        "status": "inspected",
        "last_inspect_time": "2026-04-14T10:30:00"
      }
    ],
    "pagination": {...}
  }
}
```

#### 7.2.4 提交巡检记录

```
POST /api/inspection/submit

参数：
{
  "space_id": "A001",
  "photo_base64": "base64_string",
  "plate_number": "辽A12345",
  "is_temporary": false,
  "inspect_time": "2026-04-14T10:30:00"
}

返回：
{
  "code": 200,
  "data": {
    "inspection_id": "INS001",
    "is_mismatch": false,
    "mismatch_msg": null,
    "photo_url": "https://xxx.jpg"
  }
}
```

#### 7.2.5 获取我的记录

```
GET /api/inspector/records?page=1&size=20&start_date=2026-04-01&end_date=2026-04-14

返回：
{
  "code": 200,
  "data": {
    "list": [
      {
        "inspection_id": "INS001",
        "inspect_time": "2026-04-14T10:30:00",
        "space_id": "A001",
        "plate_number": "辽A12345",
        "is_mismatch": false,
        "photo_url": "https://xxx.jpg"
      }
    ],
    "pagination": {...}
  }
}
```

#### 7.2.6 异常上报

```
POST /api/inspector/report

参数：
{
  "space_id": "A001",
  "type": "occupied", // occupied/damaged/other
  "description": "车位被杂物占用",
  "photo_base64": "base64_string"
}

返回：
{
  "code": 200,
  "data": {
    "report_id": "RPT001"
  }
}
```

### 7.3 车主端API

#### 7.3.1 登录

```
POST /api/user/login

参数：
{
  "wx_code": "wx_auth_code"
}

返回：
{
  "code": 200,
  "data": {
    "token": "jwt_token",
    "user_info": {
      "customer_id": "C001",
      "name": "李四",
      "phone": "138****8000"
    },
    "vehicles": [
      {
        "vehicle_id": "V001",
        "plate_number": "辽A12345",
        "spaces": [
          {
            "space_id": "C2003",
            "remaining_days": 15,
            "status": "normal"
          }
        ]
      }
    ]
  }
}
```

#### 7.3.2 获取巡检记录

```
GET /api/user/inspections?space_id=C2003&month=2026-04&page=1&size=20

返回：
{
  "code": 200,
  "data": {
    "space_id": "C2003",
    "monthly_count": 12,
    "records": [
      {
        "inspection_id": "INS001",
        "inspect_time": "2026-04-14T10:30:00",
        "plate_number": "辽A12345",
        "photo_url": "https://xxx.jpg",
        "inspector_name": "张三"
      }
    ],
    "pagination": {...}
  }
}
```

### 7.4 管理后台API

#### 7.4.1 管理员登录

```
POST /api/admin/login

参数：
{
  "username": "admin",
  "password": "xxxxxx"
}

返回：
{
  "code": 200,
  "data": {
    "token": "jwt_token",
    "admin_info": {
      "admin_id": "A001",
      "name": "管理员",
      "role": "super" // super/normal
    }
  }
}
```

#### 7.4.2 获取客户列表

```
GET /api/admin/customers?name=&phone=&plate_number=&space_ids=&status=&remaining_min=&remaining_max=&page=1&size=20

返回：
{
  "code": 200,
  "data": {
    "total": 100,
    "list": [
      {
        "customer_id": "C001",
        "name": "李四",
        "phone": "138****8000",
        "vehicles": "辽A12345,辽B67890",
        "space_id": "C2003",
        "total_days": 365,
        "used_days": 350,
        "remaining_days": 15,
        "status": "normal"
      }
    ],
    "pagination": {...}
  }
}
```

#### 7.4.3 获取巡检记录

```
GET /api/admin/inspections?time_start=&time_end=&inspector_ids=&area_ids=&space_ids=&customer_name=&plate_number=&is_mismatch=&photo_status=&page=1

返回：
{
  "code": 200,
  "data": {
    "total": 1000,
    "grouped_list": [
      {
        "space_id": "C2003",
        "area": "C区",
        "customer_name": "李四",
        "total_count": 30,
        "mismatch_count": 2,
        "records": [...]
      }
    ],
    "pagination": {...}
  }
}
```

#### 7.4.4 获取车位列表

```
GET /api/admin/spaces?space_id=&areas=&statuses=&customer_name=&customer_phone=&remaining_min=&remaining_max=&page=1

返回：
{
  "code": 200,
  "data": {
    "total": 500,
    "list": [...]
  }
}
```

#### 7.4.5 获取巡检员列表

```
GET /api/admin/inspectors?inspector_id=&name=&phone=&statuses=&assigned_areas=&page=1

返回：
{
  "code": 200,
  "data": {
    "total": 20,
    "list": [...]
  }
}
```

#### 7.4.6 数据统计仪表盘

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
    "inspector_ranking": [
      {"inspector_id": "I001", "name": "张三", "count": 45}
    ],
    "trend": [
      {"date": "2026-04-08", "count": 120},
      {"date": "2026-04-09", "count": 135}
    ]
  }
}
```

#### 7.4.7 导出数据

```
GET /api/admin/inspections/export?time_start=&time_end=&...

返回：
{
  "code": 200,
  "data": {
    "task_id": "EXP001",
    "status": "processing"
  }
}
```

#### 7.4.8 查询导出任务状态

```
GET /api/export/status?task_id=EXP001

返回：
{
  "code": 200,
  "data": {
    "task_id": "EXP001",
    "status": "completed", // pending/processing/completed/failed
    "progress": 100,
    "download_url": "https://xxx.xlsx",
    "expire_at": "2026-04-15T10:00:00Z"
  }
}
```

#### 7.4.9 获取系统配置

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

### 7.5 通用API

#### 7.5.1 文件上传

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

---

## 8. 非功能性需求

### 8.1 性能要求

| 指标 | 目标值 | 说明 |
|------|--------|------|
| OCR识别响应时间 | ≤ 2秒 | 从上传照片到返回识别结果 |
| 巡检记录提交 | ≤ 1秒 | 正常网络环境下 |
| 管理后台列表查询 | ≤ 500ms | 单表查询，数据量<10万 |
| 并发用户数 | 50人 | 同时在线巡检员+管理员 |
| QPS目标 | 100 | 每秒请求数 |
| 单次导出最大记录 | 10万条 | 超过时分批次导出 |

### 8.2 数据库优化

- 连接池配置：最小5，最大20
- 慢查询阈值：1秒
- 高频查询使用Redis缓存（TTL：5分钟）
- 照片元数据缓存（TTL：1小时）

### 8.3 安全要求

#### 8.3.1 密码安全

**使用password_hash加密**（PHP内置，推荐替代MD5）：

```php
<?php
// 加密（使用PASSWORD_BCRYPT算法）
$password = 'user_password';
$hashedPassword = password_hash($password, PASSWORD_BCRYPT, ['cost' => 10]);
// 结果示例：$2y$10$N9qo8uLOickgx2ZMRZoMy.MqrqQzBZN0UfGNEI3S1QvzS8N5VlKqW

// 验证
$isValid = password_verify($password, $hashedPassword);
// 返回：true 或 false
?>
```

#### 8.3.2 接口限流

| 接口类型 | 限流规则 | 说明 |
|----------|----------|------|
| 登录接口 | 5次/分钟/IP | 防止暴力破解 |
| 普通API | 100次/分钟/用户 | 正常访问限制 |
| 导出接口 | 1次/分钟/用户 | 防止资源占用 |
| 上传接口 | 10次/分钟/用户 | 防止滥用 |

#### 8.3.3 其他安全措施

- **SQL注入防护**：使用参数化查询，禁止字符串拼接SQL
- **XSS防护**：对用户输入进行转义，使用Content Security Policy
- **敏感数据脱敏**：
  - 手机号：138****8888
  - 车牌号：辽A****45
- **操作审计**：记录所有敏感操作日志，保留180天
- **全链路HTTPS**：所有接口强制HTTPS访问

### 8.4 容灾备份

#### 8.4.1 数据库备份

| 备份类型 | 频率 | 保留时长 | 存储位置 |
|----------|------|----------|----------|
| 全量备份 | 每天凌晨2:00 | 30天 | 异地存储 |
| 增量备份 | 每4小时 | 7天 | 本地+异地 |
| 实时备份 | 持续 | - | 主从复制 |

#### 8.4.2 照片存储备份

- 对象存储多副本（3副本）
- 跨区域复制（可选）

#### 8.4.3 服务降级

- OCR服务故障时，降级为人工输入模式
- 数据库故障时，启用只读模式，暂停写入操作
- 核心功能（巡检提交）优先保障

### 8.5 兼容性要求

- 微信基础库版本：≥ 2.19.0
- 支持iOS/Android微信小程序
- 管理后台支持Chrome/Firefox/Safari/Edge最新两个版本

### 8.6 巡检员端特殊要求（老年人友好）

- 字体大小：正文≥16px，按钮文字≥18px
- 按钮尺寸：点击区域≥48×48px
- 操作反馈：每个操作必须有Toast提示
- 页面层级：最多3层（首页→车位→拍照）
- 错误提示：网络失败时保留已填信息，提示"网络不好，请重试"

---

## 9. 开发优先级

| 优先级 | 模块 | 说明 |
|--------|------|------|
| **P0** | 巡检员极简端 | 核心业务流程，必须最先完成 |
| **P0** | 车位剩余天数计算 | 核心计费逻辑，影响所有端 |
| **P0** | 百度飞桨OCR集成 | 识别能力基础 |
| **P1** | 管理后台-客户管理 | 数据录入基础，含筛选导出 |
| **P1** | 管理后台-巡检记录 | 数据查看与导出，含筛选 |
| **P1** | 照片存储与归档 | 上传、存储、1年后归档逻辑 |
| **P2** | 车主端 | 查询功能，可稍晚上线 |
| **P2** | 管理后台-车位管理 | 基础CRUD |
| **P2** | 管理后台-巡检员管理 | 账号管理与权限 |
| **P3** | 数据统计图表 | 仪表盘、可视化 |

---

## 10. 附录

### 10.1 关键问题确认清单

| 序号 | 问题 | 确认方案 | 优先级 |
|------|------|----------|--------|
| 1 | 已使用天数计算方式 | 按有巡检记录的自然日计算，同一天多次去重 | P0 |
| 2 | 缓冲期内是否允许停车 | 允许停车，但标记"已到期"状态 | P1 |
| 3 | 到期提醒方式 | 微信模板消息+短信（到期时） | P1 |
| 4 | 临时车辆处理 | 支持标记为"临时车"，不触发错配 | P1 |
| 5 | 密码加密方案 | 从MD5升级到bcrypt | P1 |
| 6 | 巡检员数据权限 | 只能查看自己提交的记录 | P1 |
| 7 | 归档照片恢复时效 | 24小时内恢复 | P2 |
| 8 | 是否支持多停车场 | 一期暂不支持，预留扩展字段 | P2 |

### 10.2 SQL计算逻辑

#### 10.2.1 客户列表查询（带分页）

```sql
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

#### 10.2.2 错配检测查询

```sql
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

#### 10.2.3 巡检统计查询

```sql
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

### 10.3 业务流程图（建议绘制）

1. **核心巡检流程图**：巡检员登录→选择区域→选择车位→拍照→OCR识别→提交记录
2. **错配处理流程图**：错配检测→标记→通知→处理
3. **到期处理流程图**：到期检测→提醒→缓冲期→释放
4. **系统架构图**：前后端、数据库、OCR服务、对象存储关系
5. **数据模型关系图**：各表之间的关系（ER图）

---

**文档结束**

如有任何问题或需要进一步细化，请联系产品团队。
