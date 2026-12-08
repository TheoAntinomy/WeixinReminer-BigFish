# Runs under a per-user interactive Scheduled Task, outside DSH's process tree.
param([int]$PollMilliseconds = 2000)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $env:APPDATA 'weixin-fish-reminder'
New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
$logPath = Join-Path $dataDir 'companion.log'
$statePath = Join-Path $dataDir 'companion-state.json'
$utf8 = New-Object System.Text.UTF8Encoding($false)
try { if ((Get-Item -LiteralPath $logPath -ErrorAction Stop).Length -gt 1048576) { [System.IO.File]::WriteAllText($logPath, '', $utf8) } } catch { }
function Write-CompanionLog([string]$eventName, [hashtable]$fields = @{}) {
    $entry = @{ at=[DateTime]::UtcNow.ToString('o'); event=$eventName; pid=$PID }
    foreach ($name in $fields.Keys) { $entry[$name] = $fields[$name] }
    try { [System.IO.File]::AppendAllText($logPath, (($entry | ConvertTo-Json -Compress) + [Environment]::NewLine), $utf8) } catch { }
}
function Get-OwnedReminder {
    # Verify PID + creation time + executable from the app's own state before acting.
    $instanceFile = Join-Path $dataDir 'instance.json'
    if (-not (Test-Path -LiteralPath $instanceFile)) { return $null }
    try {
        $instance = [System.IO.File]::ReadAllText($instanceFile, $utf8) | ConvertFrom-Json
        if ($instance.root -ne $root) { return $null }
        $process = Get-Process -Id ([int]$instance.pid) -ErrorAction Stop
        if ($process.Path -ne $instance.executable) { return $null }
        if ([Math]::Abs(($process.StartTime.ToUniversalTime() - [DateTime]::Parse($instance.startedAt).ToUniversalTime()).TotalSeconds) -gt 3) { return $null }
        return [pscustomobject]@{ Id=$process.Id; FollowWeChat=[bool]$instance.followWechat }
    } catch { return $null }
}
$mutex = New-Object System.Threading.Mutex($false, 'Local\WeixinFishReminderCompanion')
$owned = $false
try {
    try { $owned = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $owned = $true }
    if (-not $owned) { Write-CompanionLog 'duplicate-exit'; exit 0 }
    Write-CompanionLog 'start' @{ sessionId=(Get-Process -Id $PID).SessionId; parentIndependent=$true }
    $lastHeartbeat = [DateTime]::MinValue
    $lastLaunch = [DateTime]::MinValue
    $lastWechat = ''
    while ($true) {
        try {
            $wechatProcesses = @(Get-Process -Name WeChat,Weixin -ErrorAction SilentlyContinue)
            $running = $wechatProcesses.Count -gt 0
            $wechatIdentity = ($wechatProcesses | Sort-Object Id | ForEach-Object { '{0}:{1}' -f $_.Id,$_.StartTime.ToUniversalTime().Ticks }) -join ','
            $pauseFile = Join-Path $dataDir 'pause-companion.flag'
            $userStopped = $false
            if ($running -and (Test-Path -LiteralPath $pauseFile)) {
                $newestStart = $wechatProcesses | ForEach-Object { $_.StartTime.ToUniversalTime() } | Sort-Object -Descending | Select-Object -First 1
                $userStopped = (Get-Item -LiteralPath $pauseFile).LastWriteTimeUtc -ge $newestStart
            }
            $reminder = Get-OwnedReminder
            if ($running) {
                if (-not $reminder -and -not $userStopped -and ([DateTime]::UtcNow-$lastLaunch).TotalSeconds -gt 10) {
                    $lastLaunch = [DateTime]::UtcNow
                    Write-CompanionLog 'launch-reminder' @{ wechatCount=$wechatProcesses.Count }
                    & (Join-Path $PSScriptRoot 'start.ps1') -FollowWeChat
                }
            } elseif ($reminder -and $reminder.FollowWeChat) {
                # Our Electron app also exits on detector state; this covers detector failure.
                Write-CompanionLog 'wechat-exit-stop-reminder' @{ reminderPid=$reminder.Id }
                Stop-Process -Id $reminder.Id -ErrorAction SilentlyContinue
            }
            if ($lastWechat -ne $wechatIdentity -or ([DateTime]::UtcNow-$lastHeartbeat).TotalSeconds -ge 30) {
                $lastHeartbeat = [DateTime]::UtcNow
                $lastWechat = $wechatIdentity
                $status = @{ at=$lastHeartbeat.ToString('o'); pid=$PID; wechatCount=$wechatProcesses.Count; reminderPid=if ($reminder) {$reminder.Id} else {0}; userStopped=$userStopped }
                [System.IO.File]::WriteAllText($statePath, ($status | ConvertTo-Json -Compress), $utf8)
                Write-CompanionLog 'heartbeat' $status
            }
        } catch {
            Write-CompanionLog 'cycle-error' @{ error=$_.Exception.GetType().Name; detail=$_.Exception.Message }
        }
        Start-Sleep -Milliseconds ([Math]::Max(500,$PollMilliseconds))
    }
} catch {
    Write-CompanionLog 'fatal' @{ error=$_.Exception.GetType().Name; detail=$_.Exception.Message }
    exit 1
} finally {
    Write-CompanionLog 'stop'
    if ($owned) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
