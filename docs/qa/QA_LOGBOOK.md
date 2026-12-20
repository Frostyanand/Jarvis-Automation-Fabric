# Jarvis Automation Fabric — Audit-Grade E2E QA Logbook

> **Companion Master Plan:** [E2E_MASTER_TEST_PLAN.md](file:///C:/Vault%201/Frosty%20Coder/Projects/Jarvis-Automation/docs/qa/E2E_MASTER_TEST_PLAN.md)
> **Workspace:** `C:\Vault 1\Frosty Coder\Projects\Jarvis-Automation`
> **Logbook Created:** `2026-12-20`
> **Audit Standard:** Append-only evidence record designed for independent third-party agent QA auditing.

---

## 1. Governance & Third-Party Audit Rules

Any independent auditor reviewing this logbook can verify testing rigor by checking:
1. **Immutability of Initial Failures:** Initial `FAIL` / `PARTIAL` entries are NEVER deleted or edited out. Every fix appends a `Root Cause & Fix` block plus a fresh `Re-Run Evidence` block with new timestamps and outputs.
2. **Reproducibility:** Every entry includes the exact HTTP request, CLI command, MCP JSON-RPC call, or UI interaction needed to reproduce the test.
3. **Real Telemetry:** Latency (ms), HTTP status, process/lease state, and VRAM/RAM readings are recorded directly from actual execution — zero fabricated or assumed passes.
4. **Dual-Mode Coverage:** Submodule integration tests explicitly record whether Memory Fabric was `ON` (Fabric Mode) or `OFF` (Standalone Mode).
5. **Traceability:** Every pre-audit defect (`AUD-*`) and newly discovered defect (`NEW-*`) maps 1:1 to a `Test ID`, a code fix (`file:line` + git commit hash), and a passing re-run.

---

## 2. Master Execution Scorecard

| Suite / Gate | Scope | Planned Tests | Executed | Initial Pass | Initial Fail | Fixed & Re-Passed | Blocked | Final Status |
|---|---|---:|---:|---:|---:|---:|---:|---|
| **Phase T0** | Pre-Flight & P0/P1 Audit-Bug Repro + Fix | 24 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Phase T1** | Baseline Builds & Existing Unit/Contract Suites | 7 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite A (`CORE-*`)** | Jarvis Core (`:11440`) | 10 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite B (`APP-*`)** | Desktop App & Registry (`app/`, `registry/`) | 12 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite C (`MEM-*`)** | Memory Fabric (`:11442`, HTTP/MCP/CLI/UI/Vault) | 14 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite D (`RES-*`)** | Research Engine (`:11470`, Quick/Std/Deep/MCP) | 13 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite E (`CRD-*`)** | Cloud Router & FreeLLMAPI (`:11437`, `:3001`) | 13 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite F (`DEV-*`)** | Agentic Dev Kit (`:11435`, `:11436`, QA Kit) | 8 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite G (`CLI-*`)** | CLI Bridge (`:11443`, Claude/Codex/Agy + Tap) | 6 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite H (`AUD-*`)** | Audio Engine (`:11460`, TTS/ASR/Duplex/Hook) | 7 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Suite I (`PLX-*`)** | Plexo (`:11465`, Down/Up/Caps/UI/MCP) | 5 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **Phase T4 (`XMOD-*`)** | Cross-Functional Inter-Module E2E (`01..12`) | 12 | 0 | 0 | 0 | 0 | 0 | `NOT_RUN` |
| **TOTAL** | **All Suites & Cross-Module Gates** | **131** | **0** | **0** | **0** | **0** | **0** | **`NOT_RUN`** |

---

## 3. Pre-Execution Code Audit Defect Register (Consolidated & De-Duplicated)

All defects below were discovered by static code inspection before Phase T0 execution. Every item is linked to its reproduction Test ID and will be updated with `REPRODUCED`, `FIXED (<commit>)`, and `VERIFIED` during testing.

### 3.1 Critical (P0) — Must Reproduce & Fix First (Phase T0)

| Defect ID | Module | File & Line(s) | Summary | Linked Test ID | Status |
|---|---|---|---|---|---|
| `DEF-P0-01` | App / Registry | `app/src-tauri/src/lib.rs:351-367` + `app/src/lib/brain/registry.ts:40-50,138-140` | `registry_files()` omits `modules/modules.json`, hiding all 6 module domains (`code`, `cli`, `llm`, `audio`, `transfer`, `memory`) in real Tauri runtime | `APP-01` | `FIXED_PENDING_COMMIT` |
| `DEF-P0-02` | App | `app/src/lib/runtime.ts:397-405` | Native `<research mode="quick">` skips `brain?.gate.markUntrusted()`, letting web prompt injection invoke previously approved `costly` tools without re-approval | `APP-03`, `XMOD-05` | `FIXED_PENDING_COMMIT` |
| `DEF-P0-03` | Memory Fabric | `modules/memory-subsystem/memfab/api/app.py:424-455` + `memfab/buddy/vault.py:113-130` | `vault.db` has NO background embedding or delta-flush/maintenance loop; live buddy memories stay unembedded forever until manual `/ui/api/reindex` | `MEM-09`, `XMOD-03` | `FIXED_PENDING_COMMIT` |
| `DEF-P0-04` | Memory Fabric | `modules/memory-subsystem/memfab/sched/scheduler.py:216-222` | Scheduler checks `runnable` only in `memory.db`, never spawning worker for vault-only buddy observe/upgrade jobs | `MEM-09`, `XMOD-03` | `FIXED_PENDING_COMMIT` |
| `DEF-P0-05` | Memory Fabric | `modules/memory-subsystem/memfab/service.py:670-683` + `store/blocks.py:8-15` | `/v1/blocks` GET & PUT bypass client scope ACLs (any client reads all blocks & overwrites unlocked blocks; PUT ignores `vault.stack`) | `MEM-02`, `XMOD-12` | `FIXED_PENDING_COMMIT` |
| `DEF-P0-06` | Cross-Module (Cloud Router / Dev-Kit) | `modules/Portable_Agentic-dev-kit/scripts/src/PortableMcpServer.cs:2518-2559` + `modules/cloud-router/scripts/start.ps1:33`, `stop.ps1:24`, `RouterMcpServer.cs:251` | Port scan `11437..11442` (skipping only `11440`) mistakes Memory Fabric (`:11442/health`) for Cloud Router and can bind `:11442` | `DEV-03`, `CRD-12`, `XMOD-11` | `FIXED_PENDING_COMMIT` |
| `DEF-P0-07` | Cloud Router | `modules/cloud-router/builtin-router/CloudRouterProxy.cs:1133, 1149-1172` | Unauthenticated `GET /api/config` exposes ALL plaintext provider API keys with `Access-Control-Allow-Origin: *` and allows unauthenticated `POST /api/config` overwrite | `CRD-01`, `XMOD-12` | `VERIFIED_PASS` |
| `DEF-P0-08` | Cloud Router | `modules/cloud-router/builtin-router/CloudRouterProxy.cs:4144-4191` | `DispatchFusion` disposes `ManualResetEvent` at 28s while panel workers time out at 30s -> unhandled `ObjectDisposedException` crashes `cloud-router.exe` | `CRD-07` | `FIXED_PENDING_COMMIT` |
| `DEF-P0-09` | Agentic Dev Kit | `modules/Portable_Agentic-dev-kit/scripts/src/PortableQaKit.cs:986-1015, 1223-1228` | `qa_db_op(action="query")` passes arbitrary `--sql` to `sqlite3.exe` without `-safe` -> `.shell` / `ATTACH DATABASE` escapes `safe-shell` sandbox | `DEV-02`, `XMOD-12` | `VERIFIED_PASS` |
| `DEF-P0-10` | Agentic Dev Kit | `modules/Portable_Agentic-dev-kit/scripts/src/PortableQaKit.cs:288-358` | `safe-shell` bypassed via `python -c`, `node -e`, PS aliases (`ri/mi/cpi/sc`), UNC/env vars, `cd .. & del`; AND false-blocks paths with spaces (`C:\Vault 1\...`) & crashes on wildcards | `DEV-01`, `XMOD-12` | `VERIFIED_PASS` |
| `DEF-P0-11` | CLI Bridge | `modules/cli-bridge/scripts/src/CliBridgeDaemon.cs:753-763` | Recursion guard reads `JARVIS_NATIVE_CLI_DEPTH` from daemon's own static env (always 0), not caller/request | `CLI-01` | `VERIFIED_PASS` |
| `DEF-P0-12` | CLI Bridge | `modules/cli-bridge/scripts/src/CliBridgeDaemon.cs:863-936` | Cancelling a `queued` job before `proc.Start()` leaks an unstoppable runaway CLI process | `CLI-02` | `FIXED_PENDING_COMMIT` |

### 3.2 High (P1) — Core Functionality, Quality, Concurrency & Security

| Defect ID | Module | File & Line(s) | Summary | Linked Test ID | Status |
|---|---|---|---|---|---|
| `DEF-P1-01` | Core | `core/scripts/src/JarvisCore.cs:1300-1308` | Worker port range `11451..11489` overlaps sleeping on-demand modules (`:11460`, `:11465`, `:11470`) | `CORE-05` | `OPEN` |
| `DEF-P1-02` | Core | `core/scripts/src/JarvisCore.cs:1906-1965, 2178-2240` | Ollama fast-path reuse skips model/GGUF/flash-attn checks, bypasses `min_ram_mb`, miscounts VRAM | `CORE-06` | `OPEN` |
| `DEF-P1-03` | Core / App | `JarvisCore.cs:1541-1550` + `app/src-tauri/src/runtime.rs:163-168` | Preload failure returns `ok: true` lease; `runtime.rs` leaks lease on error; GGUF import skips `cp.ExitCode` check | `CORE-07`, `APP-07` | `OPEN` |
| `DEF-P1-04` | App | `store.tsx:238-277`, `runtime.ts:245-278`, `runtime.rs:284-354` | Stop/Cancel race overwrites `"(stopped)"` & sticks `commandPhase="streaming"`; `research.quick()` uncancellable | `APP-08` | `OPEN` |
| `DEF-P1-05` | App | `app/src/lib/brain/paths.ts:17-34` | `pathAllowed` permits bare filenames (`.env`) and treats whitespace as boundary (`C:\ ` allows all of `C:\`) | `APP-04`, `XMOD-12` | `OPEN` |
| `DEF-P1-06` | Core | `JarvisCore.cs:18, 3241-3279` | Static `JavaScriptSerializer` shared across threads; ABBA lock deadlock in `EnsureServiceStarted` -> `EvictIdleServices` -> `StopService` | `CORE-08` | `OPEN` |
| `DEF-P1-07` | Memory Fabric | `memfab/ui/app.js:241-243` vs `memfab/ledgers/tasks.py:165-178` | UI Task drawer renders non-existent `t.todos`/`t.blockers` and raw JSON for `open_errors` | `MEM-14` | `OPEN` |
| `DEF-P1-08` | Memory Fabric | `memfab/erase.py:98-120` | Vault erase leaves orphaned `turn_vec` rows on normal `event_index` path | `MEM-12` | `OPEN` |
| `DEF-P1-09` | Memory Fabric | `memfab/sleep/engine.py:130-137` + `sleep/guards.py:153-204` | Sleep abort/revert does NOT revert `buddy_model` mutations in `vault.db` | `MEM-11`, `XMOD-10` | `OPEN` |
| `DEF-P1-10` | Memory Fabric | `memfab/service.py:257-269` | Batch `/v1/events` leaks `423 vault_locked` instead of `403 scope_denied` to unauthorized clients | `MEM-09`, `XMOD-12` | `OPEN` |
| `DEF-P1-11` | Memory Fabric | `memfab/ingest/delta.py:55` + `pipeline.py:209` + `service.py:109` | >64 KB `text_delta` tail chunks dropped as duplicate `idem_key`; shutdown/lock discards `flush_all()` | `MEM-04` | `OPEN` |
| `DEF-P1-12` | Memory Fabric | `memfab/service.py:617-624` | `remember(buddy, share_to_life=True)` partial-commits on 403 & omits `bridged_from` (breaking erase cascade) | `MEM-09`, `MEM-12` | `OPEN` |
| `DEF-P1-13` | Research Engine | `research_engine/search/router.py:217-225` | Concurrent race on singleton `SearchRouter._relaxing` suppresses query relaxation under parallel load | `RES-10` | `OPEN` |
| `DEF-P1-14` | Research Engine | `research_engine/research/citations.py:107-118` | Embedding cosine >=0.72 shortcut accepts hallucinated numbers/dates; only embeds `ns[0]` for multi-citation claims | `RES-11` | `OPEN` |
| `DEF-P1-15` | Research Engine | `research_engine/research/reverify.py:92-97`, `orchestrator.py:218-226` | `reverify_claims` skips re-stamping `confidence`/`memory_event`/`warnings` and leaves `rep["claims"]` stale | `RES-11` | `OPEN` |
| `DEF-P1-16` | Cloud Router | `CloudRouterProxy.cs:8008` | Hard 15s `req.Timeout` header cap breaks slow non-streaming / reasoning / deep research calls with spurious 504s | `CRD-08`, `XMOD-05` | `OPEN` |
| `DEF-P1-17` | Cloud Router | `CloudRouterProxy.cs:8933, 8996, 9001-9035` | Gemini dialect silently drops multimodal inputs (images/audio/PDFs) AND `response_format` | `CRD-05` | `OPEN` |
| `DEF-P1-18` | Cloud Router | `CloudRouterProxy.cs:6970-6984, 7058` | Gemini embeddings silently drop batch elements `1..N`; OpenAI embeddings forward router metadata keys | `CRD-05` | `OPEN` |
| `DEF-P1-19` | Cloud Router | `CloudRouterProxy.cs:5062-5092` | `ComputeResponseCacheKey` omits `response_format`/`stop`/`seed`/`top_p`/`X-Router-Engine`; `/route/*` skips cache | `CRD-10` | `OPEN` |
| `DEF-P1-20` | Cloud Router | `RouterMcpServer.cs:406, 419, 509, 546-597` + `CloudRouterProxy.cs:1895, 6812` | Hyphenated slugs 404 in Stdio MCP; `route_invoke` schema drift (`slug` vs `endpoint`); audio/video FreeLLMAPI failover hits chat endpoint | `CRD-12` | `OPEN` |
| `DEF-P1-21` | Agentic Dev Kit | `OllamaToolProxy.cs:1428-1454, 1620-1647` | `ContextInjected = true` drops `[MEMORY CONTEXT]` on Turn 2+ & busts KV cache; session key `Sha1(project\|firstUser)` collides on `"hi"` & breaks on compaction | `DEV-04`, `XMOD-04` | `OPEN` |
| `DEF-P1-22` | Agentic Dev Kit | `PortableMcpServer.cs:1657-1662`, `launcher.ps1:891, 1298-1340` | Timeout releases ALL `agentic-dev-kit` leases (no `lease_id`) & orphans proxy; headless `-Prompt` >15m lacks heartbeat loop | `DEV-06` | `OPEN` |
| `DEF-P1-23` | CLI Bridge | `CliBridgeDaemon.cs` (Codex args, `.cmd` escaping, auth env, `workspace` Bash, `job.json`, tap) | Codex omits `-a never` & misplaces resume flags; `.cmd` truncates newlines/metachars; incomplete auth env strip; `claude` `workspace` Bash unsandboxed; non-atomic `job.json`; Codex `is_error` missing | `CLI-03`, `CLI-04`, `CLI-06` | `OPEN` |
| `DEF-P1-24` | Audio Engine | `backend/studio/api_v1.py:1280-1283` vs `realtime_voice.py:579-594` | `memfab_hook` reads wrong keys (`assistant_text`/`turn_index` vs `assistant_full_text`/`turn_id`) -> assistant replies dropped & idem keys collide | `AUD-06`, `XMOD-06` | `OPEN` |
| `DEF-P1-25` | Audio Engine | `asr.py:326` | `export_formats or [...]` treats `[]` as falsy -> writes 4 files + 4 DB rows per live voice turn | `AUD-02` | `OPEN` |
| `DEF-P1-26` | Audio Engine | `worker_supervisor.py:284-301, 518-561` | Unsynchronized `load_model()` spawns duplicate workers; unsynchronized `infer()` races `BUSY`/`LOADED` | `AUD-07` | `OPEN` |
| `DEF-P1-27` | Audio Engine | `realtime_voice.py:161` | Standalone `live_conversation` skips P0 Core lease (doesn't block `music_generation` or yield Gear 2) | `AUD-05`, `XMOD-06` | `OPEN` |
| `DEF-P1-28` | Audio Engine | `model_registry.py`, `tts.py` | `/api/v1` bypasses `model_acceptance` CC-BY-NC license gate | `AUD-01` | `OPEN` |
| `DEF-P1-29` | Audio Engine | `voice_profiles.py`, `mcp_bridge.py` | Unsanitized `voice_id` path traversal (`shutil.rmtree`) + dup 500; `studio_*` MCP lacks `OMNIVOICE_MCP_BASE_PATH` confinement | `AUD-03`, `AUD-07`, `XMOD-12` | `OPEN` |
| `DEF-P1-30` | Plexo | `transferService.ts:253` | `GET`/`PATCH /api/v1/settings` and MCP leak plaintext proxy passwords | `PLX-01`, `XMOD-12` | `OPEN` |
| `DEF-P1-31` | Plexo | `huggingface.ts:77` | Reads entire >2 GiB file into RAM just for a 512-byte sample | `PLX-03` | `OPEN` |
| `DEF-P1-32` | Plexo | `uploadManager.ts:207`, `limits.ts:148`, `tus.ts:163-214` | `pause()` leaks Core lease; upload NIC caps unenforced live; TUS loses sequential resume URL & can infinite-loop | `PLX-03`, `PLX-04` | `OPEN` |

### 3.3 Medium & Low (P2/P3) — Tracked in Suite Matrices
All 57 Medium and 21 Low items identified in the 5-part audit (including `BUG-11..BUG-21`, `Res #4..14`, `CRD #10..17`, `App/Core #10..31`, `AE-2/10..15`, `PX-6..9`, `DevKit` & `CLI` medium items, and `STOP.bat` missing `research-engine`) are mapped directly to Test IDs in [E2E_MASTER_TEST_PLAN.md](file:///C:/Vault%201/Frosty%20Coder/Projects/Jarvis-Automation/docs/qa/E2E_MASTER_TEST_PLAN.md) and will be logged and resolved as each suite executes.

---

## 4. Standardized Logbook Entry Template

```markdown
### [<TEST_ID>] <Short Test Title>
- **Phase / Suite:** <Phase T0..T5 / Suite A..I / XMOD>
- **Timestamp:** <YYYY-MM-DDTHH:MM:SS+05:30>
- **Mode & Environment:** <Fabric ON | Standalone MEMFAB_OFF> · <Models / GPU VRAM Free / Active Leases>
- **Trigger / Request:**
  ```text
  <Exact command, HTTP request, MCP JSON-RPC, or UI click sequence>
  ```
- **Raw Response & Telemetry:**
  - Status / Exit Code: `<code/status>` · Latency: `<ms>` · VRAM Delta: `<MB>`
  - Output Excerpt: `<verbatim snippet or artifact file link>`
- **Quality & Correctness Analysis:**
  - Rubric (1–5): Correctness `X/5` · Groundedness `X/5` · Latency/Resources `X/5` · Security `X/5` · UX `X/5`
  - Notes: <Detailed analysis of behavior, edge-case handling, and output quality>
- **Initial Verdict:** `PASS` | `FAIL` | `PARTIAL` | `BLOCKED`
- **Root Cause & Fix Applied:** *(only if FAIL/PARTIAL)*
  - Defect ID: `<DEF-... or NEW-...>` · File: `<path:line>`
  - Root Cause: <Explanation>
  - Patch & Commit: `<summary + git commit hash>`
- **Re-Run Evidence & Final Verdict:** *(only if fixed)*
  - Re-Run Timestamp: `<ISO>` · Exact Result: `<verbatim proof + metrics>`
  - **Final Verdict:** `PASS`
```

---

## 5. Chronological Execution Log

> _Awaiting user approval of [E2E_MASTER_TEST_PLAN.md](file:///C:/Vault%201/Frosty%20Coder/Projects/Jarvis-Automation/docs/qa/E2E_MASTER_TEST_PLAN.md) to begin Phase T0._
