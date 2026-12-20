$ErrorActionPreference = "Stop"
[System.Net.WebRequest]::DefaultWebProxy = $null
$JarvisRoot = (Resolve-Path "$PSScriptRoot\..").Path

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "        JARVIS-AUTOMATION-FABRIC - SYSTEM-WIDE HEALTH CHECK     " -ForegroundColor Green
Write-Host "================================================================" -ForegroundColor Cyan

# 1. Core status
$CoreExe = Join-Path $JarvisRoot "core\bin\jarvis-core.exe"
if (-not (Test-Path $CoreExe)) { throw "Missing jarvis-core.exe. Run SETUP.bat first." }
& (Join-Path $JarvisRoot "core\CHECK_CORE.bat")

# 2. Portable Agentic Dev Kit audit
$kitCheck = Join-Path $JarvisRoot "modules\Portable_Agentic-dev-kit\scripts\check.ps1"
if (Test-Path $kitCheck) {
    Write-Host "`n--- Checking module: Portable_Agentic-dev-kit ---" -ForegroundColor Cyan
    & $kitCheck -NoLogFile -AllowNoModels | Out-Null
    Write-Host "  [OK] Portable_Agentic-dev-kit diagnostic check completed (exit=$LASTEXITCODE)." -ForegroundColor Green
}

# 2b. Cloud Router Module audit
$crCheck = Join-Path $JarvisRoot "modules\cloud-router\CHECK.bat"
if (Test-Path $crCheck) {
    Write-Host "`n--- Checking module: cloud-router ---" -ForegroundColor Cyan
    & $crCheck
}

# 2c. CLI Bridge Module audit
$cbCheck = Join-Path $JarvisRoot "modules\cli-bridge\CHECK.bat"
if (Test-Path $cbCheck) {
    Write-Host "`n--- Checking module: cli-bridge ---" -ForegroundColor Cyan
    & $cbCheck
}

# 2d. Plexo Module audit
$plexoCheck = Join-Path $JarvisRoot "modules\plexo\CHECK.bat"
if (Test-Path $plexoCheck) {
    Write-Host "`n--- Checking module: plexo ---" -ForegroundColor Cyan
    & $plexoCheck
}

# 2e. Memory Fabric Module audit
$memCheck = Join-Path $JarvisRoot "modules\memory-subsystem\CHECK.bat"
if (Test-Path $memCheck) {
    Write-Host "`n--- Checking module: memory-fabric ---" -ForegroundColor Cyan
    & $memCheck
}

# 3. Audio Engine audit
$audCheck = Join-Path $JarvisRoot "modules\audio-engine\CHECK.bat"
if (Test-Path $audCheck) {
    Write-Host "`n--- Checking module: audio-engine ---" -ForegroundColor Cyan
    & $audCheck
}

Write-Host "`n================================================================" -ForegroundColor Cyan
Write-Host "  ALL JARVIS-AUTOMATION-FABRIC DIAGNOSTICS COMPLETE" -ForegroundColor Green
Write-Host "================================================================" -ForegroundColor Cyan
