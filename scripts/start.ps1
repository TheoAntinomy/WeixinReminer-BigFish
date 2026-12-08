param(
    [switch]$Demo,
    [switch]$SmokeTest,
    [switch]$FollowWeChat,
    [switch]$Wait
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$candidates = @(
    $env:WEIXIN_REMINDER_ELECTRON,
    (Join-Path $root '.runtime\electron\electron.exe'),
    (Join-Path $root 'node_modules\electron\dist\electron.exe'),
    (Join-Path $env:USERPROFILE '.dsh\plugins-data\aurabot\modules-data\pet\app\node_modules\electron\dist\electron.exe'),
    (Join-Path $env:USERPROFILE '.dsh\electron\electron.exe'),
    (Join-Path $env:USERPROFILE '.dsh\electron\dist\electron.exe')
)
$electron = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
if (-not $electron) {
    Write-Host 'Electron runtime was not found.' -ForegroundColor Red
    Write-Host 'Run scripts\prepare-runtime.ps1, or install with: npm install --no-save electron'
    Write-Host 'You can also set WEIXIN_REMINDER_ELECTRON to electron.exe.'
    throw 'Electron runtime not found'
}
$arguments = @('"' + $root + '"')
if ($Demo) { $arguments += '--demo' }
if ($SmokeTest) { $arguments += '--smoke-test' }
if ($FollowWeChat) { $arguments += '--follow-wechat' }
# Child Electron must run as a desktop app even when launched from a Node tool.
$previousRunAsNode = $env:ELECTRON_RUN_AS_NODE
try {
    $env:ELECTRON_RUN_AS_NODE = $null
    $process = Start-Process -FilePath $electron -ArgumentList $arguments -WorkingDirectory $root -PassThru
    Write-Host ('Started Weixin Fish Reminder (PID {0}). Right-click its fish tray icon for controls.' -f $process.Id)
    if ($Wait -or $SmokeTest) { $process.WaitForExit(); exit $process.ExitCode }
} finally {
    $env:ELECTRON_RUN_AS_NODE = $previousRunAsNode
}
