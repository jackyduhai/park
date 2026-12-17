<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>智慧停车巡检系统</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            color: #333;
        }

        .container {
            max-width: 800px;
            margin: 0 auto;
            padding: 20px;
        }

        /* Hero Section */
        .hero {
            text-align: center;
            padding: 60px 20px 40px;
            color: #fff;
        }
        .hero .icon {
            width: 80px;
            height: 80px;
            margin: 0 auto 20px;
            background: rgba(255,255,255,0.2);
            border-radius: 20px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 40px;
        }
        .hero h1 {
            font-size: 28px;
            font-weight: 700;
            margin-bottom: 10px;
        }
        .hero p {
            font-size: 16px;
            opacity: 0.9;
            line-height: 1.6;
        }

        /* Feature Cards */
        .features {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
            gap: 16px;
            margin: 30px 0;
        }
        .feature-card {
            background: rgba(255,255,255,0.95);
            border-radius: 16px;
            padding: 24px 16px;
            text-align: center;
            box-shadow: 0 4px 15px rgba(0,0,0,0.1);
            transition: transform 0.2s;
        }
        .feature-card:hover { transform: translateY(-4px); }
        .feature-card .icon {
            font-size: 36px;
            margin-bottom: 12px;
        }
        .feature-card h3 {
            font-size: 16px;
            font-weight: 600;
            margin-bottom: 6px;
            color: #333;
        }
        .feature-card p {
            font-size: 13px;
            color: #666;
            line-height: 1.5;
        }

        /* Info Section */
        .info-section {
            background: rgba(255,255,255,0.95);
            border-radius: 16px;
            padding: 30px 24px;
            margin: 20px 0;
            box-shadow: 0 4px 15px rgba(0,0,0,0.1);
        }
        .info-section h2 {
            font-size: 20px;
            font-weight: 600;
            color: #333;
            margin-bottom: 16px;
            text-align: center;
        }
        .info-item {
            display: flex;
            align-items: flex-start;
            gap: 12px;
            padding: 12px 0;
            border-bottom: 1px solid #f0f0f0;
        }
        .info-item:last-child { border-bottom: none; }
        .info-item .num {
            width: 28px;
            height: 28px;
            background: linear-gradient(135deg, #667eea, #764ba2);
            color: #fff;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 14px;
            font-weight: 600;
            flex-shrink: 0;
        }
        .info-item .text { font-size: 14px; color: #555; line-height: 1.6; }
        .info-item .text strong { color: #333; }

        /* Access Section */
        .access-section {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 16px;
            margin: 20px 0;
        }
        .access-card {
            background: rgba(255,255,255,0.95);
            border-radius: 16px;
            padding: 24px;
            text-align: center;
            box-shadow: 0 4px 15px rgba(0,0,0,0.1);
            text-decoration: none;
            transition: transform 0.2s;
            display: block;
        }
        .access-card:hover { transform: translateY(-4px); }
        .access-card .icon { font-size: 32px; margin-bottom: 10px; }
        .access-card h3 { font-size: 16px; font-weight: 600; color: #333; margin-bottom: 4px; }
        .access-card p { font-size: 13px; color: #666; }
        .access-card.admin { border-top: 4px solid #667eea; }
        .access-card.miniprogram { border-top: 4px solid #07c160; }

        /* Contact */
        .contact {
            text-align: center;
            padding: 30px 20px;
            color: rgba(255,255,255,0.85);
        }
        .contact p { font-size: 13px; line-height: 1.8; }

        /* Responsive */
        @media (max-width: 480px) {
            .hero { padding: 40px 16px 30px; }
            .hero h1 { font-size: 24px; }
            .features { grid-template-columns: 1fr 1fr; gap: 12px; }
            .access-section { grid-template-columns: 1fr; }
            .info-section { padding: 20px 16px; }
        }
    </style>
</head>
<body>
    <div class="container">
        <!-- Hero -->
        <div class="hero">
            <div class="icon">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                    <line x1="3" y1="9" x2="21" y2="9"/>
                    <line x1="9" y1="21" x2="9" y2="9"/>
                </svg>
            </div>
            <h1>智慧停车巡检系统</h1>
            <p>高效管理停车资源 · 智能化巡检服务 · 便捷的停车体验</p>
        </div>

        <!-- Features -->
        <div class="features">
            <div class="feature-card">
                <div class="icon">🔍</div>
                <h3>智能巡检</h3>
                <p>巡检员扫码检查车位状态，实时记录异常情况</p>
            </div>
            <div class="feature-card">
                <div class="icon">🅿️</div>
                <h3>车位管理</h3>
                <p>停车场区域划分管理，车位状态一目了然</p>
            </div>
            <div class="feature-card">
                <div class="icon">📋</div>
                <h3>租赁管理</h3>
                <p>在线管理车位租赁，到期提醒，续租便捷</p>
            </div>
            <div class="feature-card">
                <div class="icon">📊</div>
                <h3>数据统计</h3>
                <p>巡检记录、异常报告、运营数据全面可视化</p>
            </div>
        </div>

        <!-- Usage Guide -->
        <div class="info-section">
            <h2>使用指南</h2>
            <div class="info-item">
                <div class="num">1</div>
                <div class="text"><strong>管理员</strong> — 登录管理后台，配置区域、车位、巡检员等基础数据，查看运营报表</div>
            </div>
            <div class="info-item">
                <div class="num">2</div>
                <div class="text"><strong>巡检员</strong> — 通过微信小程序扫码巡检，记录车位状态异常，上传照片留证</div>
            </div>
            <div class="info-item">
                <div class="num">3</div>
                <div class="text"><strong>车主</strong> — 通过微信小程序查看租赁信息、车位状态，接收到期提醒通知</div>
            </div>
        </div>

        <!-- Access -->
        <div class="access-section">
            <a href="/admin" class="access-card admin">
                <div class="icon">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#667eea" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                        <path d="M7 11V7a5 5 0 0110 0v4"/>
                    </svg>
                </div>
                <h3>管理后台</h3>
                <p>管理员登录入口</p>
            </a>
            <div class="access-card miniprogram">
                <div class="icon">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#07c160" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 002 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/>
                        <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
                        <line x1="12" y1="22.08" x2="12" y2="12"/>
                    </svg>
                </div>
                <h3>微信小程序</h3>
                <p>扫码或搜索「智慧停车巡检」使用</p>
            </div>
        </div>

        <!-- Contact -->
        <div class="contact">
            <p>智慧停车巡检系统 v2.0<br>
            技术支持：联系系统管理员</p>
        </div>
    </div>
</body>
</html>
