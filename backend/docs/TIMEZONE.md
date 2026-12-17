# 时间处理规范

## 时区标准

系统统一使用**北京时间 (Asia/Shanghai, UTC+8)**。

## 核心原则

1. **存储**：数据库中存储的时间应该是北京时间
2. **显示**：前端显示的时间应该是北京时间
3. **统计**：所有统计数据按北京时间日期进行汇总

## 使用方法

### 后端 (PHP/Laravel)

#### 1. 获取当前时间（推荐）
```php
use App\Helpers\TimeHelper;

// 获取当前北京时间
$now = TimeHelper::now();

// 获取今日开始/结束时间
$todayStart = TimeHelper::todayStart();
$todayEnd = TimeHelper::todayEnd();
```

#### 2. 获取当前时间（直接）
```php
use Carbon\Carbon;

// 获取当前北京时间
$now = Carbon::now('Asia/Shanghai');

// 获取今日开始时间
$today = Carbon::now('Asia/Shanghai')->startOfDay();
```

#### 3. 数据库存储时间
```php
// 创建记录时
$record = Model::create([
    'created_at' => now('Asia/Shanghai'),
    // 或
    'created_at' => TimeHelper::now(),
]);
```

#### 4. 按日期查询
```php
use App\Helpers\TimeHelper;

// 查询今日数据
$todayStart = TimeHelper::todayStart();
$todayEnd = TimeHelper::todayEnd();

$count = Model::whereBetween('created_at', [$todayStart, $todayEnd])->count();
```

### 前端 (JavaScript)

#### 1. 格式化时间显示
```javascript
// 使用 formatDateTime 函数（已在 app.js 中定义）
const formatted = formatDateTime('2026-04-22 18:30:00');
// 输出: 2026-04-22 18:30:00
```

#### 2. 注意事项
- 后端返回的时间已经是北京时间，直接显示即可
- 不要在前端进行时区转换

## 配置文件

### config/app.php
```php
'timezone' => 'Asia/Shanghai',
```

### 数据库配置
确保数据库连接使用正确的时区：
```php
// config/database.php 中的 mysql 配置
'timezone'  => '+08:00',
```

## 常见错误

### ❌ 错误示例
```php
// 不要这样使用 - 会返回 UTC 时间
$now = now();  // UTC
$today = Carbon::today();  // UTC
```

### ✅ 正确示例
```php
// 正确的方式
$now = now('Asia/Shanghai');  // 北京时间
$today = Carbon::now('Asia/Shanghai')->startOfDay();  // 北京时间
```

## 验证方法

运行以下命令检查当前时间设置：
```bash
php artisan tinker --execute="echo 'UTC: ' . now() . PHP_EOL . 'Beijing: ' . now('Asia/Shanghai') . PHP_EOL;"
```

## 影响范围

以下功能需要特别注意时区处理：
1. 数据概览统计（今日巡检、错配车辆等）
2. 巡检记录时间显示
3. 租赁到期计算
4. 日志记录时间
5. 用户登录时间

## 问题排查

如果统计数量不对：
1. 检查数据库中存储的时间是否是北京时间
2. 检查查询条件是否使用了北京时间的日期范围
3. 检查 config/app.php 中的 timezone 设置
