param(
    [switch]$AutoApprove,
    [switch]$SkipModelPrompt,
    [switch]$SkipModelDownload,
    [switch]$UpdateRuntimes,
    [switch]$UpdateModules,
    [switch]$SkipModuleClone,
    [switch]$UseSsh,
    [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
[System.Net.WebRequest]::DefaultWebProxy = $null

$JarvisRoot = (Resolve-Path "$PSScriptRoot\..").Path
$CoreDir = Join-Path $JarvisRoot "core"
$CoreSetup = Join-Path $CoreDir "scripts\setup.ps1"
$CoreExe = Join-Path $CoreDir "bin\jarvis-core.exe"
$CoreStartBat = Join-Path $CoreDir "START_CORE.bat"
$ModulesDir = Join-Path $JarvisRoot "modules"
$WorkspacesDir = Join-Path $JarvisRoot "workspaces"
$DocsDir = Join-Path $JarvisRoot "docs"
$ManifestPath = Join-Path $ModulesDir "modules.json"

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "       JARVIS-AUTOMATION-FABRIC - CENTRAL ORCHESTRATOR SETUP    " -ForegroundColor Green
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "Root: $JarvisRoot`n" -ForegroundColor Gray

# 1. Base folder structure & per-module workspaces
Write-Host "[1/6] Ensuring base directory structure & module workspaces..." -ForegroundColor Yellow
foreach ($d in @($CoreDir, $ModulesDir, $WorkspacesDir, $DocsDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
}

if (-not (Test-Path $ManifestPath)) {
    throw "Missing module manifest at $ManifestPath"
}
$manifest = Get-Content $ManifestPath -Raw | ConvertFrom-Json
foreach ($mod in $manifest.modules) {
    $wsPath = Join-Path $WorkspacesDir $mod.workspace_folder
    if (-not (Test-Path $wsPath)) { New-Item -ItemType Directory -Path $wsPath -Force | Out-Null }
    Write-Host "  [OK] Workspace ready: workspaces\$($mod.workspace_folder)" -ForegroundColor Green
}

# 2. Clone or inspect independent module repos (kept cleanly outside parent .git)
Write-Host "`n[2/6] Checking independent module repositories..." -ForegroundColor Yellow
if (-not $SkipModuleClone) {
    foreach ($mod in $manifest.modules) {
        $modDir = Join-Path $ModulesDir $mod.folder
        if (-not (Test-Path $modDir)) {
            $cloneUrl = if ($UseSsh) { $mod.repo_ssh } else { $mod.repo_https }
            if ([string]::IsNullOrWhiteSpace($cloneUrl)) {
                Write-Host "  [LOCAL] modules\$($mod.folder) has no remote git repo configured yet; skipping clone." -ForegroundColor DarkYellow
                continue
            }
            Write-Host "  Cloning '$($mod.folder)' from $cloneUrl..." -ForegroundColor Cyan
            git clone $cloneUrl $modDir
            if ($LASTEXITCODE -ne 0 -and -not $UseSsh -and $mod.repo_ssh) {
                Write-Host "  HTTPS clone failed; retrying via SSH alias $($mod.repo_ssh)..." -ForegroundColor Yellow
                git clone $mod.repo_ssh $modDir
            }
            if ($LASTEXITCODE -ne 0) { throw "Failed cloning module '$($mod.folder)'" }
            Write-Host "  [OK] Cloned modules\$($mod.folder)" -ForegroundColor Green
        } else {
            Write-Host "  [OK] Found modules\$($mod.folder) (independent git repo)" -ForegroundColor DarkGreen
            if ($UpdateModules -and (Test-Path (Join-Path $modDir ".git"))) {
                $dirty = git -C $modDir status --porcelain
                if (-not $dirty) {
                    git -C $modDir pull --ff-only
                } else {
                    Write-Host "  [SKIP] modules\$($mod.folder) has local edits; skipping pull." -ForegroundColor Yellow
                }
            }
        }
    }
}

# 3. Bootstrap Jarvis Core compiler & portable uv toolchain
Write-Host "`n[3/6] Bootstrapping Jarvis Core compiler & toolchain..." -ForegroundColor Yellow
if (-not (Test-Path $CoreSetup)) { throw "Missing Core setup at $CoreSetup" }
& $CoreSetup -SkipOllamaDownload:$true -UpdateRuntimes:$UpdateRuntimes
if ($LASTEXITCODE -ne 0) { throw "Core initial bootstrap failed." }

# 4. Run Portable_Agentic-dev-kit internal setup (also seeds Ollama CUDA + tools)
Write-Host "`n[4/6] Running Portable Agentic Dev Kit setup..." -ForegroundColor Yellow
$kitDir = Join-Path $ModulesDir "Portable_Agentic-dev-kit"
$kitSetup = Join-Path $kitDir "scripts\setup.ps1"
if (Test-Path $kitSetup) {
    $kitArgs = @{}
    if ($AutoApprove -or $SkipModelPrompt -or $CheckOnly) { $kitArgs["SkipModelPrompt"] = $true }
    if ($UpdateRuntimes) { $kitArgs["UpdateRuntimes"] = $true }
    & $kitSetup @kitArgs
    if ($LASTEXITCODE -ne 0) { throw "Portable_Agentic-dev-kit setup failed." }
} else {
    Write-Host "  [WARN] Portable_Agentic-dev-kit setup script not found at $kitSetup" -ForegroundColor Yellow
}

# 5. Refresh Jarvis Core runtime (seeds Ollama CUDA cleanly from Portable Kit) & ensure daemon up
Write-Host "`n[5/6] Syncing Core runtime & ensuring jarvis-core daemon..." -ForegroundColor Yellow
& $CoreSetup -SkipUvDownload:$true
if ($LASTEXITCODE -ne 0) { throw "Core runtime sync failed." }
& $CoreStartBat | Out-Null

# 5b. Run Cloud Router Module setup (Built-in Cloud Router + FreeLLMAPI gateway)
Write-Host "`n[5b/6] Running Cloud Router Module setup..." -ForegroundColor Yellow
$crSetup = Join-Path $ModulesDir "cloud-router\scripts\setup.ps1"
if (Test-Path $crSetup) {
    & $crSetup
    if ($LASTEXITCODE -ne 0) { throw "Cloud Router setup failed." }
}

# 5c. Run CLI Bridge Module setup (Native CLI Escalation Bridge)
Write-Host "`n[5c/6] Running CLI Bridge Module setup..." -ForegroundColor Yellow
$cbSetup = Join-Path $ModulesDir "cli-bridge\scripts\setup.ps1"
if (Test-Path $cbSetup) {
    & $cbSetup
    if ($LASTEXITCODE -ne 0) { throw "CLI Bridge setup failed." }
}

# 5d. Run Plexo Module setup (Headless Multi-NIC Transfer Module)
Write-Host "`n[5d/6] Running Plexo Module setup..." -ForegroundColor Yellow
$plexoSetup = Join-Path $ModulesDir "plexo\scripts\setup.ps1"
if (Test-Path $plexoSetup) {
    & $plexoSetup
    if ($LASTEXITCODE -ne 0) { throw "Plexo setup failed." }
}

# 5e. Run Memory Fabric Module setup
Write-Host "`n[5e/6] Running Memory Fabric Module setup..." -ForegroundColor Yellow
$memSetup = Join-Path $ModulesDir "memory-subsystem\scripts\setup.ps1"
if (Test-Path $memSetup) {
    & $memSetup
    if ($LASTEXITCODE -ne 0) { throw "Memory Fabric setup failed." }
}

# 5f. Run Research Engine Module setup (Python venv, Patchright Chromium, CPU ranking models)
Write-Host "`n[5f/6] Running Research Engine Module setup..." -ForegroundColor Yellow
$resSetup = Join-Path $ModulesDir "research-engine\scripts\setup.ps1"
if (Test-Path $resSetup) {
    $resArgs = @{}
    if ($CheckOnly) { $resArgs["SkipBrowser"] = $true }
    if ($SkipModelDownload -or $CheckOnly) { $resArgs["SkipModels"] = $true }
    & $resSetup @resArgs
    if ($LASTEXITCODE -ne 0) { throw "Research Engine setup failed." }
}

# 6. Run Resonance Audio Engine internal setup (probes hardware via Core, installs .venv-speech + models)
Write-Host "`n[6/6] Running Audio Engine setup..." -ForegroundColor Yellow
$audioDir = Join-Path $ModulesDir "audio-engine"
$audioSetup = Join-Path $audioDir "scripts\setup.ps1"
if (Test-Path $audioSetup) {
    $audArgs = @{}
    if ($AutoApprove) { $audArgs["AutoApprove"] = $true }
    if ($SkipModelDownload) { $audArgs["SkipModelDownload"] = $true }
    if ($CheckOnly) { $audArgs["CheckOnly"] = $true }
    & $audioSetup @audArgs
    if ($LASTEXITCODE -ne 0) { throw "Audio Engine setup failed." }
} else {
    Write-Host "  [WARN] Audio Engine setup script not found at $audioSetup" -ForegroundColor Yellow
}

# Final Core model rescan across all module models/ folders
try {
    $scan = Invoke-RestMethod -Uri "http://127.0.0.1:11440/v1/models/scan" -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 10
    Write-Host "`n================================================================" -ForegroundColor Cyan
    Write-Host "  JARVIS-AUTOMATION-FABRIC SETUP COMPLETE!" -ForegroundColor Green
    Write-Host "  Core indexed $($scan.count) model artifact(s) across domains: $($scan.domains -join ', ')" -ForegroundColor Cyan
    if ($scan.module_model_dirs) {
        $scan.module_model_dirs.PSObject.Properties | ForEach-Object {
            Write-Host "    - $($_.Name) -> $($_.Value)" -ForegroundColor Gray
        }
    }
    Write-Host "================================================================" -ForegroundColor Cyan
} catch {
    Write-Host "`n[DONE] Jarvis-Automation-Fabric setup completed." -ForegroundColor Green
}
