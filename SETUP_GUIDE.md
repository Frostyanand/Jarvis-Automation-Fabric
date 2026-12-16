# Jarvis-Automation-Fabric — Central Orchestrator Setup & Architecture Guide

This guide explains how **Jarvis-Automation-Fabric** orchestrates multiple independent AI microservice repositories through one shared **Core broker (`core/`)** and isolated **`workspaces/`**, without ever polluting the host Windows OS or causing nested-Git submodule loops.

---

## 1. Directory & Multi-Repo Architecture

```text
Jarvis-Automation-Fabric/               <-- THIS REPOSITORY
├── .gitignore                          <-- Strictly ignores modules/*/, core binaries, and workspaces/*
├── SETUP.bat / START.bat / STOP.bat / CHECK.bat
├── README.md / SETUP_GUIDE.md
├── docs/
│   └── Audio_Intelligence_Engine_Research.md
├── scripts/
│   ├── setup.ps1                       <-- Central bootstrapper (calls all module setups!)
│   ├── start.ps1 / stop.ps1 / check.ps1
├── core/                               <-- Shared Hardware Probe, Model Scanner & Runtime Broker (:11440)
│   ├── SETUP.bat / START_CORE.bat / STOP_CORE.bat / CHECK_CORE.bat
│   ├── scripts/src/JarvisCore.cs
│   ├── bin/jarvis-core.exe             <-- Built by SETUP.bat
│   ├── runtime/ollama/                 <-- Seeded automatically from Portable_Agentic-dev-kit\runtime
│   ├── toolchain/uv.exe + python/      <-- Portable Python manager for all Python modules
│   └── tools/{sqlite3.exe, rg.exe}
├── modules/
│   ├── modules.json                    <-- Registry of independent module repos & setup entrypoints
│   ├── Portable_Agentic-dev-kit/       <-- Independent Git repo (Frostyanand/Portable-Agentic-Dev-Kit)
│   │   ├── models/                     <-- Owns its LLM blobs/manifests/imports/
│   │   └── .git/                       <-- Managed inside module repo ONLY (ignored by Jarvis-Automation-Fabric!)
│   └── audio-engine/                   <-- Independent Git repo (Frostyanand/Resonance-Audio-Engine)
│       ├── models/                     <-- Owns its VAD/ASR/TTS/Diarization/Music weights
│       └── .git/                       <-- Managed inside module repo ONLY (ignored by Jarvis-Automation-Fabric!)
└── workspaces/                         <-- Isolated task artifacts, SQLite DBs & temp data per module
    ├── agentic-dev-kit/
    └── audio-engine/
```

### Why Nested Module `.git` Folders Are Ignored
Each folder under `modules/` (except `modules/modules.json` and `modules/.gitkeep`) is excluded in root `.gitignore` (`modules/*`).  
This guarantees:
1. Committing in `Jarvis-Automation-Fabric` **never creates `160000` submodule gitlinks** or duplicate change loops when you work inside an individual module repo.
2. You can develop, commit, and push inside `modules/Portable_Agentic-dev-kit/` or `modules/audio-engine/` independently on any PC, while `Jarvis-Automation-Fabric` cleanly clones/wires them together via `modules/modules.json` + `SETUP.bat`.

---

## 2. Host Prerequisites (Zero Global Installs)

- **OS:** Windows 10 or Windows 11 (64-bit / x64).
- **Built-in Windows Tools:** PowerShell 5.1+ and `.NET Framework 4.x csc.exe` (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`).
- **Git:** Standard Git for Windows (`git` on PATH, HTTPS/SSH configured for GitHub).
- **Hardware:** Works across CPU-only PCs, `4–8 GB` VRAM laptops (`laptop_6gb`), `10–18 GB` (`mid_12gb`), and `20+ GB` workstations (`workstation_24gb`).

---

## 3. Central Setup Flow (`SETUP.bat`)

Run **`SETUP.bat`** from the root of `Jarvis-Automation-Fabric`:
```powershell
.\SETUP.bat
```
What `scripts\setup.ps1` does automatically in order:
1. **Creates Base Structure:** Initializes `core/`, `modules/`, `workspaces/`, `docs/`, plus each module's dedicated subfolder under `workspaces/` (`agentic-dev-kit`, `audio-engine`).
2. **Clones Missing Module Repos (`modules/modules.json`):** Any module missing from `modules/<folder>/` is cloned cleanly into its own independent Git repository (`-UseSsh` to prefer `repo_ssh`; `-UpdateModules` to `git pull --ff-only` clean existing repos).
3. **Bootstraps `core/` Compiler & `uv.exe`:** Compiles `core\bin\jarvis-core.exe` and installs portable `core\toolchain\uv.exe`.
4. **Runs `Portable_Agentic-dev-kit` Setup:** Downloads/verifies OpenCode CLI, Ollama + CUDA libraries, C# Tool Proxy / QA Kit / MCP server, prompts for starter coding models (or auto-imports `.gguf`s from `models\imports\`), and verifies `workspaces\agentic-dev-kit`.
5. **Seeds Core Shared Runtime:** Copies `Portable_Agentic-dev-kit\runtime` -> `core\runtime\ollama` (avoiding duplicate 600+ MB downloads) + `sqlite3.exe` & `rg.exe`, then starts `jarvis-core.exe` on `http://127.0.0.1:11440`.
6. **Runs `audio-engine` Setup:** Probes host hardware via Core, provisions isolated `.venv-speech` via `core\toolchain\uv.exe`, recommends and downloads approved speech models for that system into `modules\audio-engine\models\`, locks `config\active_profile.json`, and creates `workspaces\audio-engine`.
7. **Triggers Full Core Scan:** `jarvis-core` scans every module's internal `models/` folder and builds `core\state\models_index.json`.

### Scripted Setup Options
```powershell
# Non-interactive automated setup on a new machine:
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -AutoApprove

# Pull clean updates for all module repos before re-running setups:
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -UpdateModules -AutoApprove -SkipModelDownload

# Use SSH URLs (`git@github-Frostyanand:...`) when cloning modules on a fresh box:
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -UseSsh -AutoApprove
```

---

## 4. How Core Connects & Arbitrates Modules

- **`GET /v1/system/hardware`** — Reports live CPU, RAM (`total_ram_mb`, `free_ram_mb`), NVIDIA GPU VRAM, and recommended `audio_tier` / context sizes.
- **`GET /v1/models`** (`POST /v1/models/scan`) — Dynamically discovers every `modules/<name>/models/` directory and maps `domain` + `ollama_models_dir`:
  - `agentic-coding` -> `modules\Portable_Agentic-dev-kit\models`
  - `audio-engine` -> `modules\audio-engine\models`
- **`POST /v1/runtime/acquire` & `/v1/runtime/release`:**
  - Provisions isolated `ollama` instances on `11451..11489` pointing `OLLAMA_MODELS` directly to the caller's module `models/` folder.
  - Enforces **`ProtectedP0` (`priority >= 90`)** so live voice (`priority=95`) or active outbound phone calls (`priority=98`) block `exclusive` preemption (`409 busy_with_p0`) instead of crashing or losing audio mid-sentence.
  - Enforces **`min_ram_mb`** admission (`409 insufficient_ram`) so oversized heavy jobs defer cleanly (`needs_user_action`) when host RAM is low.

---

## 5. Daily Orchestration Commands

| Command | Action |
|---|---|
| `.\SETUP.bat` | Full base + module clone + Core + module dependencies & workspace bootstrap |
| `.\START.bat` | Starts `jarvis-core` (`:11440`) and essential services (`cloud-router`); keeps heavy modules (`audio-engine`) asleep on demand |
| `.\CHECK.bat` | Runs Core status + Portable Kit 7-point check + Cloud Router + Audio Engine diagnostics |
| `.\STOP.bat` | Cleanly stops all Core-supervised services, leases, Portable Kit (`11435`/`11436`), Cloud Router, Audio Engine (`11460`) & Core (`11440`) |
| `core\MCP_SERVER.bat` | Central Core Supervisor MCP (`core_status`, `list_modules`, `ensure_module`, `stop_module`, `evict_idle_modules`, `list_events`, `call_module_http`) |
| `modules\cloud-router\MCP_SERVER.bat` | Dual-engine Cloud LLM Router MCP (`router_status`, `route_chat`, `route_coding`, `route_fusion`, `freellmapi_mcp`) |
| `modules\Portable_Agentic-dev-kit\MCP_SERVER.bat` | Stdio MCP endpoint for autonomous local or cloud coding tasks (`run_agent_task` supports `backend=local\|cloud\|auto`) |
| `modules\audio-engine\MCP_SERVER.bat` | Stdio MCP endpoint for voice, cloning, calls, meetings & music/SFX (auto-wakes via Core if asleep) |
| `modules\audio-engine\PTT_CHAT.bat` | Interactive Push-to-Talk mic chat backed by local Core Ollama LLM |

### Core On-Demand Module Supervision & Idle Eviction
- Heavy modules marked `"startup": "on_demand"` in `modules/modules.json` stay **stopped (0 RAM / 0 VRAM)** until requested via Core:
  - `POST /v1/services/<module>/ensure` wakes a module on demand under a per-module startup lock and RAM check.
  - `ANY /modules/<module>/<path>` transparently wakes `<module>`, forwards HTTP/SSE traffic, tracks `active_requests`, and refreshes `last_used_utc`.
  - Core's 10-second background reaper automatically expires stale runtime leases (`unload` / `keep_alive=0`) and safely evicts idle `on_demand` workers once `idle_ttl_sec` elapses (`GET /v1/services`, `GET /v1/events`).
