# Installs a PORTABLE Rust toolchain into app/.toolchain (no global install,
# nothing added to PATH or the registry), matching the fabric's zero-pollution rule.
# Needs the MSVC C++ build tools (Visual Studio Build Tools) for linking on Windows.
$ErrorActionPreference = "Stop"
$App = (Resolve-Path "$PSScriptRoot\..").Path
$Tc = Join-Path $App ".toolchain"
$env:RUSTUP_HOME = Join-Path $Tc "rustup"
$env:CARGO_HOME = Join-Path $Tc "cargo"
New-Item -ItemType Directory -Force $Tc | Out-Null

$cargo = Join-Path $env:CARGO_HOME "bin\cargo.exe"
if (Test-Path $cargo) { Write-Host "[jarvis-ui] Rust toolchain already present at $Tc" -ForegroundColor Green; exit 0 }

$init = Join-Path $Tc "rustup-init.exe"
Write-Host "[jarvis-ui] Downloading rustup-init (official, https://win.rustup.rs/x86_64)..." -ForegroundColor Cyan
Invoke-WebRequest -Uri "https://win.rustup.rs/x86_64" -OutFile $init -UseBasicParsing
& $init -y --no-modify-path --profile minimal --default-toolchain stable
if ($LASTEXITCODE -ne 0) { throw "rustup-init failed ($LASTEXITCODE)" }
Write-Host "[jarvis-ui] Rust installed to $Tc" -ForegroundColor Green
