$ErrorActionPreference = 'Stop'

$runtimeDir = Join-Path $PSScriptRoot '.runtime'
$pidFile = Join-Path $runtimeDir 'server.pid'
$portFile = Join-Path $runtimeDir 'server.port'
$serverExe = Join-Path $PSScriptRoot 'voice-follow-server.exe'
$serverScript = Join-Path $PSScriptRoot 'server.py'

New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null

function Test-LocalHealth([int]$Port) {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/api/status" -TimeoutSec 1
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

if (Test-Path -LiteralPath $portFile) {
    $savedPort = [int](Get-Content -LiteralPath $portFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($savedPort -and (Test-LocalHealth $savedPort)) {
        $port = $savedPort
    }
}

if (-not $port) {
    $port = 18765..18775 | Where-Object {
        -not (Get-NetTCPConnection -State Listen -LocalPort $_ -ErrorAction SilentlyContinue)
    } | Select-Object -First 1
    if (-not $port) {
        throw '18765—18775 端口都被占用，请关闭占用端口的程序后重试。'
    }

    $arguments = @('--port', [string]$port)
    if (Test-Path -LiteralPath $serverExe) {
        $server = Start-Process -FilePath $serverExe -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    } else {
        $python = $null
        $pythonArgs = @()
        $py = Get-Command py -ErrorAction SilentlyContinue
        if ($py) {
            $python = $py.Source
            $pythonArgs = @('-3', $serverScript)
        } else {
            $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
            if ($pythonCommand) {
                $python = $pythonCommand.Source
                $pythonArgs = @($serverScript)
            }
        }
        if (-not $python) {
            throw '未找到免安装服务器或 Python。请从 GitHub Releases 下载 Windows 免安装包。'
        }
        $server = Start-Process -FilePath $python -ArgumentList ($pythonArgs + $arguments) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    }

    [string]$server.Id | Set-Content -LiteralPath $pidFile -Encoding Ascii
    [string]$port | Set-Content -LiteralPath $portFile -Encoding Ascii

    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        Start-Sleep -Milliseconds 200
        if (Test-LocalHealth $port) {
            $ready = $true
            break
        }
        if ($server.HasExited) {
            throw "本地服务器启动失败，退出码：$($server.ExitCode)"
        }
    }
    if (-not $ready) {
        throw '本地服务器启动超时。'
    }
}

$url = "http://127.0.0.1:$port/"
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'

if (Test-Path -LiteralPath $edge) {
    Start-Process -FilePath $edge -ArgumentList @('--new-window', $url)
} elseif (Test-Path -LiteralPath $chrome) {
    Start-Process -FilePath $chrome -ArgumentList @('--new-window', $url)
} else {
    Start-Process $url
}
