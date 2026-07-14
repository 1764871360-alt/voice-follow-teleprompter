param(
    [string]$Version = "1.0.0"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$PyInstallerRoot = Join-Path $Root "build\pyinstaller-$Timestamp"
$ExeOutput = Join-Path $PyInstallerRoot "exe"
$WorkOutput = Join-Path $PyInstallerRoot "work"
$SpecOutput = Join-Path $PyInstallerRoot "spec"
$ReleaseRoot = Join-Path $Root "dist"
$PackageName = "随声提词器-v$Version-windows-x64"
$PackageDir = Join-Path $ReleaseRoot $PackageName
$ZipPath = Join-Path $ReleaseRoot "voice-follow-teleprompter-v$Version-windows-x64.zip"

foreach ($Path in @($PackageDir, $ZipPath)) {
    if (Test-Path -LiteralPath $Path) {
        throw "为避免覆盖已有文件，构建已停止：$Path"
    }
}

New-Item -ItemType Directory -Path $ExeOutput, $WorkOutput, $SpecOutput, $PackageDir -Force | Out-Null

Push-Location $Root
try {
    python -m PyInstaller `
        --noconfirm `
        --onefile `
        --name voice-follow-server `
        --distpath $ExeOutput `
        --workpath $WorkOutput `
        --specpath $SpecOutput `
        server.py
}
finally {
    Pop-Location
}

Copy-Item -LiteralPath (Join-Path $ExeOutput "voice-follow-server.exe") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "web") -Destination $PackageDir -Recurse
Copy-Item -LiteralPath (Join-Path $Root "docs") -Destination $PackageDir -Recurse
Copy-Item -LiteralPath (Join-Path $Root "启动随声提词器.cmd") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "关闭随声提词器.cmd") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "start.ps1") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "stop.ps1") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "README.md") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "LICENSE") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "THIRD_PARTY_NOTICES.md") -Destination $PackageDir
Copy-Item -LiteralPath (Join-Path $Root "SECURITY.md") -Destination $PackageDir

Compress-Archive -LiteralPath $PackageDir -DestinationPath $ZipPath -CompressionLevel Optimal
Write-Output "RELEASE_ZIP=$ZipPath"
