import { compact, getPath } from "./format";
import { pathAllowed } from "./paths";
import { skillBlock } from "./skills";
import { validateArgs } from "./schema";
import type { AsyncSpec, Backend, Capability, Registry } from "./types";

export type Prepared = { ok: true; args: Record<string, unknown>; dropped: string[] } | { ok: false; errors: string[]; dropped: string[] };

export type Outcome = { ok: true; data: unknown; text: string } | { ok: false; error: string };

export interface JobHooks {
  onProgress(p: number): void;
  onDone(text: string): void;
  onFail(message: string): void;
}

export interface DispatchOptions {
  /** Absolute workspaces root: `{{workspaces}}` in defaults expands to it. */
  workspaces: string;
  /** Default timeout for a synchronous call. */
  syncTimeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Executes capability calls: validate, apply protocol defaults and locks, inject skills, run, compact. */
export class Dispatcher {
  constructor(
    private reg: Registry,
    private be: Backend,
    private opts: DispatchOptions,
  ) {}

  prepare(cap: Capability, raw: unknown, userTexts: string[] = []): Prepared {
    const v = validateArgs(cap.schema, raw ?? {});
    if (!v.ok) return { ok: false, errors: v.errors, dropped: v.dropped };
    const args: Record<string, unknown> = { ...v.value };
    for (const [k, d] of Object.entries(cap.defaults ?? {})) if (args[k] === undefined) args[k] = d;
    for (const [k, d] of Object.entries(cap.locked ?? {})) args[k] = d; // the model can never override a locked value
    for (const [k, val] of Object.entries(args)) if (typeof val === "string") args[k] = val.replace(/\{\{workspaces\}\}/g, this.opts.workspaces);
    const bad: string[] = [];
    for (const name of cap.paths ?? []) {
      const v = args[name];
      if (typeof v === "string" && !pathAllowed(v, userTexts, this.opts.workspaces)) {
        bad.push(`${name}: "${v}" is not a path the user named. Ask the user which path to use, or leave ${name} out if it is optional`);
      }
    }
    if (bad.length) return { ok: false, errors: bad, dropped: v.dropped };
    for (const [param, names] of Object.entries(cap.inject_skills ?? {})) {
      const block = skillBlock(this.reg, names, cap.module === "cli-bridge" ? "cli" : "cloud");
      if (block && typeof args[param] === "string") args[param] = `${args[param]}\n\n---\nWorking agreement (Jarvis skills):\n${block}`;
    }
    return { ok: true, args, dropped: v.dropped };
  }

  timeoutFor(cap: Capability): number {
    const a = cap.async;
    if (a && a.mode !== "sync" && a.mode !== "poll" && a.timeout_s) return a.timeout_s * 1000;
    return this.opts.syncTimeoutMs ?? 120_000;
  }

  /** One synchronous execution (also used for a single poll step). */
  async run(cap: Capability, args: Record<string, unknown>, timeoutMs?: number): Promise<Outcome> {
    const t = cap.transport;
    try {
      if (t.kind === "http") {
        const r = await this.be.http(t.port, t.method, t.path, t.method === "POST" ? args : undefined, timeoutMs ?? 30_000);
        if (!r.ok) return { ok: false, error: `HTTP ${r.status || "error"}` };
        let data: unknown = r.body ?? "";
        try {
          data = JSON.parse(r.body ?? "");
        } catch {
          /* plain text */
        }
        return { ok: true, data, text: compact(data, String(r.body ?? ""), cap.output) };
      }
      if (t.kind === "mcp") {
        const r = await this.be.mcp(t.module, t.tool, args, timeoutMs ?? this.timeoutFor(cap));
        if (!r.ok) return { ok: false, error: (r.error ?? r.text ?? "failed").slice(0, 400) };
        const d = r.data;
        if (d && typeof d === "object" && !Array.isArray(d)) {
          const o = d as Record<string, unknown>;
          if (o.ok === false || (typeof o.error === "string" && o.error && o.ok !== true)) {
            return { ok: false, error: String(o.error ?? o.message ?? "failed").slice(0, 400) };
          }
        }
        return { ok: true, data: d, text: compact(d, r.text, cap.output) };
      }
      return { ok: false, error: "this capability is handled by the app itself" };
    } catch (e) {
      return { ok: false, error: String(e).slice(0, 300) };
    }
  }

  /** Start a long-running capability without blocking the turn. `first` is the outcome of the starting call for poll mode. */
  track(cap: Capability, first: Outcome | null, args: Record<string, unknown>, hooks: JobHooks): void {
    const spec: AsyncSpec = cap.async ?? { mode: "sync" };
    if (spec.mode === "background") {
      hooks.onProgress(0.05);
      this.run(cap, args, this.timeoutFor(cap)).then((o) => (o.ok ? hooks.onDone(o.text) : hooks.onFail(o.error)));
      return;
    }
    if (spec.mode !== "poll" || !first || !first.ok) return;
    const id = getPath(first.data, spec.id_path);
    const pollCap = this.reg.capabilities.get(spec.poll.capability);
    if (id === undefined || id === null || !pollCap) {
      hooks.onDone(first.text);
      return;
    }
    void this.pollLoop(cap, spec, pollCap, String(id), hooks);
  }

  private async pollLoop(cap: Capability, spec: Extract<AsyncSpec, { mode: "poll" }>, pollCap: Capability, id: string, hooks: JobHooks) {
    const deadline = Date.now() + (spec.timeout_s ?? 3600) * 1000;
    const interval = Math.max(2, spec.interval_s ?? 8) * 1000;
    let misses = 0;
    while (Date.now() < deadline) {
      await sleep(interval);
      const o = await this.run(pollCap, { [spec.poll.arg]: id }, 40_000);
      if (!o.ok) {
        if (++misses >= 5) return hooks.onFail(`lost contact with ${cap.id} job ${id}: ${o.error}`);
        continue;
      }
      misses = 0;
      const state = String(getPath(o.data, spec.state_path) ?? "").toLowerCase();
      if (spec.progress_path) {
        const p = Number(getPath(o.data, spec.progress_path));
        if (Number.isFinite(p)) hooks.onProgress(Math.max(0.03, Math.min(0.97, p > 1 ? p / 100 : p)));
      }
      if (spec.done.includes(state)) {
        const res = spec.result_path ? getPath(o.data, spec.result_path) : undefined;
        return hooks.onDone(res !== undefined && res !== null ? compact(res, String(res), cap.output) : o.text);
      }
      if (spec.failed.includes(state)) {
        const why = spec.error_path ? getPath(o.data, spec.error_path) : undefined;
        return hooks.onFail(`${cap.id} job ${id} ${state}: ${String(why ?? o.text).slice(0, 300)}`);
      }
    }
    hooks.onFail(`${cap.id} job ${id} is still running after ${Math.round((spec.timeout_s ?? 3600) / 60)} min; check it later.`);
  }
}
