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
$dataDir = Join-Path $env:APPDATA 'weixin-fish-reminder'
$smokeFile = Join-Path $dataDir 'smoke-test.json'
if ($SmokeTest) {
    # A reminder instance already holding the single-instance lock makes the new
    # process exit immediately without running the smoke test; fail loudly instead.
    $blocked = $false
    $instanceFile = Join-Path $dataDir 'instance.json'
    if (Test-Path -LiteralPath $instanceFile) {
        try {
            $instance = [System.IO.File]::ReadAllText($instanceFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            $existing = Get-Process -Id ([int]$instance.pid) -ErrorAction Stop
            if ($existing.ProcessName -eq 'electron') { $blocked = $true }
        } catch { }
    }
    if ($blocked) { throw 'A reminder instance is already running; close it before -SmokeTest.' }
}
$smokeStartedAt = Get-Date
# Child Electron must run as a desktop app even when launched from a Node tool.
$previousRunAsNode = $env:ELECTRON_RUN_AS_NODE
try {
    $env:ELECTRON_RUN_AS_NODE = $null
    $process = Start-Process -FilePath $electron -ArgumentList $arguments -WorkingDirectory $root -PassThru
    Write-Host ('Started Weixin Fish Reminder (PID {0}). Right-click its fish tray icon for controls.' -f $process.Id)
    if ($Wait -or $SmokeTest) {
        $process.WaitForExit()
        if ($SmokeTest) {
            $fresh = (Test-Path -LiteralPath $smokeFile) -and ((Get-Item -LiteralPath $smokeFile).LastWriteTime -gt $smokeStartedAt.AddSeconds(-2))
            if (-not $fresh) { throw 'Smoke test finished without a fresh smoke-test.json; treat this run as failed.' }
        }
        exit $process.ExitCode
    }
} finally {
    $env:ELECTRON_RUN_AS_NODE = $previousRunAsNode
}
