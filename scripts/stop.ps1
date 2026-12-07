$ErrorActionPreference = "SilentlyContinue"
$JarvisRoot = (Resolve-Path "$PSScriptRoot\..").Path

$kitStop = Join-Path $JarvisRoot "modules\Portable_Agentic-dev-kit\scripts\stop.ps1"
if (Test-Path $kitStop) { & $kitStop -Port 11435 -ProxyPort 11436 }

$audStop = Join-Path $JarvisRoot "modules\audio-engine\STOP.bat"
if (Test-Path $audStop) { & $audStop }

$coreStop = Join-Path $JarvisRoot "core\STOP_CORE.bat"
if (Test-Path $coreStop) { & $coreStop }

Write-Host "[Jarvis-Automation-Fabric] All modules and Core stopped cleanly." -ForegroundColor Green
exit 0
