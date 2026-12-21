$ErrorActionPreference = "Stop"
[System.Net.WebRequest]::DefaultWebProxy = $null
$JarvisRoot = (Resolve-Path "$PSScriptRoot\..").Path

& (Join-Path $JarvisRoot "core\START_CORE.bat")

$voiceStart = Join-Path $JarvisRoot "modules\audio-engine\scripts\start_voice.ps1"
$rtCfgPath = Join-Path $JarvisRoot "app\runtime.json"
$useFastVoice = $true
if (Test-Path $rtCfgPath) {
    try {
        $rtCfg = Get-Content $rtCfgPath -Raw | ConvertFrom-Json
        if ($null -ne $rtCfg.voice -and $rtCfg.voice.fast_daemon -eq $false) { $useFastVoice = $false }
    } catch {}
}
if ($useFastVoice -and (Test-Path $voiceStart)) {
    Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-File","`"$voiceStart`"" -WindowStyle Hidden | Out-Null
}

$coreUrl = "http://127.0.0.1:11440"
try {
    $res = Invoke-RestMethod -Uri "$coreUrl/v1/services/ensure-essential" -Method Post -Body "{}" -ContentType "application/json" -TimeoutSec 35
    if ($res -and $res.essential_services) {
        foreach ($s in $res.essential_services) {
            Write-Host "[Jarvis-Automation-Fabric] Essential module '$($s.module)' ready at $($s.endpoint_url)" -ForegroundColor Green
        }
    }
} catch {
    # Fallback to direct essential module startup if Core HTTP call was transiently unavailable
    $routerStart = Join-Path $JarvisRoot "modules\cloud-router\START.bat"
    if (Test-Path $routerStart) { & $routerStart }
}

Write-Host "[Jarvis-Automation-Fabric] Core supervisor (:11440) and essential modules ready." -ForegroundColor Green
Write-Host "  On-demand modules (e.g. audio-engine, task workers) remain asleep until requested via Core /v1/services/<id>/ensure or /modules/<id>/..." -ForegroundColor DarkGray
