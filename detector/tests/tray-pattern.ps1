# Pure blink-pattern tests: no live screen capture, no WeChat access.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase,System.Drawing
$sourceFile = Join-Path (Split-Path -Parent $PSScriptRoot) 'TrayWatcher.cs'
$references = @(
    'System.dll',
    [System.Windows.Automation.AutomationElement].Assembly.Location,
    [System.Windows.Automation.ControlType].Assembly.Location,
    [System.Windows.Rect].Assembly.Location,
    [System.Drawing.Bitmap].Assembly.Location
) | Select-Object -Unique
Add-Type -Path $sourceFile -ReferencedAssemblies $references
$now = [DateTime]::UtcNow
$pattern = New-Object 'TrayWatcher+BlinkPattern'
[double[]]$frameA = @(0, 0, 0, 0)
[double[]]$frameB = @(200, 200, 200, 200)
[double[]]$frameC = @(100, 100, 100, 100)
if ($pattern.Observe($frameA, $now)) { throw 'Initial baseline must not notify' }
if ($pattern.Observe($frameB, $now.AddMilliseconds(500))) { throw 'One icon change must not notify' }
if ($pattern.Observe($frameA, $now.AddMilliseconds(1000))) { throw 'First reversal is insufficient' }
if ($pattern.Observe($frameB, $now.AddMilliseconds(1500))) { throw 'Second reversal is insufficient' }
if (-not $pattern.Observe($frameA, $now.AddMilliseconds(2000))) { throw 'A-B-A-B-A must notify' }
if ($pattern.Observe($frameB, $now.AddMilliseconds(2500))) { throw 'Same ongoing blink must be latched' }
if ($pattern.Observe($frameA, $now.AddMilliseconds(3000))) { throw 'Same ongoing blink must stay latched' }
if ($pattern.Observe($frameA, $now.AddMilliseconds(6200))) { throw 'Stable icon must not notify' }
if ($pattern.Observe($frameB, $now.AddMilliseconds(6700))) { throw 'Restarting blink needs confirmation' }
$null = $pattern.Observe($frameA, $now.AddMilliseconds(7200))
$null = $pattern.Observe($frameB, $now.AddMilliseconds(7700))
if (-not $pattern.Observe($frameA, $now.AddMilliseconds(8200))) { throw 'New blink after stable period must notify' }
$other = New-Object 'TrayWatcher+BlinkPattern'
$null = $other.Observe($frameA, $now)
$null = $other.Observe($frameB, $now.AddMilliseconds(500))
if ($other.Observe($frameC, $now.AddMilliseconds(1000))) { throw 'Non-alternating avatar changes must not notify' }
Write-Output 'Tray blink pattern tests passed (baseline, reversals, latch, reset, non-blink changes).'
