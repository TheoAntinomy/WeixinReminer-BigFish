# Optional: copy the already installed runtime so this project no longer depends on Aurabot's folder.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $env:USERPROFILE '.dsh\plugins-data\aurabot\modules-data\pet\app\node_modules\electron\dist'
$destination = Join-Path $root '.runtime\electron'
if (-not (Test-Path -LiteralPath (Join-Path $source 'electron.exe'))) {
    throw 'Local Aurabot Electron runtime not found. Install with npm install --no-save electron instead.'
}
if (Test-Path -LiteralPath $destination) {
    throw 'Destination .runtime\electron already exists; no files were overwritten.'
}
New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
Copy-Item -LiteralPath $source -Destination $destination -Recurse
Write-Host 'Copied runtime to .runtime\electron, including Electron and Chromium license files.'
