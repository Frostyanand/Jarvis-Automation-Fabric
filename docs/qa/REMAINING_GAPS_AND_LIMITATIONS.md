# Jarvis-Automation — Remaining Gaps, Untested Coverage & Known Limitations

> **Last Updated:** `2026-12-20`
> **Companion Docs:** [E2E_MASTER_TEST_PLAN.md](file:///C:/Vault%201/Frosty%20Coder/Projects/Jarvis-Automation/docs/qa/E2E_MASTER_TEST_PLAN.md) · [QA_LOGBOOK.md](file:///C:/Vault%201/Frosty%20Coder/Projects/Jarvis-Automation/docs/qa/QA_LOGBOOK.md)
> **Purpose:** Single living checklist of everything **not yet fixed, not yet tested, blocked, or limited by hardware/design** across all 8 repos after the Phases T0–T5 QA pass and post-QA review.

---

## 1. Snapshot of Current Repo State (All Clean)

| Repo | Branch @ Commit | Working Tree | Latest Verified Baseline |
|---|---|---|---|
| `Jarvis-Automation` (root) | `main @ 4213b3a` | Clean | `app` `npm run build` (1.56s), `brain-unit.mjs` (73 caps), `research-unit.mjs`, portable `cargo check` (17.33s), `APP-04` (5/5), `CORE-01/02/03/07/08` |
| `modules/memory-subsystem` | `feat/phase-0-1 @ ee890e1` | Clean | **`569 passed in 434.29s`** (`pytest tests -q -p no:cacheprovider --ignore=tests/live --ignore=tests/e2e/test_durability_latency.py`); live `:11442` UI APIs 12/12 |
| `modules/research-engine` | `main @ e174165` | Clean | **`142 passed in 21.20s`** (incl. `DEF-P1-13`, `DEF-P1-14`, `DEF-P1-15`) |
| `modules/cloud-router` | `main @ 687e2dd` | Clean | `CRD-01/02/03/07/08/09/10/12` (HTTP) mock-verified; binaries rebuilt |
| `modules/Portable_Agentic-dev-kit` | `main @ 86059b9` | Clean | `DEV-01/02/03/04/08` verified; binaries rebuilt |
| `modules/cli-bridge` | `main @ ead7a65` | Clean | `CLI-01/02` verified; `cli-bridge.exe` rebuilt |
| `modules/audio-engine` | `post-cert-platform @ 1b618f0bc` | Clean | `702 passed, 10 failed` (5 RAM pressure, 3+2 Windows stub `WinError 193`/low-RAM); `DEF-P1-24/25` & `DEF-P1-29` (voice_profiles) verified |
| `modules/plexo` | `main @ 5a423a5` | Clean | `typecheck:headless` + `build:headless` exit 0; `DEF-P1-30` & `DEF-P1-31` verified |

---

## 2. Live Buddy Vault Setup Status

- [ ] **Initialize live `workspaces/memory-fabric/vault.db`**
  - Status: `not_initialised` (`vault.db` does **not** exist yet).
  - What is needed: Owner's chosen recovery passphrase (minimum 8 characters) — creates DPAPI-protected `keys/vault.key.dpapi` + offline `keys/recovery-kit.txt` (scrypt + AES-256-GCM) and unlocks `vault.db`.
  - After init: back up `keys/recovery-kit.txt` somewhere offline outside the workspace, and confirm `GET http://127.0.0.1:11442/health` reports `"vault": "unlocked"`.

---

## 3. Open Code Defects (Not Yet Fixed)

### 3.1 Jarvis Core (Deferred — Core Untouched During Post-QA Pass)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `DEF-P1-01` (`CORE-05`) | `core/scripts/src/JarvisCore.cs:1300-1308` | Worker port range `11451..11489` overlaps sleeping on-demand modules (`audio-engine :11460`, `plexo :11465`, `research-engine :11470`) | An Ollama worker could steal a module's port while that module is stopped |
| `CORE-04` | `core/scripts/src/JarvisCore.cs` | Low-priority `exclusive=true` (prio 20) acquired alongside/over higher non-P0 lease (prio 70) — **reproduced (`s70=200 s20=200`)** | Priority inversion under contention |
| `DEF-P1-02` (`CORE-06`) | `core/scripts/src/JarvisCore.cs:1906-1965, 2178-2240` | Ollama fast-path reuse skips model/GGUF/flash-attn checks, bypasses `min_ram_mb`, miscounts VRAM | Wrong model flags or VRAM drift on reuse |
| `DEF-P1-03` (`CORE-07`, `APP-07`) | `JarvisCore.cs:1541-1550` + `app/src-tauri/src/runtime.rs:163-168` | Preload failure can return `ok: true` lease; `runtime.rs` returns `Err` without releasing lease; GGUF import skips `cp.ExitCode` *(note: invalid model tag returned 500 with 0 leases leaked in `CORE-07`)* | Potential leaked Ollama worker on preload error |
| `DEF-P1-06` (`CORE-08`) | `JarvisCore.cs:18, 3241-3279` | Static `JavaScriptSerializer` shared across ThreadPool threads; potential ABBA lock deadlock in `EnsureServiceStarted -> EvictIdleServices -> StopService` under low RAM *(30-way `?probe=0` passed, write/evict race untested)* | Rare crash/deadlock under heavy concurrent low-RAM starts |
| `CORE-09` | `core/scripts/src/JarvisCore.cs` | Trailing-slash `POST /v1/services/plexo/stop/` returns `404`; `/v1/runtime/stop-all` stops essential services (`cloud-router`, `memory-fabric`) | Minor API footgun |
| `CORE-10` | `core/mcp/` | Core MCP `call_module_http` path traversal check unverified/hardening pending | Defense-in-depth |

### 3.2 Desktop App (`app/`)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `DEF-P1-04` (`APP-08`) | `store.tsx:238-277`, `runtime.ts:245-278`, `runtime.rs:284-354` | Stop/Cancel race can overwrite `"(stopped)"` and leave `commandPhase="streaming"`; `research.quick()` has no cancel hook | Stuck spinner / uncancellable quick research |
| App P2/P3s | `app/src/` | Fabricated `[research result]` streams before discard; `LIMITS.rejectsPerTurn` dead code; Clear button doesn't cancel in-flight streams/pending state; `SettingsPanel` `coreUrl` dead config; `useTelemetry` calls `/v1/services` without `?probe=0`; `BASE_MODULES` shows 4/7 modules; Companion first turn skips prefetch; `master_brief` doesn't retry after boot failure; `classifyPlanReply` over-captures `"don't"/"instead"/"also"`; `Markdown.tsx` skips `[title](url)` and `_italic_`; external lease eviction desyncs `ModelPill`; `liveTyping` mid-reply toggle glitch; `runtimeConfig()` cached forever | UX & polish rough edges |
| Desktop `.exe` | `app/src-tauri/` | Full Tauri release binary not yet rebuilt (only `npm run build` + `cargo check` verified) | Live desktop app still needs rebuild to pick up `DEF-P0-01` (`modules.json`) & `DEF-P0-02` (`markUntrusted`) |

### 3.3 Cloud Router (`modules/cloud-router/`)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `DEF-P1-17` (`CRD-05`) | `CloudRouterProxy.cs:8933, 8996, 9001-9035` | Gemini dialect silently drops multimodal inputs (images/audio/PDFs) AND `response_format` | Broken multimodal / structured JSON on Gemini tiers |
| `DEF-P1-18` (`CRD-05`) | `CloudRouterProxy.cs:6970-6984, 7058` | Gemini embeddings silently drop batch elements `1..N`; OpenAI embeddings forward router metadata keys | Silent truncation on batch embeddings |
| `DEF-P1-20` (partial) | `RouterMcpServer.cs:546-597` | Audio/video FreeLLMAPI failover hits `/v1/chat/completions` with empty prompt *(hyphenated slug & `route_invoke` alias already fixed in `687e2dd`)* | Broken audio/video fallback to FreeLLMAPI |
| CRD P2/P3s | `CloudRouterProxy.cs` | `DispatchFusion` ignores circuit breaker & assumes `panel[0]` succeeded; streaming fusion drops `tool_calls`; `/route/*` skips response cache; `HandleEmbeddings`/`HandleOpenAiSpeech` skip breaker checks; Anthropic interleaved parallel streaming `tool_calls` data loss; `model_clubs` empty schema mismatch; `seed-freellmapi.mjs` parity after UI edits; double compression on `/route/<slug>`; zero automated unit tests for C# router | Edge-case reliability |

### 3.4 Agentic Dev Kit (`modules/Portable_Agentic-dev-kit/`)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `DEF-P1-22` (`DEV-06`) | `PortableMcpServer.cs:1657-1662`, `launcher.ps1:891, 1298-1340` | Timeout releases ALL `agentic-dev-kit` leases (no `lease_id`) & can orphan `ollama-tool-proxy.exe`; headless `-Prompt` >15 min lacks heartbeat loop | Concurrent task interruption / >15m eviction |
| DevKit P2s | `PortableQaKit.cs`, `OllamaToolProxy.cs`, `cloud-launcher.ps1` | `cloud-launcher.ps1` clobbers shared global configs on concurrent runs; `stop.ps1` misses Jarvis-mode `qa_server.json`; `qa-db set-fixture --json-file` unimplemented; `qa-env` redirection fails with `&&`; case-sensitive `Set-Cookie`; `RunSqlite` timeout crash; `ResearchEngineCall` non-JSON 502 crash; `CreateUpstreamRequest` lacks `Proxy = null`; SSE masks upstream errors as `200 OK`; utility-prompt regex false-positives; session key `Sha1(project|firstUser)` collision on `"hi"` | Moderate edge cases |

### 3.5 CLI Bridge (`modules/cli-bridge/`)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `DEF-P1-23` (`CLI-03/04/06`) | `CliBridgeDaemon.cs` | Codex omits `-a never` & places flags before `resume <sid>`; `.cmd` newline/metacharacter truncation; incomplete auth env stripping (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `HTTP_PROXY`); `claude` `workspace` Bash unsandboxed; non-atomic `job.json` write; Codex `tool_result` lacks `is_error` (records failed commands as `exit_code=0`) | Codex reliability, security hygiene & tap fidelity |
| CLI P2s | `CliBridgeDaemon.cs`, `memfab/taps/cli_bridge.py` | `ReadEventsAfter` O(N) full rescan under lock; `/resume` drops parent `model`/`effort`/`agent`/`extra_dirs`; `_hasCoreLease` unsynchronized race; `TimeoutSec * 1000` Int32 overflow; SSE ignores `Last-Event-ID`; MCP blocks stdio during `wait_sec=25` & hardcodes Core `:11440`; tap loses `_pending_tools`/`_msg_counter` across restart (`BUG-15`) | Long-job / restart edge cases |

### 3.6 Audio Engine (`modules/audio-engine/`)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `DEF-P1-26` (`AUD-07`) | `worker_supervisor.py:284-301, 518-561` | Unsynchronized concurrent `load_model()` spawns duplicate workers; unsynchronized `infer()` interleaves `BUSY`/`LOADED` | Parallel request race |
| `DEF-P1-27` (`AUD-05`) | `realtime_voice.py:161` | Standalone `live_conversation` skips acquiring P0 Core lease (doesn't block `music_generation` or signal Gear 2) | Voice latency overhead when Gear 2 runs (`NFR-08`) |
| `DEF-P1-28` (`AUD-01`) | `model_registry.py`, `tts.py` | `/api/v1` bypasses `model_acceptance` CC-BY-NC license gate (`403 model_licence_required` for OmniVoice) | Compliance gate bypassed on `/api/v1` |
| `DEF-P1-29` (partial) | `mcp_bridge.py` | `studio_*` MCP tools lack `OMNIVOICE_MCP_BASE_PATH` confinement *(Note: `voice_profiles.py` `voice_id` path traversal `400` & dup `409` already fixed in `1b618f0bc`)* | MCP file-path confinement gap |
| Audio P2s | `api_v1.py`, `tts.py`, `music.py`, `jobs.py` | WebSocket `/ws/conversation/{id}` turns don't call `memfab_hook.log_voice_turn` (`AE-2`); `OMNIVOICE_EAGER_STARTUP` vs `OMNIVOICE_EAGER_INIT`; preset `backend_model` shadows `capabilities/tts/swap`; missing `/api/v1/ws/telephony/{call_id}` route; `music.py:258` degrades to synth if ACE-Step already `LOADED`; `jobs.py:242` skips resuming `resumable=True` jobs; raw 500 on bad base64 / non-WAV | Secondary feature bugs |
| Upstream test stubs | `tests/backend/services/test_ffmpeg_utils.py` | Writes Unix-style non-PE stub files -> Windows fails with `[WinError 193] %1 is not a valid Win32 application` (5 failed, 10 passed) | Test-fixture portability only (not runtime bug) |

### 3.7 Plexo (`modules/plexo/`)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `DEF-P1-32` (`PLX-03/04`) | `uploadManager.ts:207`, `limits.ts:148`, `tus.ts:163-214` | `uploadManager.pause()` leaks Core lease; upload NIC data caps not enforced live; TUS loses sequential resume URL and can spin in retry loop | Upload quota/lease/resume bugs |
| Plexo P2s | `src/` | Missing upload schedule timer; mid-upload NIC enable ignored; same-ms queue swap no-op; `CoreLeaseClient.touchService` permanently disabled after 1 failure; CLI progress bar dead code; `PlexoDaemonClient.isHealthy()` overrides explicit `baseUrl`; S3 crash on 0 NICs; broad HTTP 400 mapping | Moderate edge cases |

### 3.8 Research Engine (`modules/research-engine/`)

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| Res P2/P3s | `research_engine/` | `POST /v1/research` pre-check ignores `req.profile` & fails async on invalid profile; fetch cache ignores `render="always"` & caches truncated `max_chars`; auto-fallback launches Chromium on DNS/timeout; `BrowserPool._reap()` race & permanent `failed_reason` latch; event-loop blocking sync calls in `_render`/`verify_citations`/`reverify`; `GET /v1/jobs/{id}/events` 404 after restart; unbounded `JobManager` maps; invalid `include` regex 500 in `/v1/crawl`; no config-gated SSRF guard; planner `FOCI` missing `"wiki"`; `LLMRouter.derive()` leaks `httpx.AsyncClient`; stale `docs/API.md` | Edge-case performance & robustness |

### 3.9 Memory Fabric (`modules/memory-subsystem/`) — Minor P2/P3 Only

| ID | File & Line(s) | Gap / Bug | Impact |
|---|---|---|---|
| `BUG-11` | `memfab/service.py:739` | `drain_spool()` calls `self.ingest.ingest` instead of `self.log_events` (spooled buddy event can block spool drain) | Offline-spooled buddy events |
| `BUG-12` | `memfab/sched/worker.py:182, 203` | `_ensure_lease(2)` hardcodes `models.observer_gear2` instead of `work["model"]` (`sleep_gear2`) | Only matters if `sleep_gear2 != observer_gear2` |
| `BUG-13` | `memfab/rebuild.py:57-66` | `rebuild_from_raw` omits `task`, `routine`, `erase.log.jsonl`, `vault.db`, `config.toml` | DR rebuild loses task/routine metadata |
| `BUG-14` | `memfab/observer/gate.py:345-355` | Life bridge skips tombstone/exact-dup check in `life` | Could re-bridge an erased/dup item |
| `BUG-15/16` | `taps/cli_bridge.py:181`, `ledgers/tooling.py:55` | Tap drops `_pending_tools` on restart; concurrent shell calls match latest NULL `exit_code` instead of `tool_call_id` | Minor CLI ledger accuracy |
| `BUG-18/19/20/21` | `blocks.py`, `pipeline.py`, `mcp_server.py`, `ui.py`, `embed/index.py` | Duplicate initial blocks in both DBs; auto-open stream skips SSE emit; `_merge_recall` emits 4-char IDs; MCP missing optional params (`mem_feedback.session_id`, etc.); `ui.enabled` checked only on login; minor UI refresh/toast quirks; `VACUUM INTO` single-quote path; `_data_ver` unchecked on `search()` | Low-severity polish |
| `OPEN_ITEMS.md` #1/#2 | `Gear 1` CPU 2B & `NFR-08` voice latency | Gear-1 (`qwen3.5:2b`) extraction recall poor (0.556, 7/9 bad JSON — fallback only); re-measure live `NFR-08` voice latency (`<= +5%`) now that Core has `?probe=0` | Known tuning items |

---

## 4. Tests Left Unexecuted / Blocked

### 4.1 Blocked by Environment
- [ ] **Visual Browser Click-Through (`MEM-14` UI buttons, `CRD-13` Cloud Router `/`, `PLX-05` Plexo UI, Audio Studio UI)**
  - Reason: Chrome remote debugging is not enabled (`DevToolsActivePort ENOENT` at `C:\Users\anura\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`).
  - Unblock: Open Chrome -> `chrome://inspect/#remote-debugging` and enable remote debugging (or click through manually).
- [ ] **Audio Engine RAM-Gated Tests (`test_phase10_music_and_sfx`, `test_phase2_core_allocator`, `test_phase7_lease_handoff`, `test_phase7_realtime_conversation`, `test_real_tts_kokoro_indic_api_soak_cli_mcp`)**
  - Reason: 16 GB laptop RAM pressure (`1645 / 1149 / 298 MB` free) caused Core to legitimately reject allocations with `409 insufficient_ram`.
  - Unblock: Stop unneeded background apps/services and run `audio-engine` pytest standalone when >= 5–6 GB RAM is free.

### 4.2 Not Yet Executed (`NOT_RUN` from `E2E_MASTER_TEST_PLAN.md`)
- [ ] **Core:** `CORE-06` (Ollama fast-path reuse GGUF/flash-attn/VRAM), `CORE-10` (Core MCP `call_module_http` path traversal)
- [ ] **Desktop App:** Live rebuilt Tauri `.exe` click-through of `APP-01..03`, `APP-05..12` (Command 9B loop, Companion 4B swap/prefetch/`liveTyping`, Stop/Cancel race, Plan classifier, Markdown links/italic, `SettingsPanel`, `memory.enabled=false`)
- [ ] **Research Engine (live web & hostile `SiteServer` E2E):** `RES-01..13` against live websites, real Cloud Router, Patchright stealth fallback, and MCP auto-wake *(unit/integration pytest already 142/142 green)*
- [ ] **Cloud Router:** `CRD-04` (`pinned`/`smart_bandit`/`round_robin`/sticky sessions), `CRD-05` (Gemini multimodal & batch embeddings), `CRD-06` (parallel/interleaved tool calls & inline rescue), `CRD-11` (FreeLLMAPI `:3001` dual-engine bridge), `CRD-12` (Stdio `router-mcp.exe` end-to-end)
- [ ] **Dev-Kit:** `DEV-05` (upstream 502 SSE error propagation), `DEV-06` (timeout `lease_id` + headless >15m heartbeat), `DEV-07` (`qa-db set-fixture`, `qa-env &&`, `Set-Cookie`)
- [ ] **CLI Bridge:** `CLI-03` (live `claude`/`codex`/`agy` modes), `CLI-04` (resume & `.cmd` metacharacters & auth strip), `CLI-05` (`Last-Event-ID` SSE, Int32 overflow, non-blocking MCP), `CLI-06` (`CliBridgeTap` restart & Codex `is_error`)
- [ ] **Audio Engine:** `AUD-01` (live Kokoro/Indic/OmniVoice + license gate), `AUD-04` (2x back-to-back ACE-Step music gen), `AUD-05` (live duplex WS + telephony WS + barge-in), `AUD-06` (live multi-turn `memfab_hook` event verification), `AUD-07` (concurrent `load_model`/`infer` + MCP base path)
- [ ] **Plexo:** `PLX-02` (multi-NIC Range HTTP/torrent/NZB/Telegram/relink/queue swap), `PLX-03` (large sparse HF file RAM + TUS resume + S3 0-NIC), `PLX-04` (live upload NIC cap + pause lease + schedule timer + `touchService` recovery)
- [ ] **Cross-Module Live Scenarios:** `XMOD-02` (parallel async Research + CLI Bridge + concurrent Master chat), `XMOD-04` (live Dev-Kit multi-turn coding compaction & `open_error` auto-resolve), `XMOD-05` (live Deep Research + Cloud failover + prompt injection + `markUntrusted`), `XMOD-06` (live voice turn -> Master recall + `NFR-08` latency delta), `XMOD-08` (Research -> Plexo download -> Memory artifact ledger), `XMOD-09` (full 6-transition 6 GB VRAM / 16 GB RAM preemption gauntlet)

---

## 5. Real-World Tuning, Benchmarks & Limitations

- [ ] **Hardware Envelope (Hard Limit):** 16 GB RAM / RTX 4050 6 GB VRAM Laptop. Cannot simultaneously hold Command 9B (`5.4 GB` VRAM) + Companion 4B (`4.4 GB` VRAM) + Gear 2 (`5.5 GB` VRAM) + heavy Music Gen; Core arbitrates cleanly on VRAM, while **free system RAM** is the most common bottleneck during multi-module runs.
- [ ] **Real-Model Companion (`Mira`) Tact Tuning:** `prompts/addendum_buddy.md` and tact thresholds (`0.6 / 0.55 / 0.45 / -0.2 / +0.3`) have not yet been tuned against real emotional multi-day conversations in the live vault.
- [ ] **Public Memory Benchmarks (`PUB`):** `evals/public/runner.py` is ready for LongMemEval-S (stratified 100) and LoCoMo; datasets are not yet downloaded into `evals/public/data/`.
- [ ] **72-Hour Continuous Soak Test:** Run real capture across Master/Dev-Kit/CLI-Bridge/Audio + nightly 14-job Sleep + `memfab audit gear2 --hours 72`.
- [ ] **DPAPI Cross-Account Vault Recovery Test:** Test offline recovery kit restore on a second Windows profile (plus `memfab erase restore-backup --vault`).
- [ ] **IDE Cosmetic Note:** `modules/audio-engine/backend/studio/api_v1.py` shows 2 red squiggles (lines 18 & 1306) in VS Code because `modules/audio-engine/backend` is not in `python.analysis.extraPaths`. `ruff check` and runtime imports pass (`0.5.10`).
- [ ] **Operational Deploy Rule:** Always restart long-running services after code changes and compare `Get-Process -Id <pid> | Select StartTime` against the latest git commit before live testing.
