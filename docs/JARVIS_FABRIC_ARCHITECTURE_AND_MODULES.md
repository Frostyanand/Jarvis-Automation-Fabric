# Jarvis-Automation-Fabric — Complete System & Module Architecture Reference

> **Purpose of this Document:** Complete technical and architectural reference for **Jarvis-Automation-Fabric** (`Jarvis-Automation`), covering core design philosophies, host/resource management (`core/`), all 4 independent microservice modules (`modules/*`), end-to-end execution flows, port maps, and extension patterns—structured specifically for researching and designing future modules and Master-agent integrations.

---

## 1. What Is Jarvis-Automation-Fabric?

**Jarvis-Automation-Fabric** is a **Windows-first, zero-global-install, modular local-and-cloud AI operating fabric**. Rather than building a monolithic assistant or tightly coupled framework, it acts as a lightweight **central orchestrator, hardware/VRAM broker, and module registry** uniting completely independent AI microservice repositories under one roof:

1. **Zero-Host-Pollution Infrastructure (`core/`):** Compiles with built-in `.NET Framework 4.x csc.exe`, provisions its own isolated Ollama/CUDA runtime, portable `uv.exe` + Python interpreters, `sqlite3.exe`, and `rg.exe`. Never touches default Ollama port `11434`, global Python environments, or the Windows Registry.
2. **Plug-and-Play Multi-Repo Modules (`modules/*`):** Every capability module (`cloud-router`, `Portable_Agentic-dev-kit`, `audio-engine`, `cli-bridge`) lives in its **own independent GitHub repository** (`Frostyanand/*`). Parent `.gitignore` excludes `modules/*/` (except `modules/modules.json`) so there are zero nested `.git` submodule conflicts (`160000` gitlinks), yet a single `SETUP.bat` clones and wires the whole system automatically.
3. **Stateless Workers + Isolated Persistent Workspaces (`workspaces/*`):** Modules hold their own model weights locally under `modules/<name>/models/`, while all runtime databases, task outputs, job logs, and state live strictly under `workspaces/<workspace_folder>/`. Workers can be started lazily on demand and safely evicted when idle without losing continuity.
4. **Protocol-First Interoperability (HTTP + SSE + Stdio MCP):** Every module exposes clean local HTTP/SSE APIs **and** a first-class stdio JSON-RPC 2.0 `MCP_SERVER.bat` portal so a central **Master Agent**, IDE harness, or headless script can invoke any capability uniformly.

---

## 2. Core Design Philosophies

| Principle | How It Is Enforced Across the Fabric |
| :--- | :--- |
| **Strict Responsibility Boundary** | `core/` handles **infrastructure only** (hardware probe, VRAM/RAM admission control, model directory scanning, Ollama/uv provisioning, on-demand service waking/eviction). All inference logic, UI, and task execution live inside `modules/*`. |
| **Hardware-Adaptive Tiering (4–6 GB VRAM Laptop Ready)** | Designed around constrained consumer hardware (e.g., 6 GB RTX 4050 + 16 GB RAM) up to 24+ GB workstations (`T0`–`T4` / `laptop_6gb`, `mid_12gb`, `workstation_24gb`). Automatically scales `num_ctx`, parallel slots, CPU+GPU hybrid offload, and concurrency. |
| **Priority & Lease Protection (`ProtectedP0`)** | Real-time/human-facing workloads (live voice `priority=95`, outbound telephony `priority=98`) carry `ProtectedP0` leases that block lower-priority tasks (`409 busy_with_p0`). Long-running background tasks (`cli-bridge`, `audio-engine`) hold heartbeated leases so Core's idle reaper never kills active work. |
| **On-Demand Lazy Loading & Idle Eviction** | Only ultra-light essential infrastructure (`cloud-router` on `:11437`, ~128 MB RAM, 0 VRAM) boots on `START.bat`. Heavy modules (`audio-engine`, `agentic-dev-kit`, `cli-bridge`) stay asleep at **0 RAM / 0 VRAM** until requested via Core (`/v1/services/<id>/ensure` or `/modules/<id>/...`), then evict cleanly after `idle_ttl_sec` (default `300s`). |
| **Standalone + Fabric Portability** | Every module checks whether it is inside `Jarvis-Automation-Fabric` (using outer `../../core` and `../../workspaces/<id>`) or cloned standalone (falling back to sibling/embedded `./core` and `./workspace`). |
| **Policy-Compliant Multi-Tier Routing** | Free cloud API gateways (`cloud-router`) use **user-supplied API keys only** (never OAuth token scraping/spoofing). Frontier subscription CLIs (`claude`, `codex`, `agy`) are invoked strictly through **official vendor CLIs** (`cli-bridge`) under native OS auth. |
| **Workspace-First Sandboxing** | Coding agents (`Portable_Agentic-dev-kit`, `cli-bridge`) default to **workspace-confined edits** (`workspace` mode). External files are inspected read-only or explicitly staged; Master decides what artifacts leave the sandbox. |
| **Multi-Layer KV Cache & Context Discipline** | Local inference forces Flash Attention (`OLLAMA_FLASH_ATTENTION=1`) and quantized KV cache (`q8_0`), avoids invalidating prompt prefixes during utility prompts, and prunes stale tool outputs beyond the latest 6 calls. |

---

## 3. Repository & Directory Topology

```text
Jarvis-Automation/                          <-- Root Fabric Repo
├── SETUP.bat / START.bat / STOP.bat / CHECK.bat
├── README.md / SETUP_GUIDE.md
├── docs/
│   └── JARVIS_FABRIC_ARCHITECTURE_AND_MODULES.md
├── scripts/
│   ├── setup.ps1                           <-- Clones missing modules from modules.json & bootstraps all
│   ├── start.ps1                           <-- Starts Core (:11440) & essential services (cloud-router)
│   ├── stop.ps1                            <-- Clean shutdown across all modules + Core
│   └── check.ps1                           <-- Full-stack hardware & health diagnostics
├── core/                                   <-- Infrastructure Broker (:11440)
│   ├── SETUP.bat / START_CORE.bat / STOP_CORE.bat / CHECK_CORE.bat / MCP_SERVER.bat
│   ├── scripts/src/JarvisCore.cs           <-- Compiled via .NET 4.x csc.exe -> bin/jarvis-core.exe
│   ├── runtime/ollama/                     <-- Shared portable Ollama + CUDA runtime
│   ├── toolchain/uv.exe + python/          <-- Portable Python toolchain
│   ├── tools/                              <-- sqlite3.exe, rg.exe
│   └── state/                              <-- models_index.json, leases & ledger state
├── modules/
│   ├── modules.json                        <-- Canonical module registry, git URLs, ports & TTL policies
│   ├── cloud-router/                       <-- Module 1: Jarvis-Cloud-Router (:11437 / :3001)
│   ├── Portable_Agentic-dev-kit/           <-- Module 2: Portable-Agentic-Dev-Kit (:11435 / :11436)
│   ├── audio-engine/                       <-- Module 3: Resonance-Audio-Engine (:11460)
│   └── cli-bridge/                         <-- Module 4: Jarvis-CLI-Bridge (:11443)
└── workspaces/                             <-- Isolated per-module runtime state, DBs & job outputs
    ├── cloud-router/
    ├── agentic-dev-kit/
    ├── audio-engine/
    └── cli-bridge/
```

### Fixed Port Allocation Map

| Component / Module | Port(s) | Startup Policy | Notes |
| :--- | :---: | :--- | :--- |
| **Jarvis Core Broker (`core`)** | `11440` | Explicit / On `START.bat` | Hardware telemetry, model scan, leases, service proxy |
| **Jarvis Core Ollama Workers** | `11451–11489` | Leased per request | Isolated `OLLAMA_MODELS` pointing at owning module's `models/` |
| **Cloud Router (Built-in C#)** | `11437` | `essential` (`idle_ttl_sec: 0`) | Always-on lightweight multi-dialect router + Monochrome UI |
| **Cloud Router (FreeLLMAPI)** | `3001` | Co-started with `cloud-router` | Node/TypeScript SQLite gateway + Streamable HTTP `/mcp` |
| **Portable Kit Standalone Ollama** | `11435` | `task_worker` | Used only in standalone local mode (`11434` never touched) |
| **Portable Kit Tool-Call Proxy** | `11436` | `task_worker` | Local C# proxy normalizing small-model `<tool_call>` & sampling |
| **CLI Bridge Daemon (`cli-bridge`)** | `11443` *(scan 11443–11449)* | `on_demand` (`idle_ttl_sec: 300`) | Async native CLI runner (`claude`, `codex`, `agy`), SSE/HTTP |
| **Resonance Audio Studio** | `11460` | `on_demand` (`idle_ttl_sec: 300`) | FastAPI + multi-engine speech/ASR/music/telephony host |

---

## 4. Core Broker (`core/` — Port `11440`)

**Source:** [`core/scripts/src/JarvisCore.cs`](../core/scripts/src/JarvisCore.cs) | **MCP Portal:** `core/MCP_SERVER.bat`

### Core Capabilities
1. **Hardware Discovery (`GET /v1/system/hardware`):** Probes OS, CPU logical cores, total/free RAM, pagefile, disk space, NVIDIA GPU (`nvidia-smi`), VRAM free/total, and active compute processes; outputs policy tiers and recommended `compact_model_ctx`, `mid_14b_ctx`, `num_parallel`, and `audio_tier`.
2. **Dynamic Per-Module Model Indexing (`POST /v1/models/scan`, `GET /v1/models`):** Scans `modules/*/models/` (or root `./models` in standalone mode) and builds `core/state/models_index.json` mapping domains (`agentic-coding`, `audio-engine`) to artifacts and sizes.
3. **VRAM/RAM-Aware Leasing (`/v1/runtime/acquire`, `heartbeat`, `report`, `release`, `snapshots`, `restore`, `stop-all`):**
   - Spawns/reuses `ollama` (`11451–11489`), `llama-server`, `gpu-slot`, or `managed-worker` leases.
   - Enforces `min_ram_mb` admission control (`409 insufficient_ram`) and `ProtectedP0` (`priority >= 90`) preemption blocking (`409 busy_with_p0`).
   - Takes snapshots before evicting lower-priority workloads so callers can inspect/restore state.
   - **Model serving for any caller:** `acquire` also accepts `models_dir` (any Ollama store, inside a module or not), `gguf_path` (a raw `.gguf` imported once into `models_dir`) and `preload: true`. With `preload`, Core loads the weights into VRAM after the lease is granted, outside its lock, and returns `preload.{load_sec, vram_mb, gpu_pct}`. Modules never ship or launch their own Ollama: they ask Core.
4. **On-Demand Service Supervisor & Reverse Proxy:**
   - `/v1/services` — Live module status, health, active requests/leases, `idle_remaining_sec`, wake/eviction counters.
   - `POST /v1/services/ensure-essential` — Boots `essential` modules (`cloud-router`).
   - `POST /v1/services/<id>/ensure`, `/touch`, `/stop` — Lazy wake (with per-module lock & RAM check), idle timer reset, and graceful stop.
   - `POST /v1/services/evict-idle` — Reaps idle `on_demand` modules whose `idle_ttl_sec` expired and have 0 active requests/leases.
   - `ANY /modules/<id>/<path>` (or `/v1/modules/<id>/<path>`) — **Transparent waking reverse proxy** supporting HTTP and SSE streaming while tracking active request counts.
5. **Core MCP Tools (`core/MCP_SERVER.bat`):** `core_status`, `list_modules`, `ensure_module`, `stop_module`, `evict_idle_modules`, `list_events`, `call_module_http`, `list_models`, `release_runtime`.

---

## 5. Module Catalog & Deep Dive

### Module 1: `cloud-router` (`Jarvis-Cloud-Router`)
* **Repo:** `https://github.com/Frostyanand/Jarvis-Cloud-Router.git`
* **Startup Policy:** `essential` (Always ready after `START.bat`, `min_ram_mb: 128`, `requires_gpu: false`)
* **Role:** Central dual-engine **multi-provider, multi-key cloud LLM & multimodal API gateway** giving every module and agent reliable, rate-limit-resilient cloud inference across free & paid keys.

#### Architecture & Dual Engines
1. **Built-in Cloud Router (`modules/cloud-router/builtin-router/CloudRouterProxy.cs` -> `:11437`)**
   - Zero-dependency `.NET 4.0` C# HTTP proxy + Monochrome Web Control GUI (`CLOUD_CONFIG.bat` -> `http://127.0.0.1:11437/`).
   - **Multi-Dialect Inbound Translation:** Accepts OpenAI `/v1/chat/completions`, OpenAI Responses `/v1/responses`, Anthropic `/v1/messages` (+ `/count_tokens`), Native Gemini `/v1beta/models/*`, minimal Ollama (`/api/chat`, `/api/tags`, `/api/embed`), OpenAI `/v1/embeddings`, `/v1/rerank`, `/v1/audio/speech`, `/v1/audio/transcriptions`, `/v1/videos/generations`, and **`POST /route/<slug>`** capability endpoints.
   - **Outbound Provider Support:** OpenAI-compatible (OpenRouter, Groq, DeepSeek, NVIDIA NIM, Cerebras, Together, Fireworks, Requesty, Vaaya, Gonka Broker, AxForge, Cloudflare, Vercel AI Gateway, Z.ai, Kilo Code, etc.), Native Anthropic, Native Gemini `v1beta`, Azure OpenAI, Cohere, Jina, and custom endpoints.
   - **Multi-Account Keys & Model Grouping:** Manage multiple API keys per provider with account descriptions, roll over model configurations across keys, club equivalent models across platforms for capacity tracking, toggle keys or individual model routes on/off, and inspect modality suitability (`chat`, `coding`, `embeddings`, `rerank`, `transcription`, `tts`, `video`, plus `text`/`image`/`audio`/`video`/`document` I/O flags).
   - **Intelligent Routing & Resilience:**
     - **Routing Algorithms:** Priority Waterfall (*Best Response First*), Round Robin, Lowest Latency (rolling 50-request latency & delivery-guarantee telemetry), Exploration Bandit / Complexity-Aware routing (`low` -> cheaper/faster tiers first; `medium`/`high`/`xhigh` -> flagship reasoning tiers first).
     - **Modality Filtering:** Inspects request payloads (audio, image, document) and restricts candidate routes to models supporting those exact inputs/outputs.
     - **Named Endpoint Slugs + Custom Endpoints:** Built-in `chat`, `coding`, `embeddings`, `rerank`, `tts`, `transcription`, `video`, `fusion`, plus user-defined custom slugs exposed dynamically as MCP tools.
     - **Production Hardening:** Key-rotation vs cross-model failover (rate-limit `429` rotates keys of same model; timeouts cascade down tiers), intra-attempt `400/422` parameter self-healing, provider infra circuit breaker, dead-model auto-retirement, fidelity-gated context compaction, loop deadlock guard, and deterministic cache.
2. **FreeLLMAPI Gateway (`modules/cloud-router/freellmapi/` -> `:3001`)**
   - Node.js/TypeScript gateway seeded cleanly from `config/cloud_tiers.json` (`seed-freellmapi.mjs`).
   - SQLite WAL storage (`freeapi.db`) with sliding-window RPM/TPM/RPD quota tracking, early SSE keepalives, response caching, Anthropic/OpenAI translation, and built-in Streamable HTTP MCP (`POST /mcp`).

#### Exposed MCP Tools (`modules/cloud-router/MCP_SERVER.bat`)
* `router_status`, `route_list_endpoints`, `route_chat`, `route_coding`, `route_fusion`, `route_embeddings`, `route_rerank`, `route_audio`, `route_invoke`, `freellmapi_mcp`, plus dynamically registered `route_<custom_slug>` tools. Every tool accepts `router: "builtin" | "freellmapi" | "auto"`.

---

### Module 2: `Portable_Agentic-dev-kit` (`Portable-Agentic-Dev-Kit`)
* **Repo:** `https://github.com/Frostyanand/Portable-Agentic-Dev-Kit.git`
* **Startup Policy:** `task_worker` (`port: 0`, `min_ram_mb: 512`, `protected_if_active_lease: true`, `idle_ttl_sec: 300`)
* **Role:** Self-contained, sandboxed **autonomous coding, full-stack TDD, API/DB testing, headless browser QA, and deep web research worker** capable of running completely offline (local Ollama) or backed by cloud APIs.

#### Three Operating Pathways Inside the Kit
1. **Pathway 1 — Local Agentic Coding (`RUN_AGENT_LOCAL.bat` & `RUN_CHAT.bat`):**
   - Acquires a Core Ollama lease (`11451–11489`) or launches isolated standalone Ollama (`:11435`) with `OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0`, hardware-adaptive `num_ctx` (`8K–64K`), auto-imported `.gguf`s (`models/imports/`), and dual profiles (e.g., `qwen3.5:9b` fast vs `-think`).
   - Routes OpenCode (`v2.4.4`) through C# `ollama-tool-proxy.exe` (`:11436`), which prunes tool schemas down to 7 core tools (`read, write, edit, glob, grep, shell, question`), strips `<think>` overhead on background utility calls, normalizes Qwen XML/JSON `<tool_call>` payloads into valid SSE streams, and prunes tool history beyond the latest 6 calls to keep KV prefix cache warm.
   - Generates `REPO_MAP.md` (AST/regex symbol index) and maintains persistent per-workspace `PLAN.md`, `TASKS.md`, and `NOTES.md`.
   - Includes **Quick Terminal One-Liners** (`QUICK_TERMINAL_COMMANDS.txt`) for inline VS Code/terminal coding in the current directory.
2. **Pathway 2 — Unrestricted Cloud OpenCode (`RUN_AGENT_CLOUD.bat`):**
   - Launches unrestricted OpenCode (`opencode_cloud`) with subagents (`@explore`, `@general`), skills, browser QA, and search MCP, pointed at either `cloud-router` (`builtin` / `freellmapi`) or a standalone user key via `agent/config/api_config.json`.
3. **Pathway 3 — Isolated Claude Code Cloud Harness (`-Harness claude_code`):**
   - Runs an isolated bundled `@anthropic-ai/claude-code` (`v2.1.349`) inside `agent/claude_code/` using `CLAUDE_CONFIG_DIR=agent/config/claude_cloud` + `ANTHROPIC_BASE_URL` pointed into `:11437` / `:3001`, keeping your global OS `~/.claude` untouched.

#### Bundled Sandboxed Toolchain & QA Engine (`agent/bin/`)
* `safe-shell.exe`: Confines writes/execs strictly to target workspace; blocks OS-destructive commands; exposes `read-external`, `find-external`, `copy-in`.
* `qa-env.exe`: Non-blocking background dev-server launcher with port polling, log error filtering, and clean process-tree teardown.
* `qa-api.exe` & `qa-db.exe` (`sqlite3.exe`): Per-project `qa.db` storing test accounts, fixtures, Bearer tokens, REST assertions, and test run history.
* `agent-browser.exe` (`v0.45.0`): Fast headless Chromium/Edge automation via compact ARIA `@eN` snapshots, batch actions, JS console/error capture, and network inspection (pauses cleanly on CAPTCHAs/anti-bot gates).

#### Exposed MCP Tools (`modules/Portable_Agentic-dev-kit/MCP_SERVER.bat`)
* **Autonomous Coding:** `run_agent_task` (supports `backend: "local" | "cloud" | "auto"`, `harness: "opencode" | "claude_code" | "auto"`, `router_engine: "builtin" | "freellmapi" | "auto"`, `runtime_preference`), `inspect_task_result`, `list_models`, `portable_status`, `portable_stop`.
* **Sandboxed Host & Shell:** `read_external`, `find_external`, `copy_to_workspace`, `run_safe_command`.
* **Full-Stack QA & Browser:** `qa_env_control`, `qa_api_call`, `qa_api_suite`, `qa_db_op`, `qa_browser_cmd`.
* **Live Web Research:** `web_search` (Tavily/Exa/Brave/Serper + zero-key DuckDuckGo/Bing fallback), `web_fetch` (Firecrawl + HTML-to-markdown/text with pagination), `deep_web_research` (multi-query concurrent research).

---

### Module 3: `audio-engine` (`Resonance-Audio-Engine`)
* **Repo:** `https://github.com/Frostyanand/Resonance-Audio-Engine.git`
* **Startup Policy:** `on_demand` (`port: 11460`, `idle_ttl_sec: 300`, `min_ram_mb: 768`, `protected_if_active_lease: true`)
* **Role:** Complete **hardware-adaptive local voice, speech-to-text, voice cloning/design, live duplex conversation, meeting diarization, dubbing, outbound telephony, and music/SFX synthesis** studio (`backend/studio/*` + FastAPI `:11460`).

#### Engine & Studio Capabilities
* **Multi-Engine Speech & Audio Backends (`backend/engines/`):** `omnivoice_gguf`, `omnivoice_subprocess`, `cosyvoice_gguf`, `cosyvoice_subprocess`, `whisper_cpp`, `audiocpp`, `pockettts`, `supertonic3`, `indextts`, `dots_tts`, `ming_tts`, `voxcpm2_subprocess`, `moss_tts_v15`, `moss_tts_nano_subprocess`, `moss_sfx`, `confucius4`, plus `_acestep15_repo` (music) and `_asr_sidecar`.
* **Adaptive Studio Control Plane (`backend/studio/api_v1.py`):**
  * **Hardware & Capability Resolution:** `/hardware`, `/capabilities`, `/capabilities/{cap}/resolve`, `/models/recommend`, `/models/{id}/load|unload`, `/profiles/select`.
  * **Core Audio Generation & Processing:** `/tts`, `/transcribe`, `/voices/clone`, `/enhance`, `/dsp/qc`, `/stems/separate`, `/dub`, `/longform/render`.
  * **Music & Sound Effects:** `/music/generate`, `/sfx/generate`.
  * **Real-Time Conversation & Diarization:** `/conversation/start`, `/conversation/{id}/turn`, `/conversation/{id}/barge-in`, `WebSocket /ws/conversation/{id}`, `/diarize` (+ speaker labeling).
  * **Outbound Telephony & Master Brain:** `/telephony/calls` (with explicit `/approve` gate + webhooks), `/brain/contract`, `/brain/invoke`.
  * **Composable DAG Pipelines & Distributed Nodes:** `/pipelines/plan`, `/pipelines/{id}/execute` (resume/cancel), `/nodes/register`, `/nodes/schedule`, `/remote/execute`.
  * **Async Jobs & Resource Leases:** `/jobs`, `/jobs/{id}/events`, `/resources/leases` (integrates directly with Core `ProtectedP0` priorities `95`/`98`).
* **Interactive Runner:** `PTT_CHAT.bat` for local Push-to-Talk microphone chat backed by Core Ollama.

#### Exposed MCP Tools (`modules/audio-engine/MCP_SERVER.bat`)
Unified FastMCP server bridging both Studio v1 (`studio_*` tools) and speech endpoints:
* **Studio Tools (`studio_*`):** `studio_hardware`, `studio_models`, `studio_models_recommend`, `studio_model_install`, `studio_model_unload`, `studio_capabilities`, `studio_capability_swap`, `studio_profile_select`, `studio_resources`, `studio_devices`, `studio_mic_test`, `studio_job_submit`, `studio_job_status`, `studio_job_cancel`, `studio_transcribe`, `studio_voices`, `studio_tts_speak`, `studio_audio_enhance`, `studio_diarize`, `studio_diarize_rename`, `studio_telephony_draft`, `studio_telephony_status`, `studio_music_generate`, `studio_sfx_generate`, `studio_dub_media`, `studio_longform_render`, `studio_pipelines_list`, `studio_pipeline_plan`, `studio_pipeline_execute`, `studio_pipeline_run_status`, `studio_brain_contract`, `studio_brain_invoke`, `studio_nodes`, `studio_node_register`.
* **Legacy/Direct Speech Tools & Resources:** `generate_speech`, `transcribe`, `clone_voice`, `describe_voice`, `design_voice`, `list_voices`, `list_languages`, `list_engines`, `start_dub_prep`, `list_projects`, `get_project`, `list_jobs`, `get_job_status`, plus `studio://hardware`, `studio://models`, `studio://resources/leases` resources.

---

### Module 4: `cli-bridge` (`Jarvis-CLI-Bridge`) — **Pathway 4**
* **Repo:** `https://github.com/Frostyanand/Jarvis-CLI-Bridge.git`
* **Startup Policy:** `on_demand` (`port: 11443`, `idle_ttl_sec: 300`, `min_ram_mb: 64`, `protected_if_active_lease: true`)
* **Role:** Official **Native CLI Escalation Bridge** allowing Master Agent or humans to offload ultra-complex, long-horizon engineering tasks (20–40 min or multi-hour runs) to first-party **`claude`**, **`codex`**, and **`agy`** CLIs under your legitimate OS login sessions — completely independent of `Portable_Agentic-dev-kit`.

#### Key Mechanics
1. **Clean Native Auth Isolation:** Explicitly strips `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CONFIG_DIR`, and `OPENAI_BASE_URL` so child CLIs never accidentally loop back into `cloud-router` (`:11437`) or Pathway 3's isolated `claude_cloud` directory.
2. **Unified Non-Blocking Async Job Engine + Streaming:**
   - Avoids MCP `60–300s` timeouts: `POST /v1/jobs` (`submit_cli_task`) returns a `job_id` in `< 1s` with `timeout_sec = 14400` (4h default; `0` = unlimited).
   - Feeds prompts strictly over **UTF-8 (no-BOM) `stdin`** (zero shell argument injection).
   - Normalizes vendor streams (`claude --output-format stream-json --include-partial-messages`, `codex exec --json`, `agy --input-format stream-json --output-format stream-json`) + `stderr` into sequential `events.jsonl` records (`started`, `session`, `text_delta`, `thinking`, `tool_call`, `tool_result`, `subagent`, `diagnostic`, `completed`, `error`) inside `workspaces/cli-bridge/jobs/<job_id>/`.
   - Delivers streams over **HTTP long-poll** (`GET /v1/jobs/<id>?after_seq=N&wait_sec=0..25`), **HTTP SSE** (`GET /v1/jobs/<id>/events`), **MCP polling**, and interactive terminal live-tail (`RUN_TASK.bat`).
   - Maintains a heartbeated `managed-worker` lease on `JarvisCore` (`:11440`) during active jobs so Core never idle-evicts a running task.
3. **3-Tier Sandboxed Permissions:**
   - `workspace` *(Default)*: Confined edits inside target directory (`claude` `acceptEdits`, `codex` `--sandbox workspace-write -a never`, `agy` `--mode auto --sandbox`). Master handles moving deliverables elsewhere.
   - `read_only`: Non-destructive code audit/analysis (`claude` `dontAsk` read-only tools, `codex` `--sandbox read-only`, `agy` `--mode default --sandbox`).
   - `elevated`: Explicit opt-in for cross-directory file operations (`claude` `bypassPermissions` + `--add-dir`, `codex` `--sandbox danger-full-access`, `agy` `--dangerously-skip-permissions`).
4. **Safety Guardrails:** Sets `JARVIS_NATIVE_CLI_DEPTH` (blocks recursive self-delegation with HTTP `409`), enforces `--strict-mcp-config` on `claude` by default, records `git_head_before`, supports vendor session resume (`claude -r`, `codex exec resume`, `agy --conversation`), and kills the full child process tree (`taskkill /T /F`) on cancel/timeout.

#### Exposed MCP Tools (`modules/cli-bridge/MCP_SERVER.bat`)
* `cli_backends_status`, `submit_cli_task`, `check_cli_task`, `resume_cli_task`, `cancel_cli_task`, `list_cli_tasks`.

---

## 6. End-to-End Execution & Orchestration Flows

### Flow A: System Boot, On-Demand Wake & Idle Eviction
```text
[User / OS Boot] -> .\START.bat
  ├── Starts core/bin/jarvis-core.exe (:11440)
  └── POST /v1/services/ensure-essential -> Starts cloud-router (:11437 + :3001)
  (audio-engine :11460, cli-bridge :11443, agentic-dev-kit remain ASLEEP at 0 RAM/VRAM)

[Master requests Audio TTS / Transcription or hits /modules/audio-engine/...]
  ├── Core acquires startup lock & checks min_ram_mb against /v1/system/hardware
  ├── Spawns module START.bat -> polls health endpoint -> forwards request/SSE
  ├── Active workload acquires Core lease (e.g. voice ProtectedP0 priority=95)
  └── Idle reaper sweeps every 10s -> evicts when active_requests==0, lease==0, and idle >= 300s
```

### Flow B: 4-Pathway Decision Hierarchy for Coding & Agentic Work
Master Agent (or the user directly) selects the right compute tier for cost, privacy, speed, and intelligence:

1. **Tier 1 — Offline / Local LLM (`Portable_Agentic-dev-kit`, `backend="local"`, `opencode`):**
   - *Use for:* Offline work, private/sensitive codebases, quick edits, unit tests, sandboxed QA (`qwen3.5:9b`, `qwen2.5-coder:7b/14b`).
   - *Flow:* Core leases isolated Ollama (`11451+`) -> `ollama-tool-proxy` (`:11436`) -> OpenCode (`v2.4.4`) -> `safe-shell`/`qa-env`/`qa-api`/`agent-browser`. Zero cloud cost.
2. **Tier 2 — Free / Pooled Cloud Router (`Portable_Agentic-dev-kit` `backend="cloud"` OR direct `cloud-router` MCP):**
   - *Use for:* Day-to-day heavy coding, embeddings, reranking, web research, fast bulk subtasks across free-tier/multi-key quotas without burning primary subscriptions.
   - *Flow:* Requests route via `:11437` (*Built-in Router*) or `:3001` (*FreeLLMAPI*) with OpenCode or isolated Claude Code (`agent/claude_code/`), rotating keys & cascading tiers automatically on `429`/`5xx`/timeouts.
3. **Tier 3 — Native Frontier CLI Escalation (`cli-bridge`: `claude` / `codex` / `agy`):**
   - *Use for:* Massive multi-file architectures, complex debugging, 20–40 min or multi-hour autonomous runs requiring peak frontier intelligence using legitimate personal/team subscriptions.
   - *Flow:* Master calls `submit_cli_task(backend, prompt, workspace, permission_mode="workspace")` -> receives `job_id` -> streams progress via `check_cli_task(after_seq, wait_sec)` -> validates git diff/artifacts -> moves deliverables out of workspace if needed.

### Flow C: Local GPU Resource Contention (Core Arbitration)
Suppose `Portable_Agentic-dev-kit` holds an `ollama` lease (`priority=60`) on a 6 GB VRAM laptop while a live voice or telephony session arrives at `audio-engine`:
1. `audio-engine` acquires a `ProtectedP0` lease (`priority=95` or `98`, `exclusive=true`).
2. Core snapshots/evicts non-P0 local LLM workers (or forces `keep_alive=0` unload) so VRAM clears safely before voice inference begins.
3. If `agentic-dev-kit` calls `run_agent_task` while voice P0 is active:
   - With `runtime_preference="auto"`, it automatically degrades gracefully to CPU/RAM or switches `backend="cloud"` without disrupting the live call!
   - Any competing `exclusive` GPU request gets `409 busy_with_p0`.

---

## 7. Current Capabilities Summary & Research Hooks for Future Modules

### What the Fabric Already Solves (Do Not Rebuild in New Modules)
Any **new module** added to `modules/modules.json` automatically inherits:
* **Hardware Telemetry & GPU/RAM Scheduling:** Call `http://127.0.0.1:11440/v1/system/hardware` and `/v1/runtime/acquire` instead of writing custom `nvidia-smi` or Ollama launchers.
* **Cloud Inference, Embeddings, Rerank & Audio Cloud APIs:** Call `http://127.0.0.1:11437/route/<slug>` (or `cloud-router` MCP) instead of integrating provider SDKs or managing API keys per module.
* **Frontier Autonomous Coding & Escalation:** Delegate code generation/refactors to `agentic-dev-kit` (`local`/`cloud`) or `cli-bridge` (`claude`/`codex`/`agy`).
* **Local Speech, TTS, Cloning, Diarization, Music & Telephony:** Call `audio-engine` (`http://127.0.0.1:11460/api/v1/*` or `audio-engine` MCP) directly via Core `/modules/audio-engine/...` (auto-woken lazily).
* **Live Web Search, Page Extraction & Browser Automation:** Already exposed via `Portable_Agentic-dev-kit` (`web_search`, `web_fetch`, `deep_web_research`, `qa_browser_cmd`).
* **Portable Python (`core/toolchain/uv.exe`), `sqlite3.exe`, `rg.exe`, and Core Lazy-Loading/Eviction.**

### Clean Contract to Add a New Module (`modules/<new-module>/`)
1. Expose standard Windows entrypoints: `SETUP.bat`, `START.bat`, `STOP.bat`, `CHECK.bat`, and `MCP_SERVER.bat` (for stdio JSON-RPC 2.0).
2. Respect outer Fabric paths when hosted under `modules/`: store weights in `<module>/models/`, read `JARVIS_CORE_URL` (`127.0.0.1:11440`), and persist DBs/logs/artifacts in `../../workspaces/<workspace_folder>/`.
3. Provide a lightweight `/health` JSON endpoint (`{"ok": true, ...}`).
4. Register an entry in [`modules/modules.json`](../modules/modules.json) with `"startup": "on_demand" | "task_worker" | "essential"`, `"min_ram_mb"`, `"idle_ttl_sec"`, and `"protected_if_active_lease": true`.
5. Use **`cloud-router`** (`:11437`) for any LLM/embedding/rerank calls and **`cli-bridge`** (`:11443`) for frontier heavy reasoning, keeping the new module focused purely on its domain.
