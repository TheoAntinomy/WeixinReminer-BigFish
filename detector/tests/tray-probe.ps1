# Prints only safe capability counters; does not output accessible labels or pixels.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase,System.Drawing
$references = @(
    'System.dll',
    [System.Windows.Automation.AutomationElement].Assembly.Location,
    [System.Windows.Automation.ControlType].Assembly.Location,
    [System.Windows.Rect].Assembly.Location,
    [System.Drawing.Bitmap].Assembly.Location
) | Select-Object -Unique
Add-Type -Path (Join-Path (Split-Path -Parent $PSScriptRoot) 'TrayWatcher.cs') -ReferencedAssemblies $references
[TrayWatcher]::Init([System.Action[string,int]]{ param($signal,$count) })
[TrayWatcher]::Poll()
[pscustomobject]@{ type='tray-probe'; uiaAvailable=[TrayWatcher]::Available; trayCount=[TrayWatcher]::IconCount; trayVisible=[TrayWatcher]::Visible } | ConvertTo-Json -Compress
