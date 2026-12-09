param([switch]$Disable)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$watcher = Join-Path $PSScriptRoot 'companion.ps1'
$taskName = 'WeixinFishReminder-' + [Environment]::UserName
$startup = [Environment]::GetFolderPath('Startup')
$legacyLink = Join-Path $startup 'WeixinFishReminder.lnk'
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$logDir = Join-Path $env:APPDATA 'weixin-fish-reminder'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
if ($Disable) {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($task) {
        Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    # Only remove the exact legacy startup link created by this project.
    if ((Split-Path -Leaf $legacyLink) -ne 'WeixinFishReminder.lnk') { throw 'Unexpected shortcut path' }
    if (Test-Path -LiteralPath $legacyLink) { Remove-Item -LiteralPath $legacyLink }
    Get-CimInstance Win32_Process -Filter "name='powershell.exe'" | Where-Object {
        $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($watcher)
    } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
    $instanceFile = Join-Path $logDir 'instance.json'
    if (Test-Path -LiteralPath $instanceFile) {
        try {
            $instance = [System.IO.File]::ReadAllText($instanceFile) | ConvertFrom-Json
            $ownedProcess = Get-Process -Id ([int]$instance.pid) -ErrorAction Stop
            if ($instance.root -eq $root -and $ownedProcess.Path -eq $instance.executable -and [Math]::Abs(($ownedProcess.StartTime.ToUniversalTime() - [DateTime]::Parse($instance.startedAt).ToUniversalTime()).TotalSeconds) -le 3) {
                Stop-Process -Id $ownedProcess.Id -ErrorAction SilentlyContinue
            }
        } catch { }
    }
    Write-Host 'Companion disabled and current reminder stopped. No future automatic starts.'
    exit 0
}
$pauseFile = Join-Path $logDir 'pause-companion.flag'
if ((Split-Path -Leaf $pauseFile) -ne 'pause-companion.flag' -or (Split-Path -Leaf (Split-Path -Parent $pauseFile)) -ne 'weixin-fish-reminder') { throw 'Unexpected pause flag path' }
if (Test-Path -LiteralPath $pauseFile) { Remove-Item -LiteralPath $pauseFile }
$previousTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($previousTask) {
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    while ((Get-ScheduledTask -TaskName $taskName).State -eq 'Running' -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 200 }
    if ((Get-ScheduledTask -TaskName $taskName).State -eq 'Running') { throw 'Previous companion task did not stop; no success reported.' }
}
$executable = Join-Path $env:SystemRoot 'System32\wscript.exe'
$hiddenLauncher = Join-Path $PSScriptRoot 'companion-hidden.vbs'
if (-not (Test-Path -LiteralPath $hiddenLauncher)) { throw 'companion-hidden.vbs is missing.' }
$arguments = '//nologo "' + $hiddenLauncher + '"'
$action = New-ScheduledTaskAction -Execute $executable -Argument $arguments -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
# Self-healing: if the companion is ever terminated (Task Scheduler, security tooling,
# console close), the next 5-minute tick starts it again. IgnoreNew prevents duplicates.
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
$principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($trigger, $repeat) -Principal $principal -Settings $settings -Description 'Weixin fish reminder: runs in the logged-in user desktop, independent of the installer/DSH process tree.' -Force | Out-Null
# Stop only previous copies of our exact watcher; scheduler starts the replacement.
Get-CimInstance Win32_Process -Filter "name='powershell.exe'" | Where-Object {
    $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($watcher)
} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
if (Test-Path -LiteralPath $legacyLink) {
    if ((Split-Path -Leaf $legacyLink) -ne 'WeixinFishReminder.lnk') { throw 'Unexpected shortcut path' }
    Remove-Item -LiteralPath $legacyLink
}
$enabledAt = [DateTime]::UtcNow
Start-ScheduledTask -TaskName $taskName
$deadline = [DateTime]::UtcNow.AddSeconds(15)
$healthy = $false
while ([DateTime]::UtcNow -lt $deadline) {
    $stateFile = Join-Path $logDir 'companion-state.json'
    try {
        $current = [System.IO.File]::ReadAllText($stateFile) | ConvertFrom-Json
        if ([DateTime]::Parse($current.at).ToUniversalTime() -ge $enabledAt.AddSeconds(-1)) {
            $currentProcess = Get-Process -Id ([int]$current.pid) -ErrorAction Stop
            if ($currentProcess.ProcessName -eq 'powershell') { $healthy = $true; break }
        }
    } catch { }
    Start-Sleep -Milliseconds 250
}
if (-not $healthy) { throw 'Companion task started but no fresh heartbeat was received. Inspect companion.log.' }
Write-Host ('Companion task enabled; live heartbeat verified: ' + $taskName)
Write-Host ('Diagnostics: ' + (Join-Path $logDir 'companion.log'))
Write-Host 'The task follows WeChat launch/exit and survives closing DSH. Disable using the project disable command.'
