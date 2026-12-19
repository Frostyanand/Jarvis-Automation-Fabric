# Jarvis capability registry

What the master can do, how it must do it, and how to do it well, kept out of its context until needed.

| Layer | Where | What it is | Who enforces it |
|---|---|---|---|
| **Capabilities** | `capabilities/*.json`, `mcp/*.json` | Every tool of every module, with a one-line summary, parameters, a permission class, async behaviour | the app (validation, gate, dispatcher) |
| **Protocols** | `app/src/lib/brain/*` (code) | Pathway hints, one call per reply, per-turn limits, approval gate, untrusted-content taint, memory hooks | code, never the model |
| **Skills** | `skills/<name>/SKILL.md` | Judgment guidance. `runs_on` says who reads it: `master` (small, loaded one at a time), `cloud` (planner/writer of the research engine), `cli` (injected into prompts for Claude Code, Codex, Antigravity, OpenCode) | the reader; ignoring a skill only lowers quality |

Rule of thumb: if getting it wrong would break state or safety, it is a protocol (code). If it only lowers quality, it is a skill.

## How the master sees it
- The system prompt holds only the **index** (one line per domain, about 400 tokens) plus the calling rules.
- `<read>audio</read>` returns the domain's tools with parameters; `<read>audio.speak</read>` one tool's full card.
- `<call id="audio.speak">{"text": "..."}</call>` runs it. The app validates the arguments against the module's own schema, applies defaults and locked values, asks the user when the permission class says so, runs it through the module's MCP server, and returns a compact `[result ...]`.
- Long jobs (`async`) run in the background; progress shows on the delegation card and the outcome is posted as a follow-up message.
- At most one skill is added per turn, chosen by trigger patterns in code, never by the model.

## Permission classes
- `safe`: runs at once (reads, status, small local work).
- `costly`: the user approves once per capability (valid 30 minutes) because it uses time, GPU, quota or disk. Reading untrusted content in the same turn voids the approval.
- `external`: the user approves every time (leaves the machine, changes settings, cannot be undone, voice cloning, outbound calls).
- `escalate` raises the class by argument value (for example `permission_mode: "elevated"` on a CLI task becomes `external`).
- Output marked `untrusted` (web text, transcripts, agent reports, file contents) taints the turn: nothing costly or external can follow it without a fresh yes from the user.

## Adding a module
1. Make sure the module is in `modules/modules.json` with an `mcp_bat`.
2. `node app/scripts/registry-snapshot.mjs <module-id>` copies its tool list into `mcp/<module-id>.json`.
3. Add `capabilities/<domain>.json` (or ship `jarvis_capabilities.json` in the module folder, same format) listing the capabilities you want the master to have: `id`, `tool`, `summary`, `permission`, and optionally `expose` (parameters the model may set), `defaults`, `locked` (forced values), `escalate`, `inject_skills`, `use_when`, `notes`, `examples`, `output` (`pick`, `rows`, `max_chars`, `untrusted`) and `async`.
4. Add the domain to `domains.json` (summary and trigger patterns).
5. `node app/scripts/brain-unit.mjs` fails if a capability references a tool or parameter that no longer exists, so drift is caught.

Tools that are administrative or sensitive (installing models, registering nodes, Telegram or Usenet credentials, daemon shutdown) are deliberately **not** exposed.

## Async specs
- `background`: the call itself is long (a coding agent); it runs without blocking the turn and the result is posted when it returns.
- `poll`: the call returns an id; the app polls another capability (`poll.capability`) until `state_path` reaches one of `done` or `failed`, reports `progress_path`, and posts `result_path` (or `error_path` on failure).

## Memory
The brain exposes `setMemory({recall, capture})`. Until the memory module is wired, the prompt says the master has no long-term memory; afterwards a bounded `## What you remember` block is added per turn and user turns, assistant turns and capability results are captured.

## Checks
- `node app/scripts/brain-unit.mjs`: registry authoring, validation, tags, gate, dispatcher, brain flows (offline).
- `node app/scripts/capability-e2e.mjs [--only system,llm,cli,code,audio,transfer] [--costly]`: the registry driving the real modules.
- `node app/scripts/master-e2e.mjs [--costly]`: the real master model with the real modules, including approval and background jobs.
