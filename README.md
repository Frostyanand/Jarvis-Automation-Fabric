# Jarvis-Automation-Fabric

> **Developer & Agent Onboarding:** See [SETUP_GUIDE.md](SETUP_GUIDE.md) for the full architecture, multi-repository separation rules, central `SETUP.bat` bootstrap flow, Core broker APIs, and module MCP connections.

**Jarvis-Automation-Fabric** is the central, zero-global-install orchestration hub that unifies independent AI microservice repositories under one local runtime broker (**`core/`**) and isolated workspace system (**`workspaces/`**):

- **Core Resource Broker (`core/`):** Hardware probe (`CPU` / `RAM` / `NVIDIA VRAM`), per-module `models/` auto-discovery (`agentic-coding`, `audio-engine`), dynamic Ollama/`llama-server` leasing, `ProtectedP0` priority locks (`409 busy_with_p0`), `min_ram_mb` admission control, and portable `uv.exe` + Python provisioning.
- **Pluggable Microservice Modules (`modules/`):** Cloned from their own independent GitHub repositories via [modules/modules.json](modules/modules.json) (never nested as `.git` submodules/gitlinks in this repo):
  - **`modules/Portable_Agentic-dev-kit/`** ([Portable-Agentic-Dev-Kit](https://github.com/Frostyanand/Portable-Agentic-Dev-Kit)) — Local LLM & OpenCode autonomous coding agent + QA kit.
  - **`modules/audio-engine/`** ([Resonance-Audio-Engine](https://github.com/Frostyanand/Resonance-Audio-Engine)) — Hardware-adaptive live voice, expressive cloning, outbound telephony, meeting diarization & music/SFX engine.

## Quick Start
```powershell
git clone https://github.com/Frostyanand/Jarvis-Automation-Fabric.git
cd Jarvis-Automation-Fabric
.\SETUP.bat
```
Then check system-wide health with `CHECK.bat`, start services with `START.bat`, or stop everything cleanly with `STOP.bat`.
