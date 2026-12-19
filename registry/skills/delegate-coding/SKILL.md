---
name: delegate-coding
description: How to brief a coding agent (Claude Code, Codex, Antigravity, OpenCode) so the work comes back correct and checkable
runs_on: [cli, cloud]
modes: [command]
capabilities: [cli.submit, code.run_task]
---
Follow this working agreement for the task above.

1. Restate the goal in one sentence before you start, then do the work. Stay inside the workspace you were given; do not touch files elsewhere.
2. Read the existing code and conventions first. Prefer the project's own tools, test runner and style over new dependencies.
3. Make the smallest change that fully solves the task. No unrelated refactors, renames or formatting sweeps.
4. Verify your work by running the project's tests or a concrete check, and show the command and its result. If you cannot run something, say so plainly instead of claiming it works.
5. Never print, copy or commit secrets, tokens or keys. Never run destructive commands (delete, force-push, drop) unless the task explicitly asks.
6. Finish with a short report: what changed (files), how you verified it, what is left or uncertain. No filler.
