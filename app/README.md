# Jarvis Interface (`app/`)

The desktop chat app for Jarvis-Automation-Fabric. It's built with Tauri 2 (a small Rust shell around the OS webview) and React, and runs on Windows, macOS and Linux.

## Run

| Command | What it does |
| :--- | :--- |
| `JARVIS.bat` (repo root) | Opens the app. The app then boots Core, memory and the essential modules. |
| `app\scripts\run.ps1 -Browser` | Runs the UI only, in the browser, with a mock agent. No Rust needed. |
| `app\scripts\setup-toolchain.ps1` | One-time install of a **portable** Rust into `app\.toolchain` (no global install). |
| `app\scripts\run.ps1 -Build` | Builds a release `jarvis.exe` plus an installer. |

## Modes
- **Command**: the master agent console. A particle core visual (canvas 2D, no WebGL) with HUD rings, module satellites that light up when work is delegated, live telemetry cards (Core `:11440`, simulated until Core answers) and delegation cards.
- **Companion**: a warm, safe chat with *Mira* (rename in Settings). The Cozy Room scene is original hand-built SVG (MIT). Her poses follow the chat:
  `idle (sleeping / music / scrolling / reading)` → `notified` → `reading` → `thinking` → `typing` → `sent` → back to idle.

## Models (live)
Each mode runs a local model, set in `app/runtime.json`:

| Mode | Model | Where it lives | On a 6 GB RTX 4050 |
| :--- | :--- | :--- | :--- |
| Command | Ornith 1.5 9B Uncensored (Q4_K_M), with thinking on | the Portable kit's own `models/` | 100% GPU, 5.0 GB, 8K ctx, about 22–36 tok/s |
| Companion | Gemma 4 E4B (Q4_K_M), tagged `mira-gemma4:e4b` | `app/models/ollama` (outside the kit) | 100% GPU, 3.0 GB, 8K ctx, about 42–50 tok/s |

How it runs:
- **Jarvis Core owns the model runtime.** The Rust shell (`src-tauri/src/runtime.rs`) calls Core's `POST /v1/runtime/acquire` with the tag, `models_dir`, an optional `gguf_path`, `vram_est_mb` and `preload: true`.
- Core checks VRAM and RAM, grants the lease (priority 70, full GPU when it fits), starts an isolated Ollama worker from `core/runtime/ollama`, imports the GGUF on first use, preloads the weights into VRAM and reports the real VRAM use.
- Chat streams from that worker. The lease is heartbeated while the app runs and released when it exits. No module code is involved.
- Command's Ornith model still lives in the Portable kit's `models/` folder, and Core simply serves it from there. Point `models_dir` elsewhere when the master agent gets its own models.
- Only one model is resident at a time. When you switch modes, the other model is evicted after **5 s** (`swap_delay_sec`), so a quick flip back costs nothing. Sending a message during the wait swaps immediately.
- System prompts are in `app/prompts/` (`mira.md`, `jarvis.md`) and are re-read on every message. Jarvis's prompt gets live Core state (VRAM, RAM, modules) injected. Mira's gets her current activity and the local time.
- The browser preview (`run.ps1 -Browser`) still uses the mock backend.

## The master's capability layer (live)
Command mode acts through the fabric's modules via a registry, protocols and skills; see `registry/README.md` at the Jarvis root.
- **Registry** (`registry/capabilities`, `registry/mcp`): every module tool the master may use, with permission class and async behaviour. The prompt only carries a ~400-token index; `<read>` loads a domain or one tool card, `<call>` runs it.
- **Protocols** (`src/lib/brain/`): validation against each module's own schema, locked values, path provenance (paths must be ones you named), one call per reply, per-turn limits, an approval gate (`safe` runs, `costly` asks once, `external` always asks), and a taint rule so web or transcript text can never trigger a costly call.
- **Skills** (`registry/skills/*/SKILL.md`): guidance chosen by code from trigger patterns (master), injected into prompts for CLI and coding agents, or read by the research engine's planner and writer.
- **Transport**: modules are reached through their own MCP servers by a small stdio client in the Rust shell (`src-tauri/src/mcp.rs`); servers start on first use and stop after 10 idle minutes.
- **Memory seam**: `Brain.setMemory({recall, capture})`; until it is set the prompt says there is no long-term memory.
- Checks: `node scripts/brain-unit.mjs` (offline), `node scripts/capability-e2e.mjs [--costly]` (real modules), `node scripts/master-e2e.mjs [--costly]` (real master model + modules), `node scripts/research-e2e.mjs` (web research flow).

## Wiring it up later
- **Agent**: `tauriBackend` in `src/lib/runtime.ts` implements `AgentBackend` (events: `thinking`, `delta`, `delegation`, `followup`, `done`, `error`); both modes drive their animations from these events.
- **Boot / memory subsystem**: add a step to `app/boot.json` (`port`, `health_path`, `start` script). The shell launches it and the boot screen waits for it.
- **New companion characters**: any renderer that accepts `SceneProps` (`phase`, `activity`, …) can replace `CozyRoom`. That includes future Rive, Live2D or VRM adapters.
- **Mic**: `Composer.tsx` holds the placeholder; connect it to audio-engine.

## Weight
About 66 KB of gzipped JS. Ambient animation is CSS only, the core canvas drops to 30 fps when idle and pauses when the window is hidden, and *Reduce motion* in Settings turns off the ambient loops.
