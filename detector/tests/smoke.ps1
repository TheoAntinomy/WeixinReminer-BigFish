$ErrorActionPreference = 'Stop'
$watcher = (Resolve-Path (Join-Path $PSScriptRoot '..\watch-wechat.ps1')).Path
$probe = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $watcher -ProbeOnly
if ($LASTEXITCODE -ne 0) { throw 'Probe failed' }
$obj = $probe | Where-Object { $_ -match '^\{' } | Select-Object -Last 1 | ConvertFrom-Json
if ($obj.type -ne 'probe' -or $null -eq $obj.processCount -or $null -eq $obj.trayVisible) { throw 'Missing safe probe fields' }
$testDir = Join-Path $env:TEMP ('weixin-fish-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
$stdout = Join-Path $testDir 'stdout.log'
$stderr = Join-Path $testDir 'stderr.log'
$parent = $null
$child = $null
try {
    $parent = Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile -Command Start-Sleep -Seconds 8'
    $arguments = @('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',('"'+$watcher+'"'),'-ParentProcessId',[string]$parent.Id)
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $start.Arguments = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $watcher + '" -ParentProcessId ' + $parent.Id
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $child = [System.Diagnostics.Process]::Start($start)
    $outputTask = $child.StandardOutput.ReadToEndAsync()
    $errorTask = $child.StandardError.ReadToEndAsync()
    if (-not $child.WaitForExit(20000)) { throw 'Detector did not exit after parent died' }
    if ($child.ExitCode -ne 0) { throw ('Detector returned error: ' + $errorTask.Result) }
    $events = $outputTask.Result -split '\r?\n' | Where-Object { $_ } | ForEach-Object { $_ | ConvertFrom-Json }
    $ready = $events | Where-Object { $_.type -eq 'ready' } | Select-Object -First 1
    if (-not $ready -or $ready.shellHook -ne $true -or $null -eq $ready.trayVisible) { throw 'Ready/hook fields missing' }
    if (-not ($events | Where-Object { $_.type -eq 'stopped' })) { throw 'Cleanup event missing' }
    Write-Output ('Detector smoke passed: ready fields, shell hook, parent exit cleanup; processCount={0}, trayVisible={1}' -f $ready.processCount,$ready.trayVisible)
} finally {
    if ($child -and -not $child.HasExited) { Stop-Process -Id $child.Id -ErrorAction SilentlyContinue }
    if ($parent -and -not $parent.HasExited) { Stop-Process -Id $parent.Id -ErrorAction SilentlyContinue }
    # Only delete this uniquely created test directory after verifying its exact parent/name.
    if ((Split-Path -Parent $testDir) -eq $env:TEMP -and (Split-Path -Leaf $testDir) -like 'weixin-fish-test-*') {
        Remove-Item -LiteralPath $testDir -Recurse -Force
    }
}
