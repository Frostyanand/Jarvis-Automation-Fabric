$ErrorActionPreference = "Stop"
$JarvisRoot = (Resolve-Path "$PSScriptRoot\..").Path
& (Join-Path $JarvisRoot "core\START_CORE.bat")
$audStart = Join-Path $JarvisRoot "modules\audio-engine\START.bat"
if (Test-Path $audStart) {
    & $audStart
}
Write-Host "[Jarvis-Automation-Fabric] Core (:11440) and Audio Engine (:11460) started cleanly." -ForegroundColor Green
