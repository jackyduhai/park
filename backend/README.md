# 智慧停车巡检系统 - 后端API

基于 Laravel 10 + PHP 8.1 + MySQL 8.0 开发的智慧停车巡检系统后端API。

## 技术栈

- **框架**: Laravel 10.x
- **语言**: PHP 8.1+
- **数据库**: MySQL 8.0
- **缓存**: Redis (可选)
- **认证**: Laravel Sanctum
- **OCR**: 百度智能云车牌识别API

## 功能模块

### 1. 认证模块
- 巡检员登录 (手机号+密码)
- 车主微信登录 (微信小程序code)
- 管理员登录
- JWT Token认证

### 2. 巡检模块
- 区域管理
- 车位列表
- 巡检记录创建
- 巡检记录查询
- 巡检统计

### 3. 车牌识别
- 百度OCR车牌识别
- 车牌号格式化显示 (辽 A · 12345)

### 4. 异常上报
- 异常上报创建
- 异常上报列表
- 异常状态更新

### 5. 租赁管理
- 我的租赁列表
- 租赁详情
- 剩余天数计算
- 到期提醒

### 6. 消息通知
- 消息列表
- 未读消息数
- 标记已读
- 到期提醒通知

## 安装步骤

### 1. 克隆项目

```bash
cd backend
```

### 2. 安装依赖

```bash
composer install
```

### 3. 配置环境变量

```bash
cp .env.example .env
php artisan key:generate
```

编辑 `.env` 文件，配置数据库连接：

```env
DB_DATABASE=parking_inspection
DB_USERNAME=root
DB_PASSWORD=your_password

# 微信小程序配置
WECHAT_MINI_PROGRAM_APPID=your_appid
WECHAT_MINI_PROGRAM_SECRET=your_secret

# 百度OCR配置
BAIDU_OCR_API_KEY=your_api_key
BAIDU_OCR_SECRET_KEY=your_secret_key
```

### 4. 创建数据库

```bash
mysql -u root -p < database/create_database.sql
```

### 5. 执行迁移

```bash
php artisan migrate
```

### 6. 创建存储链接

```bash
php artisan storage:link
```

### 7. 启动服务

```bash
php artisan serve
```

服务将在 http://localhost:8000 启动

## API文档

### 基础URL
```
http://localhost:8000/api
```

### 认证相关

#### 巡检员登录
```http
POST /api/auth/inspector/login
Content-Type: application/json

{
    "phone": "13800138000",
    "password": "password"
}
```

#### 车主微信登录
```http
POST /api/auth/customer/wechat
Content-Type: application/json

{
    "code": "wx_login_code"
}
```

#### 管理员登录
```http
POST /api/auth/admin/login
Content-Type: application/json

{
    "username": "admin",
    "password": "password"
}
```

### 区域和车位

#### 获取区域列表
```http
GET /api/areas
Authorization: Bearer {token}
```

#### 获取区域车位列表
```http
GET /api/areas/{area}/spaces?page=1&pageSize=20
Authorization: Bearer {token}
```

#### 搜索车位
```http
GET /api/spaces/search?keyword=A&area=区域A
Authorization: Bearer {token}
```

### 巡检记录

#### 创建巡检记录
```http
POST /api/inspections
Authorization: Bearer {token}
Content-Type: multipart/form-data

{
    "space_id": 1,
    "plate_number": "辽A12345",
    "photo": [文件],
    "remark": "备注"
}
```

#### 获取巡检列表
```http
GET /api/inspections?area=区域A&date=2024-01-01&page=1&pageSize=20
Authorization: Bearer {token}
```

#### 获取巡检统计
```http
GET /api/inspections/statistics?date=2024-01-01
Authorization: Bearer {token}
```

### OCR识别

#### 车牌识别
```http
POST /api/ocr/recognize
Authorization: Bearer {token}
Content-Type: multipart/form-data

{
    "image": [图片文件]
}
```

### 异常上报

#### 创建异常上报
```http
POST /api/reports
Authorization: Bearer {token}
Content-Type: multipart/form-data

{
    "space_id": 1,
    "type": "facility_damage",
    "description": "设施损坏描述",
    "photos": [文件1, 文件2]
}
```

### 租赁信息

#### 我的租赁列表
```http
GET /api/leases/my?status=active
Authorization: Bearer {token}
```

#### 租赁详情
```http
GET /api/leases/{id}
Authorization: Bearer {token}
```

### 消息通知

#### 消息列表
```http
GET /api/messages?is_read=false&page=1&pageSize=20
Authorization: Bearer {token}
```

#### 未读消息数
```http
GET /api/messages/unread-count
Authorization: Bearer {token}
```

## 定时任务

系统配置了每日早上9点自动发送租赁到期提醒：

```bash
# 手动执行
php artisan reminders:send-expiry

# 配置Cron (Linux/Mac)
* * * * * cd /path/to/backend && php artisan schedule:run >> /dev/null 2>&1
```

## 目录结构

```
backend/
├── app/
│   ├── Console/Commands/      # 命令行命令
│   ├── Http/
│   │   └── Controllers/Api/   # API控制器
│   ├── Models/                # Eloquent模型
│   └── Services/              # 业务服务类
├── config/                    # 配置文件
├── database/
│   ├── migrations/            # 数据库迁移
│   └── create_database.sql    # 数据库创建脚本
├── routes/
│   └── api.php                # API路由
└── README.md
```

## 核心服务类

### LeaseService
- 计算租赁剩余天数
- 检查是否即将到期
- 发送到期提醒

### InspectionService
- 检查车辆错配
- 创建巡检记录
- 巡检统计

### WechatService
- 微信小程序登录
- 发送订阅消息
- 获取AccessToken

## 车牌号格式

- **存储格式**: `辽A12345`
- **显示格式**: `辽 A · 12345`

## 错误码

| 状态码 | 说明 |
|--------|------|
| 200 | 成功 |
| 400 | 请求参数错误 |
| 401 | 未授权/登录失败 |
| 403 | 禁止访问 |
| 404 | 资源不存在 |
| 500 | 服务器内部错误 |

## 开发团队

智慧停车巡检系统开发组
