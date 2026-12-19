# Launch the Jarvis desktop app.
#   run.ps1            -> built exe if present, else Tauri dev mode
#   run.ps1 -Build     -> build a release exe/installer
#   run.ps1 -Browser   -> UI only, in the browser (no Rust needed)
param([switch]$Build, [switch]$Browser)
$ErrorActionPreference = "Stop"
$App = (Resolve-Path "$PSScriptRoot\..").Path
$Root = (Resolve-Path "$App\..").Path
$env:JARVIS_ROOT = $Root
$Tc = Join-Path $App ".toolchain"
if (Test-Path (Join-Path $Tc "cargo\bin\cargo.exe")) {
  $env:RUSTUP_HOME = Join-Path $Tc "rustup"
  $env:CARGO_HOME = Join-Path $Tc "cargo"
  $env:PATH = (Join-Path $Tc "cargo\bin") + ";" + $env:PATH
}
Push-Location $App
try {
  if (-not (Test-Path "node_modules")) { npm install --no-audit --no-fund }
  if ($Browser) { npm run dev; return }
  $exe = Join-Path $App "src-tauri\target\release\jarvis.exe"
  if (-not $Build -and (Test-Path $exe)) { Start-Process $exe -WorkingDirectory $Root; return }
  if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Host "[jarvis-ui] Rust not found. Run app\scripts\setup-toolchain.ps1 (portable, local to app\.toolchain)," -ForegroundColor Yellow
    Write-Host "            or use -Browser to preview the UI without the desktop shell." -ForegroundColor Yellow
    exit 1
  }
  if ($Build) { npx tauri build } else { npx tauri dev }
} finally { Pop-Location }
