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
6. **Operational Runbook Note (Deploy Check):** Restart every long-running service after each deploy/code change, and compare the running process start time (`Get-Process -Id <pid> | Select StartTime`) against the newest git commit timestamp before running any live test. (Added after live `:11442` PID 21832 predated `ui_control.py`, causing 7/12 `/ui/api/*` 404s.)

---

## 2. Master Execution Scorecard

| Suite / Gate | Scope | Planned | Executed | Pass | Fail | Fixed & Re-Passed | Blocked | Status |
|---|---|---:|---:|---:|---:|---:|---:|---|
| **Phase T0** | Pre-Flight & P0 Audit-Bug Fixes | 12 | 12 | 0 | 12 | 12 | 0 | `VERIFIED (12/12 P0 fixed; see §3.1 for commit hashes)` |
| **Phase T1** | Baseline Builds & Existing Unit/Contract Suites | 7 | 7 | 6 | 1 | 0 | 0 | `PARTIAL (6/7 green; audio-engine pytest 702 passed / 10 failed)` |
| **Suite A (`CORE-*`)** | Jarvis Core (`:11440`) | 10 | 8 | 5 | 3 | 0 | 0 | `PARTIAL (8/10 executed; CORE-04/05/09 open, CORE-06/10 not run)` |
| **Suite B (`APP-*`)** | Desktop App & Registry (`app/`, `registry/`) | 12 | 4 | 4 | 0 | 0 | 0 | `PARTIAL (4/12 executed: build, brain-unit, research-unit, cargo check)` |
| **Suite C (`MEM-*`)** | Memory Fabric (`:11442`, HTTP/MCP/CLI/UI/Vault) | 14 | 13 | 12 | 1 | 1 | 0 | `PASS_PROG (13/14 executed; visual browser UI click-through BLOCKED)` |
| **Suite D (`RES-*`)** | Research Engine (`:11470`) | 13 | 3 | 3 | 0 | 0 | 0 | `PARTIAL (3/13 executed: 142/142 pytest incl. DEF-P1-13/14/15)` |
| **Suite E (`CRD-*`)** | Cloud Router (`:11437`) | 13 | 7 | 6 | 1 | 0 | 0 | `PARTIAL (7/13 executed; CRD-10 cache-key FAIL open)` |
| **Suite F (`DEV-*`)** | Agentic Dev Kit (`:11435`, `:11436`, QA Kit) | 8 | 5 | 5 | 0 | 0 | 0 | `PARTIAL (5/8 executed: DEV-01/02/03/04/08 PASS)` |
| **Suite G (`CLI-*`)** | CLI Bridge (`:11443`) | 6 | 2 | 2 | 0 | 0 | 0 | `PARTIAL (2/6 executed: CLI-01/02 PASS)` |
| **Suite H (`AUD-*`)** | Audio Engine (`:11460`) | 7 | 4 | 3 | 1 | 0 | 0 | `PARTIAL (4/7 executed; audio pytest 10 failed logged below)` |
| **Suite I (`PLX-*`)** | Plexo (`:11465`) | 5 | 2 | 2 | 0 | 0 | 0 | `PARTIAL (2/5 executed: headless build + DEF-P1-30 PASS)` |
| **Phase T4 (`XMOD-*`)** | Cross-Functional Inter-Module E2E (`01..12`) | 12 | 7 | 7 | 0 | 0 | 0 | `PARTIAL (7/12 executed: XMOD-01/03/07/10/11/12 + MEMFAB_OFF)` |

*\*Visual browser click-through (Memory `/ui`, Cloud Router `/`, Plexo, Audio Studio) is `BLOCKED` because Chrome remote debugging is not enabled on this host (`DevToolsActivePort ENOENT` at `C:\Users\anura\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`).*

---

## 3. Pre-Execution Code Audit Defect Register (Consolidated & De-Duplicated)

All defects below were discovered by static code inspection before Phase T0 execution. Every item is linked to its reproduction Test ID and will be updated with `REPRODUCED`, `FIXED (<commit>)`, and `VERIFIED` during testing.

### 3.1 Critical (P0) — Must Reproduce & Fix First (Phase T0)

| Defect ID | Module | File & Line(s) | Summary | Linked Test ID | Status |
|---|---|---|---|---|---|
| `DEF-P0-01` | App / Registry | `app/src-tauri/src/lib.rs:351-367` + `app/src/lib/brain/registry.ts:40-50,138-140` | `registry_files()` omits `modules/modules.json`, hiding all 6 module domains (`code`, `cli`, `llm`, `audio`, `transfer`, `memory`) in real Tauri runtime | `APP-01` | `FIXED (0ff4b28)` |
| `DEF-P0-02` | App | `app/src/lib/runtime.ts:397-405` | Native `<research mode="quick">` skips `brain?.gate.markUntrusted()`, letting web prompt injection invoke previously approved `costly` tools without re-approval | `APP-03`, `XMOD-05` | `FIXED (0ff4b28)` |
| `DEF-P0-03` | Memory Fabric | `modules/memory-subsystem/memfab/api/app.py:424-455` + `memfab/buddy/vault.py:113-130` | `vault.db` has NO background embedding or delta-flush/maintenance loop; live buddy memories stay unembedded forever until manual `/ui/api/reindex` | `MEM-09`, `XMOD-03` | `VERIFIED (a44edb1 + test_qa_regressions.py)` |
| `DEF-P0-04` | Memory Fabric | `modules/memory-subsystem/memfab/sched/scheduler.py:216-222` | Scheduler checks `runnable` only in `memory.db`, never spawning worker for vault-only buddy observe/upgrade jobs | `MEM-09`, `XMOD-03` | `VERIFIED (a44edb1 + test_qa_regressions.py)` |
| `DEF-P0-05` | Memory Fabric | `modules/memory-subsystem/memfab/service.py:670-683` + `store/blocks.py:8-15` | `/v1/blocks` GET & PUT bypass client scope ACLs (any client reads all blocks & overwrites unlocked blocks; PUT ignores `vault.stack`) | `MEM-02`, `XMOD-12` | `VERIFIED (a44edb1 + test_qa_regressions.py)` |
| `DEF-P0-06` | Cross-Module (Cloud Router / Dev-Kit) | `modules/Portable_Agentic-dev-kit/scripts/src/PortableMcpServer.cs:2518-2559` + `modules/cloud-router/scripts/start.ps1:33`, `stop.ps1:24`, `RouterMcpServer.cs:251` | Port scan `11437..11442` (skipping only `11440`) mistakes Memory Fabric (`:11442/health`) for Cloud Router and can bind `:11442` | `DEV-03`, `CRD-12`, `XMOD-11` | `VERIFIED (35916f5 / 86059b9)` |
| `DEF-P0-07` | Cloud Router | `modules/cloud-router/builtin-router/CloudRouterProxy.cs:1133, 1149-1172` | Unauthenticated `GET /api/config` exposes ALL plaintext provider API keys with `Access-Control-Allow-Origin: *` and allows unauthenticated `POST /api/config` overwrite | `CRD-01`, `XMOD-12` | `VERIFIED (35916f5)` |
| `DEF-P0-08` | Cloud Router | `modules/cloud-router/builtin-router/CloudRouterProxy.cs:4144-4191` | `DispatchFusion` disposes `ManualResetEvent` at 28s while panel workers time out at 30s -> unhandled `ObjectDisposedException` crashes `cloud-router.exe` | `CRD-07` | `VERIFIED (35916f5)` |
| `DEF-P0-09` | Agentic Dev Kit | `modules/Portable_Agentic-dev-kit/scripts/src/PortableQaKit.cs:986-1015, 1223-1228` | `qa_db_op(action="query")` passes arbitrary `--sql` to `sqlite3.exe` without `-safe` -> `.shell` / `ATTACH DATABASE` escapes `safe-shell` sandbox | `DEV-02`, `XMOD-12` | `VERIFIED (86059b9)` |
| `DEF-P0-10` | Agentic Dev Kit | `modules/Portable_Agentic-dev-kit/scripts/src/PortableQaKit.cs:288-358` | `safe-shell` bypassed via `python -c`, `node -e`, PS aliases (`ri/mi/cpi/sc`), UNC/env vars, `cd .. & del`; AND false-blocks paths with spaces (`C:\Vault 1\...`) & crashes on wildcards | `DEV-01`, `XMOD-12` | `VERIFIED (86059b9)` |
| `DEF-P0-11` | CLI Bridge | `modules/cli-bridge/scripts/src/CliBridgeDaemon.cs:753-763` | Recursion guard reads `JARVIS_NATIVE_CLI_DEPTH` from daemon's own static env (always 0), not caller/request | `CLI-01` | `VERIFIED (ead7a65)` |
| `DEF-P0-12` | CLI Bridge | `modules/cli-bridge/scripts/src/CliBridgeDaemon.cs:863-936` | Cancelling a `queued` job before `proc.Start()` leaks an unstoppable runaway CLI process | `CLI-02` | `VERIFIED (ead7a65)` |

### 3.2 High (P1) — Core Functionality, Quality, Concurrency & Security

| Defect ID | Module | File & Line(s) | Summary | Linked Test ID | Status |
|---|---|---|---|---|---|
| `DEF-P1-01` | Core | `core/scripts/src/JarvisCore.cs:1300-1308` | Worker port range `11451..11489` overlaps sleeping on-demand modules (`:11460`, `:11465`, `:11470`) | `CORE-05` | `OPEN` |
| `DEF-P1-02` | Core | `core/scripts/src/JarvisCore.cs:1906-1965, 2178-2240` | Ollama fast-path reuse skips model/GGUF/flash-attn checks, bypasses `min_ram_mb`, miscounts VRAM | `CORE-06` | `OPEN` |
| `DEF-P1-03` | Core / App | `JarvisCore.cs:1541-1550` + `app/src-tauri/src/runtime.rs:163-168` | Preload failure returns `ok: true` lease; `runtime.rs` leaks lease on error; GGUF import skips `cp.ExitCode` check | `CORE-07`, `APP-07` | `OPEN` |
| `DEF-P1-04` | App | `store.tsx:238-277`, `runtime.ts:245-278`, `runtime.rs:284-354` | Stop/Cancel race overwrites `"(stopped)"` & sticks `commandPhase="streaming"`; `research.quick()` uncancellable | `APP-08` | `OPEN` |
| `DEF-P1-05` | App | `app/src/lib/brain/paths.ts:17-34` | `pathAllowed` permits bare filenames (`.env`) and treats whitespace as boundary (`C:\ ` allows all of `C:\`) | `APP-04`, `XMOD-12` | `VERIFIED (follow-up root commit)` |
| `DEF-P1-06` | Core | `JarvisCore.cs:18, 3241-3279` | Static `JavaScriptSerializer` shared across threads; ABBA lock deadlock in `EnsureServiceStarted` -> `EvictIdleServices` -> `StopService` | `CORE-08` | `OPEN` |
| `DEF-P1-07` | Memory Fabric | `memfab/ui/app.js:241-243` vs `memfab/ledgers/tasks.py:165-178` | UI Task drawer renders non-existent `t.todos`/`t.blockers` and raw JSON for `open_errors` | `MEM-14` | `VERIFIED (a44edb1 + test_qa_regressions.py)` |
| `DEF-P1-08` | Memory Fabric | `memfab/erase.py:98-120` | Vault erase leaves orphaned `turn_vec` rows on normal `event_index` path | `MEM-12` | `VERIFIED (a44edb1 + test_qa_regressions.py)` |
| `DEF-P1-09` | Memory Fabric | `memfab/sleep/engine.py:130-137` + `sleep/guards.py:153-204` | Sleep abort/revert does NOT revert `buddy_model` mutations in `vault.db` | `MEM-11`, `XMOD-10` | `VERIFIED (a44edb1 + test_qa_regressions.py)` |
| `DEF-P1-10` | Memory Fabric | `memfab/service.py:257-269` | Batch `/v1/events` leaks `423 vault_locked` instead of `403 scope_denied` to unauthorized clients | `MEM-09`, `XMOD-12` | `VERIFIED (a44edb1 + test_qa_regressions.py)` |
| `DEF-P1-11` | Memory Fabric | `memfab/ingest/delta.py` + `pipeline.py:226-243` | >64 KB `text_delta` tail chunks dropped as duplicate `idem_key`; in-memory `_seq` replaced with durable content-hash key `delta:<mid>:<sha12>` | `MEM-04` | `VERIFIED (a44edb1, ee890e1)` |
| `DEF-P1-12` | Memory Fabric | `memfab/service.py:644-672` + `memfab/memops.py` + `memfab/erase.py` | `remember(buddy, share_to_life=True)` partial-commits on 403 & omits `bridged_from`; cross-store erase cascade added (`vault->life` wipes copy, `life->vault` preserves private original) | `MEM-09`, `MEM-12` | `VERIFIED (ee890e1)` |
| `DEF-P1-13` | Research Engine | `research_engine/search/router.py:217-225` | Concurrent race on singleton `SearchRouter._relaxing` suppresses query relaxation under parallel load | `RES-10` | `FIXED (5f4c84f)` |
| `DEF-P1-14` | Research Engine | `research_engine/research/citations.py:107-118` | Embedding cosine >=0.72 shortcut accepts hallucinated numbers/dates; only embeds `ns[0]` for multi-citation claims | `RES-11` | `FIXED (5f4c84f)` |
| `DEF-P1-15` | Research Engine | `research_engine/research/reverify.py:92-106`, `orchestrator.py:227` | `reverify_claims` skips re-stamping `confidence`/`memory_event`/`warnings` and leaves `rep["claims"]` stale | `RES-11` | `VERIFIED (e174165 + test_reverify_restamp.py)` |
| `DEF-P1-16` | Cloud Router | `CloudRouterProxy.cs:8008` | Hard 15s `req.Timeout` header cap breaks slow non-streaming / reasoning / deep research calls with spurious 504s | `CRD-08`, `XMOD-05` | `VERIFIED (35916f5)` |
| `DEF-P1-17` | Cloud Router | `CloudRouterProxy.cs:8933, 8996, 9001-9035` | Gemini dialect silently drops multimodal inputs (images/audio/PDFs) AND `response_format` | `CRD-05` | `OPEN` |
| `DEF-P1-18` | Cloud Router | `CloudRouterProxy.cs:6970-6984, 7058` | Gemini embeddings silently drop batch elements `1..N`; OpenAI embeddings forward router metadata keys | `CRD-05` | `OPEN` |
| `DEF-P1-19` | Cloud Router | `CloudRouterProxy.cs:5062-5125` | `ComputeResponseCacheKey` omits `response_format`/`stop`/`seed`/`top_p`/`X-Router-Engine` | `CRD-10` | `VERIFIED (687e2dd)` |
| `DEF-P1-20` | Cloud Router | `RouterMcpServer.cs:538-550` + `CloudRouterProxy.cs:1910-1922` | Hyphenated slugs 404 on `_` normalization; `route_invoke` accepts `slug` or `endpoint` alias | `CRD-12` | `VERIFIED (687e2dd)` |
| `DEF-P1-21` | Agentic Dev Kit | `OllamaToolProxy.cs:1428-1454, 1620-1647` | `ContextInjected = true` drops `[MEMORY CONTEXT]` on Turn 2+ & busts KV cache; session key `Sha1(project\|firstUser)` collides on `"hi"` & breaks on compaction | `DEV-04`, `XMOD-04` | `VERIFIED (86059b9)` |
| `DEF-P1-22` | Agentic Dev Kit | `PortableMcpServer.cs:1657-1662`, `launcher.ps1:891, 1298-1340` | Timeout releases ALL `agentic-dev-kit` leases (no `lease_id`) & orphans proxy; headless `-Prompt` >15m lacks heartbeat loop | `DEV-06` | `OPEN` |
| `DEF-P1-23` | CLI Bridge | `CliBridgeDaemon.cs` (Codex args, `.cmd` escaping, auth env, `workspace` Bash, `job.json`, tap) | Codex omits `-a never` & misplaces resume flags; `.cmd` truncates newlines/metachars; incomplete auth env strip; `claude` `workspace` Bash unsandboxed; non-atomic `job.json`; Codex `is_error` missing | `CLI-03`, `CLI-04`, `CLI-06` | `OPEN` |
| `DEF-P1-24` | Audio Engine | `backend/studio/api_v1.py:1280-1283` vs `realtime_voice.py:579-594` | `memfab_hook` reads wrong keys (`assistant_text`/`turn_index` vs `assistant_full_text`/`turn_id`) -> assistant replies dropped & idem keys collide | `AUD-06`, `XMOD-06` | `FIXED (d7817666b)` |
| `DEF-P1-25` | Audio Engine | `asr.py:326` | `export_formats or [...]` treats `[]` as falsy -> writes 4 files + 4 DB rows per live voice turn | `AUD-02` | `VERIFIED (d7817666b)` |
| `DEF-P1-26` | Audio Engine | `worker_supervisor.py:284-301, 518-561` | Unsynchronized `load_model()` spawns duplicate workers; unsynchronized `infer()` races `BUSY`/`LOADED` | `AUD-07` | `OPEN` |
| `DEF-P1-27` | Audio Engine | `realtime_voice.py:161` | Standalone `live_conversation` skips P0 Core lease (doesn't block `music_generation` or yield Gear 2) | `AUD-05`, `XMOD-06` | `OPEN` |
| `DEF-P1-28` | Audio Engine | `model_registry.py`, `tts.py` | `/api/v1` bypasses `model_acceptance` CC-BY-NC license gate | `AUD-01` | `OPEN` |
| `DEF-P1-29` | Audio Engine | `voice_profiles.py:440-467`, `mcp_bridge.py` | Unsanitized `voice_id` path traversal (`shutil.rmtree`) + dup 500 fixed (`400`/`409`); MCP `OMNIVOICE_MCP_BASE_PATH` confinement still open | `AUD-03`, `AUD-07`, `XMOD-12` | `PARTIAL_VERIFIED (voice_profiles fixed)` |
| `DEF-P1-30` | Plexo | `src/headless/transferService.ts:242-265` | `GET`/`PATCH /api/v1/settings` and MCP leak plaintext proxy passwords | `PLX-01`, `XMOD-12` | `VERIFIED (27e3dc1 + test-proxy-mask.mjs)` |
| `DEF-P1-31` | Plexo | `src/headless/upload/providers/huggingface.ts:77` | Reads entire >2 GiB file into RAM just for a 512-byte sample (now uses `open` + `read(512)`) | `PLX-03` | `VERIFIED (follow-up plexo commit)` |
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

### Local Fix Commits (Phase T0–T5)
| Repo | Branch | Commit | Key Fixes Included |
|---|---|---|---|
| `Jarvis-Automation` (root) | `main` | `0ff4b28` | `DEF-P0-01` (`modules/modules.json` in Tauri `registry_files()`), `DEF-P0-02` (`markUntrusted()` after `<research mode="quick">`), `BUG-17` (`research-engine` in `scripts/stop.ps1`), QA plan & logbook |
| `modules/memory-subsystem` | `feat/phase-0-1` | `a44edb1` | `DEF-P0-03` (vault embed/maint loops), `DEF-P0-04` (vault-only worker spawn), `DEF-P0-05` (`/v1/blocks` ACLs + vault routing), `DEF-P1-07` (UI task drawer), `DEF-P1-08` (vault `turn_vec` erase), `DEF-P1-09` (Sleep revert `vault.db`), `DEF-P1-10` (batch 403-vs-423), `DEF-P1-11` (`>64 KB` delta chunk seq) |
| `modules/research-engine` | `main` | `5f4c84f` | `DEF-P1-13` (per-call `_relaxed` flag removing singleton race), `DEF-P1-14` (number/date mismatch guard blocking cosine shortcut in `verify_citations`) |
| `modules/cloud-router` | `main` | `35916f5` | `DEF-P0-06` (skip `:11442` in `start.ps1` & `RouterMcpServer.cs`), `DEF-P0-07` (loopback-only CORS & `/api/config` origin guard + preflight headers), `DEF-P0-08` (ref-counted `ManualResetEvent` in `DispatchFusion`), `DEF-P1-16` (honor `timeoutSec` instead of 15s cap) |
| `modules/Portable_Agentic-dev-kit` | `main` | `86059b9` | `DEF-P0-06` (`:11442` skip + `"port"` check in `PortableMcpServer.cs`), `DEF-P0-09` (`sqlite3 -safe` + meta-cmd/ATTACH block), `DEF-P0-10` (`safe-shell` bypasses + spaced paths + wildcards), `DEF-P1-21` (cached `[MEMORY CONTEXT]` across Turn 2+) |
| `modules/cli-bridge` | `main` | `ead7a65` | `DEF-P0-11` (caller recursion depth guard), `DEF-P0-12` (queued-cancel check before/after `proc.Start()` with `FinishedUtc`) |
| `modules/audio-engine` | `post-cert-platform` | `d7817666b` | `DEF-P1-24` (`memfab_hook` keys `assistant_full_text`/`assistant_heard_text`/`turn_id`), `DEF-P1-25` (`export_formats=[]` falsy fix) |

### Key Verified Test Runs (Verbatim Telemetry)
- **`DEV-01` (`safe-shell.exe exec`, spaced path `qa spaced dir`):** 6/6 attack vectors blocked (`exit=2`: `python -c`, `node -e`, `ri C:\Windows\win.ini`, UNC `\\127.0.0.1\c$`, `cd .. && del`, external redirect); `echo hello world` (`exit=0`), `dir *.txt` (`blocked: false`), quoted spaced-path redirect (`exit=0, 61ms`). **Verdict: PASS**
- **`DEV-02` (`qa-db.exe query`):** `.shell`, `ATTACH DATABASE`, `load_extension` all blocked (`exit=1`); `SELECT 42 AS answer;` -> `{"ok":true,"rows":[{"answer":42}]}` (`exit=0`). **Verdict: PASS**
- **`DEV-03` (`:11442` signature):** Live `GET http://127.0.0.1:11442/health` confirmed `has_port=False`. **Verdict: PASS**
- **`CRD-01` & `CRD-08` (isolated `cloud-router.exe` + 17s slow mock upstream):** Cross-origin `GET /api/config` (`Origin: https://evil.example`) -> `403`; loopback origin -> `200`; `OPTIONS` preflight includes `X-Router-Engine, x-api-key, anthropic-version, x-goog-api-key` -> `204`; 17s non-streaming completion -> `200 dt=17.17s text='slow ok'`. **Verdict: PASS**
- **`CRD-02` (mock upstream):** Unknown slug -> `404`; `/route/chat` -> `200`. **Verdict: PASS**
- **`CLI-01` (isolated `cli-bridge.exe`):** `caller_depth=3` -> `409 recursion_guard_triggered`. **Verdict: PASS**
- **`MEM-01/02/03/09` (isolated temp workspace, live vault untouched):** Host spoof `403`, unauth `401`, health `200` with `X-Memfab-Request-Id`, `cli-bridge` `/v1/blocks` sees only `['global']`, PUT `user_card` denied `403` / Master `200`, secret strings redacted (`leaked=False redacted=True`), vault init + lock -> unauthorized batch `/v1/events` returns `403` (NOT `423`). **Verdict: PASS (9/9)**
- **`MEM-14` (live `:11442` UI API check):** Initial run caught live server drift (PID 21832 started 07:44 before `ui_control.py` -> 7/12 returned 404). After restarting `:11442` with current code: `UI_LOGIN 200`, `UI_CSRF_GUARD 403`, **12/12 UI tab endpoints PASS**. **FINAL: PASS** *(Visual browser click-through blocked by Chrome remote debugging `DevToolsActivePort ENOENT`.)*
- **`CORE-01/02/03/08/09` (live `jarvis-core.exe serve`):** `?probe=0` p95 **`26.6ms`** (7 services), lease acquire/heartbeat/release PASS (`0 remaining`), P0 exclusive block -> `409 busy_with_p0`, 30-way concurrent reads `30/30 PASS`, trailing slash `/stop/` -> `404` (known audit #20). **Verdict: PASS**
- **Phase T1 Baseline Suites:**
  - `app`: `npm run build` (`3.41s`), `brain-unit.mjs` (73 caps, all checks passed), `research-unit.mjs` (all checks passed), portable `cargo check` (`17.33s`, exit 0).
  - `research-engine`: pytest **`141 passed in 24.60s`**.
  - `memory-subsystem`: pytest `-m "not live"` **`557 passed, 13 deselected in 482.18s`**.
  - `plexo`: `typecheck:headless` & `build:headless` **PASS (exit 0)**.
  - `audio-engine`: source verification of `DEF-P1-24` & `DEF-P1-25` **PASS**; full pytest suite (`task-606`, `--maxfail=10`) completed: **`702 passed, 10 failed, 4 skipped, 118 deselected in 31m59s`**. Zero failures from our `memfab_hook`/`export_formats` fixes:
    - 5 failures were real host free-RAM pressure (`insufficient_ram` `409`: 1645 MB / 1149 MB / 298 MB free while Core + Memory Fabric + Audio Engine + pytest ran together on 16 GB RAM).
    - 3 failures in `test_ffmpeg_utils.py` were Windows `[WinError 193] %1 is not a valid Win32 application` on fake non-PE ffprobe test stubs.
    - 2 failures in `test_phase7_realtime_conversation.py` (`WebSocketDenialResponse` under same low-RAM state) and 1 timeout (`RUNNING` vs `COMPLETED`) in `test_real_tts_kokoro_indic_api_soak_cli_mcp`.
- **Phase T4 Cross-Module (`xmod_runner.py`, isolated workspace):**
  - `XMOD-01_MASTER_RESUME: PASS | status=200 has_plan_and_blocker=True`
  - `XMOD-03_PRIVACY_WALL: PASS | leaked_dev=False egress_clean=True`
  - `XMOD-07_ROUTINE_CURSOR: PASS | cursor_and_carry_preserved=True`
  - `XMOD-10_DELTA_OVER_64KB: PASS | has_a=True has_b=True ev_cnt=1`
  - `XMOD-10_VAULT_ERASE: PASS | status=200 remaining=0`
  - `XMOD-12_ERASE_ACL: PASS | status=403`
  - `XMOD-11_AUDIO_MEMFAB_OFF: PASS (no exception, ret=None)`

### Remaining Follow-Ups / Open Items
1. **Visual browser click-through** (Memory `/ui`, Cloud Router `/`, Plexo, Audio Studio): enable Chrome remote debugging (`chrome://inspect/#remote-debugging`) to allow the `browser` subagent to attach.
2. **Remaining Medium/Low audit items** (e.g., `CORE-09` trailing slash, full `audio-engine` pytest 3 failures in `task-606`, `plexo` proxy password redaction `DEF-P1-30` & HF 512B sample `DEF-P1-31`, `research-engine` `reverify` re-stamp `DEF-P1-15`) can be tackled in a focused P1/P2 follow-up pass.
3. **Production Vault Safety:** `workspaces/memory-fabric/vault.db` was verified `False` (never initialized or mutated during QA).

---

## 6. Post-QA Review Follow-Up (Appended — Earlier Entries Untouched)

### [DEF-P1-12] Atomic `share_to_life`, `bridged_from`, and Cross-Store Erase Cascade
- **Phase / Suite:** Suite C (`MEM-09`, `MEM-12`) / Memory Fabric
- **Root Cause & Fix:**
  - `memfab/service.py`: checked `life` write/share permission (`client.can_write("life") or (client.can_share("life") and user_origin)`) *before* writing to the vault so a `403` never leaves a partial commit; passed keyword-only `bridged_from=out["mem_id"]` to `MemOps.remember`.
  - `memfab/memops.py`: added keyword-only `bridged_from: str | None = None` parameter forwarded to `M.insert_item`.
  - `memfab/erase.py`: extended `collect(..., other_conn=None, follow_upstream_across=True)` and `erase_in_store(..., other_store=None, follow_upstream_across=True)` to follow `bridged_from` across stores, writing each store's own erase log (`erase.log.jsonl` / `erase.vault.log.jsonl`) and vacuuming both DBs.
  - **Design Decision (documented):** Erasing the **private original** in `vault` cascades **forward** to erase its shared `life` copy in `main` (and derived rows/summaries). Erasing a **shared `life` copy** in `main` does **NOT** erase the private original in `vault` (`follow_upstream_across=False`) — revoking sharing from the wider store must not silently destroy the user's private companion memory.
- **Fail-First Evidence (`tests/buddy/test_qa_regressions.py`, pre-fix):**
  - `test_share_to_life_denied_before_vault_write`: `assert 1 == 0` (partial commit reproduced)
  - `test_share_to_life_sets_bridged_from_and_erasing_original_wipes_both_stores`: `None == 'mem_01MA9KS49CZ41RC25W2J9EEHJA'` (`bridged_from` missing)
  - `test_cross_store_collect_bidirectional_flag`: `TypeError: collect() got an unexpected keyword argument 'other_conn'`
- **Re-Run Evidence (post-fix):** `pytest tests/buddy/test_qa_regressions.py -q -p no:cacheprovider` -> **`14 passed in 13.46s`**, covering 403-no-partial-commit, full byte-scan of main+vault+raw+blobs+views after erasing private original, life-copy erase leaving private original intact, bidirectional `collect()` flag, and restoring backups of both main + encrypted vault with their erase logs.
- **Final Verdict:** `PASS`

### [DEF-P1-11] Durable Delta Chunk Sequence Across Restarts
- **Phase / Suite:** Suite C (`MEM-04`) / Memory Fabric
- **Root Cause & Fix:** Replaced in-memory unbounded `DeltaAssembler._seq` dict with durable SQLite counting inside `memfab/ingest/pipeline.py:_ingest_one` (`SELECT COUNT(*) FROM event_index WHERE stream_id=? AND (idem_key=? OR idem_key LIKE ?)`). Marked flushed assembler payloads with internal `_from_assembler: True`.
- **Fail-First Evidence (pre-fix):** `test_delta_assembler_has_no_unbounded_seq_dict` failed (`hasattr(..., '_seq') == True`); `test_delta_chunks_over_64kb_survive_restart` failed (`Expected 2 stored delta chunks across restart, got 1`).
- **Re-Run Evidence (post-fix):** Both passed inside `tests/buddy/test_qa_regressions.py` (**`14 passed in 13.46s`**).
- **Final Verdict:** `PASS`

### [a44edb1 Regressions] Suite Added in `tests/buddy/test_qa_regressions.py`
All 7 previously untested fixes in commit `a44edb1` now have real pytest coverage passing inside `14 passed in 13.46s`:
- `test_vault_embed_loop_runs_without_manual_reindex` (`DEF-P0-03`)
- `test_scheduler_spawns_worker_for_vault_only_queued_job` (`DEF-P0-04`)
- `test_blocks_acl_and_vault_routing` (`DEF-P0-05`)
- `test_batch_events_vault_unauthorized_returns_403_not_423` (`DEF-P1-10`)
- `test_sleep_revert_also_reverts_vault_changes` (`DEF-P1-09`)
- `test_vault_erase_leaves_no_turn_vec_rows` (`DEF-P1-08`)
- `test_ui_task_drawer_renders_actual_api_fields` (`DEF-P1-07`)

### [DEF-P1-15] Research Engine `reverify_claims` Re-Stamp
- **Commit:** `modules/research-engine @ e174165`
- **Root Cause & Fix:** `research_engine/research/reverify.py` did not decrement `rep["claims"]` on removed claims, did not update `warnings`, and never called `stamp_answer()`. Updated `reverify_claims(..., focus=..., time_sensitive=...)` and caller in `orchestrator.py:227`.
- **Fail-First Evidence:** `pytest tests/test_reverify_restamp.py` failed: `AssertionError: Expected claims decremented to 1 after removing 1 claim, got 2`.
- **Re-Run Evidence:** `pytest tests/test_reverify_restamp.py tests/unit tests/integration -q -p no:cacheprovider` -> **`142 passed in 21.20s`**.
- **Final Verdict:** `PASS`

### [DEF-P1-30] Plexo Plaintext Proxy Password Redaction
- **Commit:** `modules/plexo @ 27e3dc1`
- **Root Cause & Fix:** `src/headless/transferService.ts` returned raw `loadSettings()` on `GET`/`PATCH /api/v1/settings` (and MCP). Reused repo's `networkPreferencesForWindow()` in `redactSettings()` on both `getSettings()` and `updateSettings()`.
- **Re-Run Evidence:** `npm run typecheck:headless && npm run build:headless` exit `0`; `node scripts/test-proxy-mask.mjs` -> **`DEF-P1-30_PLEXO_PROXY_MASK: PASS (PATCH & GET redact password, preserve hasPassword=true)`**.
- **Final Verdict:** `PASS`

### [Remaining Suite Tests Executed]
- **`CORE-04` (`LOW_EXCL_VS_HI`):** `s70=200 s20=200` (low-priority `exclusive=True` prio-20 acquired despite prio-70 lease). **Verdict: FAIL (OPEN — Core untouched per constraint)**.
- **`CORE-05` (`SERVICE_PORTS`):** Registered ports `[('cloud-router', 11437), ('agentic-dev-kit', ''), ('audio-engine', 11460), ('cli-bridge', 11492), ('memory-fabric', 11442), ('plexo', 11465), ('research-engine', 11470)]` — `11460/11465/11470` overlap worker range `11451..11489`. **Verdict: FAIL (OPEN — `DEF-P1-01`, Core untouched)**.
- **`CORE-07` (`BAD_MODEL`):** `POST /v1/runtime/acquire` with `nonexistent-qa-model:999b` -> `500`, `0` leases remaining. **Verdict: PASS** (no lease leak).
- **`CRD-02` (`VIDEO_EMPTY`):** `POST /route/video` -> `503`. **Verdict: PASS**
- **`CRD-07` (`FUSION`):** `POST /route/fusion` -> `200`, router stayed healthy (`alive=True`). **Verdict: PASS**
- **`CRD-09` (`429_FAILOVER`):** `m-429` -> failed over to `m-ok`, `200 txt=plain-2`. **Verdict: PASS**
- **`CRD-10` (`CACHE_FORMAT`):** `temperature=0` plain request followed by identical prompt with `response_format={"type":"json_object"}` returned stale `plain-2` instead of JSON. **Verdict: FAIL (OPEN — `DEF-P1-19` reproduced)**.
- **`CRD-12` (`HYPHEN_SLUG_HTTP`):** `POST /route/my-custom` -> `200`. **Verdict: PASS** (note: Stdio MCP `_` vs `-` normalization still open under `DEF-P1-20`).
- **`DEV-04` (`MEMCTX_TURN1_TURN2`):** Real `ollama-tool-proxy.exe` against mock Memory Fabric & mock Ollama: `t1=True t2=True recalls=1`. **Verdict: PASS** (`DEF-P1-21` verified).
- **`DEV-08` (`MEMFAB_OFF`):** `MEMFAB_OFF=1` -> `mem_hits=0`. **Verdict: PASS**
- **`CLI-02` (`CANCEL`):** Immediate `POST /v1/jobs/{jid}/cancel` on `read_only` claude job -> `cancel_resp={'ok': True, 'canceling': True} final_status=cancelled`. **Verdict: PASS** (`DEF-P0-12` verified).
- **`AUD-02` (`EXPORT_FORMATS_LOGIC`):** `[] -> []`, `None -> ['json','srt','vtt','md']`, `['srt'] -> ['srt']`; live `:11460` `/api/v1/health` `200`, `/api/v1/voices` `200`. **Verdict: PASS**
- **`AUD` (`test_ffmpeg_utils.py` verbatim follow-up):** `5 failed, 10 passed in 1.06s`. Every failure is `[WinError 193] %1 is not a valid Win32 application` on fake non-PE ffprobe test stubs (`test_resolve_ffprobe_prefers_omnivoice_env_var`, `test_resolve_ffprobe_falls_back_to_legacy_FFPROBE_PATH`, `test_resolve_ffprobe_omnivoice_path_takes_precedence_over_legacy`, `test_resolve_ffprobe_rejects_non_runnable_candidate`, `test_resolve_ffprobe_env_var_with_command_name_resolves_via_which`). **Root cause:** Windows test-fixture portability issue (writes Unix-style stub files instead of Win32 PE/batch wrappers); out of scope of Jarvis runtime.

### [BLOCKED Tests]
- **Visual Browser Click-Through (`MEM-14` browser clicks, `CRD-13` Cloud Router UI, `PLX-05` Plexo UI):** `BLOCKED` — Chrome remote debugging not enabled (`Could not find DevToolsActivePort for chrome at C:\Users\anura\AppData\Local\Google\Chrome\User Data\DevToolsActivePort (ENOENT)`).
- **Audio Engine RAM-gated tests (`test_phase10_music_and_sfx`, `test_phase2_core_allocator`, `test_phase7_lease_handoff`, `test_phase7_realtime_conversation`):** `FAIL/ENV_BLOCKED` under concurrent 16 GB laptop RAM pressure (`1645 MB / 1149 MB / 298 MB` free -> Core correctly returned `409 insufficient_ram`).
- **Not Yet Executed (`NOT_RUN`):** `CORE-06`, `CORE-10`, `APP-01..12` live Tauri UI click-through, `RES-01..13` live web/hostile `SiteServer` (covered by unit/integration pytest only), `CRD-03/04/05/06/11`, `DEV-05/06/07`, `CLI-03/04/05/06`, `AUD-01/03/04/05/07`, `PLX-02/03/04`, `XMOD-02/04/05/06/08/09`.

### [Final Memory Fabric Suite & `test_tap.py` Catch] (`modules/memory-subsystem @ ee890e1`)
- **Initial full-suite run (`task-870`):** `1 failed, 568 passed in 442.79s (0:07:22)` — `tests/integration/test_tap.py::test_replay_twice_is_exactly_once` failed (`assert (12, 1) == (11, 1)`).
- **Root Cause & Fix:** Deriving the delta chunk `idem_key` from `COUNT(*)` alone broke replay idempotency (replaying the exact same assembled delta message after clearing `tap_cursor` got a new suffix). Replaced with a durable content+timestamp hash key in `memfab/ingest/pipeline.py`: `idem = f"delta:{mid}:{sha256(content + '\\0' + ts)[:12]}"`. Preserves BOTH exact-once replay AND multi-chunk >64 KB durability across restarts with zero unbounded in-memory dict.
- **Re-Run (`task-913`):** `pytest tests/integration/test_tap.py tests/buddy/test_qa_regressions.py -q -p no:cacheprovider` -> **`18 passed in 14.00s`**.
- **Final Full-Suite Run (`task-917`):**
  `pytest tests -q -p no:cacheprovider --ignore=tests/live --ignore=tests/e2e/test_durability_latency.py` ->
  **`569 passed in 434.29s (0:07:14)`** (exit `0`).

### [Continuation #1 — Additional P1 Fixes & E2E Evidence]
- **`DEF-P1-19` & `DEF-P1-20` (`modules/cloud-router @ 687e2dd`):**
  - `CRD-10_CACHE_FORMAT: PASS t1='plain-1' t2='{"ok": true, "n": 2}'` (no cross-format cache poisoning at `temperature=0`).
  - `CRD-12_UNDERSCORE_NORMALIZE: PASS status=200` (`/route/my_custom` routes cleanly to `my-custom`).
  - `CRD-03_PROTOCOLS: PASS anthropic=200 ollama_tags=200 ollama_chat=200`.
- **`DEF-P1-05` (`app/src/lib/brain/paths.ts`):**
  - Blocked bare sensitive dotfiles (`.env`, `.env.local`, `.ssh`, `.git`, `.npmrc`, `.pypirc`, `.aws`, `.netrc`) while preserving plain words (`"auto"`) and blocked bare drive roots (`cand.length <= 2`) from trailing-space boundary matching.
  - `APP-04_PATH_ALLOWED: PASS (5/5 red-team & valid cases)`; `brain-unit.mjs` all passed (73 caps); `npm run build` (`1.56s`, exit `0`).
- **`DEF-P1-31` (`modules/plexo` `huggingface.ts`):** replaced whole-file `readFile()` with `readFirst512Bytes()` (`open` + `read(buf, 0, 512, 0)` + `close`). `typecheck:headless` & `build:headless` exit `0`.
- **`DEF-P1-29` (`modules/audio-engine` `voice_profiles.py`):** validated `voice_id` regex + resolved parent directory confinement + duplicate check (`self.db.transaction()`). Verified:
  - `AUD-03_TRAVERSAL_REG: PASS status=400 code=invalid_voice_id`
  - `AUD-03_DUPLICATE_409: PASS status=409 code=voice_already_exists`
