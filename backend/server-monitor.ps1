# 智慧停车巡检系统 - 后端服务监控脚本
# 功能：启动后端服务，并在崩溃时自动重启

$port = 8000
$maxRetries = 10
$retryCount = 0
$workingDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Test-ServerHealth {
    param([int]$port)
    try {
        $response = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/areas" -Method GET -TimeoutSec 5 -ErrorAction Stop
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

function Stop-PortProcess {
    param([int]$port)
    $process = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($process) {
        Write-Host "[信息] 关闭占用端口 $port 的进程 (PID: $($process.OwningProcess))..." -ForegroundColor Yellow
        Stop-Process -Id $process.OwningProcess -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  智慧停车巡检系统 - 后端服务监控器" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

while ($retryCount -lt $maxRetries) {
    $retryCount++
    
    Write-Host "[信息] 启动尝试 #$retryCount" -ForegroundColor Green
    
    # 检查并关闭占用端口的进程
    Stop-PortProcess -port $port
    
    # 启动后端服务
    Write-Host "[信息] 正在启动后端服务..." -ForegroundColor Green
    Write-Host "[信息] 访问地址: http://127.0.0.1:$port" -ForegroundColor Gray
    Write-Host "[信息] 管理后台: http://127.0.0.1:$port/admin/index.html" -ForegroundColor Gray
    Write-Host ""
    
    $process = Start-Process -FilePath "php" -ArgumentList "artisan", "serve", "--port=$port" -WorkingDirectory $workingDir -PassThru -WindowStyle Hidden
    
    # 等待服务启动
    Start-Sleep -Seconds 3
    
    # 检查服务是否正常运行
    $healthy = $false
    for ($i = 0; $i -lt 5; $i++) {
        if (Test-ServerHealth -port $port) {
            $healthy = $true
            break
        }
        Start-Sleep -Seconds 1
    }
    
    if ($healthy) {
        Write-Host "[成功] 后端服务已正常启动！" -ForegroundColor Green
        Write-Host ""
        
        # 监控服务状态
        while ($true) {
            Start-Sleep -Seconds 10
            
            if ($process.HasExited) {
                Write-Host "[警告] 服务进程已退出！" -ForegroundColor Red
                break
            }
            
            if (-not (Test-ServerHealth -port $port)) {
                Write-Host "[警告] 服务无响应！" -ForegroundColor Red
                Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
                break
            }
        }
    } else {
        Write-Host "[错误] 服务启动失败或健康检查未通过！" -ForegroundColor Red
        if (-not $process.HasExited) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
        }
    }
    
    if ($retryCount -lt $maxRetries) {
        Write-Host "[信息] 5秒后尝试重新启动..." -ForegroundColor Yellow
        Start-Sleep -Seconds 5
    }
}

Write-Host "[错误] 达到最大重试次数 ($maxRetries)，服务启动失败！" -ForegroundColor Red
Write-Host "按任意键退出..."
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
