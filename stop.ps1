$ErrorActionPreference = 'Stop'

$runtimeDir = Join-Path $PSScriptRoot '.runtime'
$pidFile = Join-Path $runtimeDir 'server.pid'

if (-not (Test-Path -LiteralPath $pidFile)) {
    Write-Host '随声提词器当前没有运行。'
    exit 0
}

$savedPid = [int](Get-Content -LiteralPath $pidFile -ErrorAction Stop | Select-Object -First 1)
$process = Get-Process -Id $savedPid -ErrorAction SilentlyContinue
if (-not $process) {
    Write-Host '随声提词器已经停止。'
    exit 0
}

$commandLine = (Get-CimInstance Win32_Process -Filter "ProcessId=$savedPid" -ErrorAction SilentlyContinue).CommandLine
$isExpected = $process.ProcessName -eq 'voice-follow-server' -or
    ($commandLine -and $commandLine.Contains((Join-Path $PSScriptRoot 'server.py')))

if (-not $isExpected) {
    throw "PID $savedPid 不是随声提词器进程，为避免误关程序，已停止操作。"
}

$children = @()
if ($process.ProcessName -eq 'voice-follow-server') {
    $children = Get-CimInstance Win32_Process -Filter "ParentProcessId=$savedPid" -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -eq 'voice-follow-server.exe' }
}

foreach ($child in $children) {
    Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
}
Stop-Process -Id $savedPid -ErrorAction SilentlyContinue
Write-Host '随声提词器已关闭。'
