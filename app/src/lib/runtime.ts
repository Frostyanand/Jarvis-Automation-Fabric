import type { ChatMessage, Mode } from "../state/types";
import type { AgentBackend, PromptContext } from "./agent";
import { playWavPath } from "./audio";
import { Brain, StreamFilter, stripCapTags, trimAfterClosedToolTag, unwrapMcp, type Backend, type BrainHost, type FileEntry } from "./brain";
import { isTauri, probe } from "./fabric";
import { createAppMemory, type AppMemory, type MemTransport } from "./memoryClient";
import {
  ResearchClient,
  deepStartedPrompt,
  failedPrompt,
  formatPlan,
  classifyPlanReply,
  formatReport,
  hasFabricatedResult,
  isPlaceholderQuery,
  noPlanPrompt,
  parseEditedPlan,
  parseResearchCall,
  planReadyPrompt,
  quickResultPrompt,
  stripResearchTags,
  type Transport,
} from "./research";

/** Live model state for a mode, as reported by the Rust runtime manager. */
export interface RuntimeInfo {
  status: "none" | "pending" | "loading" | "ready" | "unloading" | "unloaded" | "error";
  label?: string;
  model?: string;
  gpu_pct?: number;
  vram_mb?: number;
  num_ctx?: number;
  execution_mode?: string;
  load_sec?: number;
  tok_s?: number;
  ttft_ms?: number;
  error?: string;
  pendingUntil?: number; // epoch ms when a scheduled swap fires
}

async function core() {
  return import("@tauri-apps/api/core");
}
async function events() {
  return import("@tauri-apps/api/event");
}

export async function ensureMode(mode: Mode) {
  const { invoke } = await core();
  return invoke("runtime_ensure", { mode });
}

export async function onRuntimeStatus(cb: (s: RuntimeInfo & { mode: Mode }) => void) {
  const { listen } = await events();
  return listen<RuntimeInfo & { mode: Mode }>("runtime-status", (e) => cb(e.payload));
}

interface RuntimeConfig {
  memory?: { enabled?: boolean };
  swap_delay_sec?: number;
  history_messages?: number;
  modes?: Record<string, { label?: string; short?: string }>;
}
let cfgCache: RuntimeConfig | null = null;
export async function runtimeConfig(): Promise<RuntimeConfig> {
  if (cfgCache) return cfgCache;
  const { invoke } = await core();
  cfgCache = ((await invoke("runtime_config")) as RuntimeConfig) ?? {};
  return cfgCache;
}

const ACTIVITY_TEXT: Record<string, string> = {
  sleeping: "napping, cozy under the blanket",
  music: "listening to music with your headphones on",
  scrolling: "lazily scrolling your phone",
  reading: "reading a book in bed",
};

async function fabricState(): Promise<string> {
  try {
    const hw = await probe(11440, "/v1/system/hardware");
    const sv = await probe(11440, "/v1/services?probe=0");
    const h = hw.ok && hw.body ? JSON.parse(hw.body) : null;
    const s = sv.ok && sv.body ? JSON.parse(sv.body) : null;
    const online = (s?.services ?? []).filter((m: { status?: string }) => m.status === "running").map((m: { module?: string }) => m.module);
    const hwLine = h ? `${h.free_vram_mb}/${h.total_vram_mb} MB VRAM free, ${h.free_ram_mb}/${h.total_ram_mb} MB RAM free` : "Core unreachable";
    return online.length ? `${hwLine}; online: ${online.join(", ")}` : hwLine;
  } catch {
    return "Core unreachable";
  }
}

/** Loopback HTTP through the Rust shell (the webview cannot call localhost services directly). */
const tauriTransport: Transport = async (port, method, path, body, timeoutMs) => {
  const { invoke } = await core();
  return invoke("local_request", {
    port,
    method,
    path,
    body: body === undefined ? null : JSON.stringify(body),
    timeoutMs: timeoutMs ?? 120_000,
  });
};
const research = new ResearchClient(tauriTransport);

/** Authenticated loopback call to Memory Fabric (bearer tokens live only inside Rust). */
const tauriMemTransport: MemTransport = async (client, method, path, body, timeoutMs) => {
  const { invoke } = await core();
  return invoke("mem_request", {
    client,
    method,
    path,
    body: body === undefined ? null : JSON.stringify(body),
    timeoutMs: timeoutMs ?? 5_000,
  });
};

let appMemory: AppMemory | null = null;
let prefetchTimer: ReturnType<typeof setTimeout> | null = null;

/** Debounced warm-up for Companion mode while the user is typing (0.3 ms cache hit on submit). */
export function prefetchMemory(mode: Mode, text: string) {
  if (mode !== "companion" || !isTauri() || text.trim().length < 6) return;
  if (prefetchTimer) clearTimeout(prefetchTimer);
  prefetchTimer = setTimeout(() => {
    void appMemory?.prefetch(mode, text);
  }, 250);
}

/**
 * The master's capability layer (registry + protocols + skills), loaded once from <root>/registry and every
 * module's own MCP server. Null when the registry cannot be read: the master then runs with research only.
 */
let brainPromise: Promise<Brain | null> | null = null;
export function getBrain(): Promise<Brain | null> {
  brainPromise ??= (async () => {
    try {
      const { invoke } = await core();
      const files = (await invoke("registry_files")) as FileEntry[];
      const root = (await invoke("fabric_root")) as string | null;
      const backend: Backend = {
        http: (port, method, path, body, timeoutMs) => tauriTransport(port, method, path, body, timeoutMs),
        mcp: async (module, tool, args, timeoutMs) => {
          try {
            const res = await invoke("mcp_rpc", { module, method: "tools/call", params: { name: tool, arguments: args }, timeoutMs: timeoutMs ?? 120_000 });
            return unwrapMcp(res);
          } catch (e) {
            return { ok: false, data: null, text: "", error: String(e) };
          }
        },
      };
      const brain = Brain.fromFiles(files, backend, { workspaces: `${root ?? "."}\\workspaces` });
      const cfg = await runtimeConfig();
      if (cfg.memory?.enabled !== false) {
        appMemory = createAppMemory(tauriMemTransport);
        brain.setMemory(appMemory);
      } else {
        appMemory = null;
      }
      return brain;
    } catch {
      return null;
    }
  })();
  return brainPromise;
}

/** Deep-research reports are long; the model only needs their gist on later turns (8K context). */
function forModel(m: ChatMessage): string {
  const t = m.text;
  if (m.role === "assistant" && t.startsWith("**Deep research complete:**") && t.length > 2400) {
    return t.slice(0, 2400) + "\n…(full report shown to the user above)";
  }
  return t;
}

const rid = () => Math.random().toString(36).slice(2, 10);

function fill(tpl: string, vars: Record<string, string>) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
}

function timeOfDay(d: Date) {
  const h = d.getHours();
  return h < 5 ? "late night" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 21 ? "evening" : "night";
}

/**
 * Real backend: system prompt from app/prompts, model via the Rust runtime.
 *
 * Command mode adds a small tool loop for live web research (see ./research.ts): the model emits a
 * <research mode="quick|deep">…</research> tag, the app runs it on the research-engine module (through Core's
 * waking proxy) and feeds a compact cited result back. Quick lookups finish inside the turn (at most 2 per turn);
 * deep research runs as a background job on research-engine's own parallel workers, so the master's thread and
 * context stay free, and its report arrives later as a `followup` message.
 */
export const tauriBackend: AgentBackend = {
  send(mode, history, onEvent, ctx) {
    let currentId = "";
    let cancelled = false;
    (async () => {
      try {
        const { invoke } = await core();
        const { listen } = await events();
        const cfg = await runtimeConfig();
        const now = new Date();
        const tpl = (await invoke("get_prompt", { mode })) as string;
        const brain = await getBrain();
        brain?.newTurn();
        brain?.setUserTexts(history.filter((m: ChatMessage) => m.role === "user").map((m: ChatMessage) => m.text));
        const lastUserText = [...history].reverse().find((m: ChatMessage) => m.role === "user")?.text ?? "";
        const brainVars = brain ? await brain.promptVars(mode, lastUserText) : {};
        if (brain && lastUserText) brain.capture({ kind: "user", mode, text: lastUserText });
        const host: BrainHost = {
          delegation: (d) => onEvent({ type: "delegation", delegation: d }),
          followup: (text) => onEvent({ type: "followup", text }),
          say: (text) => onEvent({ type: "delta", text }),
          onAudio: (p) => {
            onEvent({ type: "audio", audioPath: p });
            void playWavPath(p).catch(() => {});
          },
        };
        const vars: Record<string, string> = {
          capability_index: "",
          protocol_hint: "",
          skill_block: "",
          memory_block: "",
          ...brainVars,
          name: ctx?.companionName ?? "Mira",
          activity: ACTIVITY_TEXT[ctx?.activity ?? ""] ?? "relaxing in your room",
          time_of_day: timeOfDay(now),
          local_time: now.toLocaleString([], { weekday: "long", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
          model: cfg.modes?.[mode]?.label ?? mode,
          fabric_state: mode === "command" ? await fabricState() : "",
        };
        const n = cfg.history_messages ?? 24;
        const recent = history.filter((m: ChatMessage) => m.text.trim()).slice(-n);
        let convo: Array<{ role: string; content: string }> = [
          { role: "system", content: fill(tpl, vars) },
          ...recent.map((m: ChatMessage) => ({ role: m.role, content: forModel(m) })),
        ];
        if (cancelled) return;
        onEvent({ type: "thinking" });

        /** One streamed model call. Command mode hides tool tags and cuts generation as soon as a tool tag closes. */
        const streamOnce = (messages: Array<{ role: string; content: string }>) =>
          new Promise<{ text: string; error?: string }>((resolve) => {
            const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
            currentId = id;
            let text = "";
            let done = false;
            let off: (() => void) | null = null;
            const finish = (clipped: string, error?: string) => {
              if (done) return;
              done = true;
              off?.();
              resolve(error ? { text: clipped, error } : { text: clipped });
            };
            const filter = new StreamFilter(
              (t) => onEvent({ type: "delta", text: t }),
              mode === "command"
                ? (kind) => {
                    const out = kind === "fabricated"
                      ? text.replace(/\s*\[research\s+(?:result|started)\][\s\S]*$/i, "")
                      : trimAfterClosedToolTag(text);
                    invoke("chat_cancel", { id }).catch(() => {});
                    finish(out);
                  }
                : undefined,
            );
            listen<Record<string, unknown>>("chat-event", (e) => {
              if (done) return;
              const p = e.payload;
              if (p.id !== id) return;
              switch (p.type) {
                case "delta": {
                  const t = String(p.text ?? "");
                  text += t;
                  if (mode === "command") filter.push(t);
                  else onEvent({ type: "delta", text: t });
                  break;
                }
                case "reasoning":
                  onEvent({ type: "reasoning", text: String(p.text ?? "") });
                  break;
                case "first":
                  onEvent({ type: "stats", ttftMs: Number(p.ttft_ms) });
                  break;
                case "done":
                  filter.flush();
                  if (p.tok_s) onEvent({ type: "stats", tokS: Number(p.tok_s) });
                  finish(text);
                  break;
                case "error":
                  filter.flush();
                  finish(text, String(p.message ?? "unknown error"));
                  break;
              }
            }).then((un) => {
              if (done) {
                un();
                return;
              }
              off = un;
              invoke("chat_stream", { id, mode, messages }).catch((err) => {
                finish(text, String(err));
              });
            });
          });

        /** Start a deep job and post its report as a follow-up when it lands (not awaited: the turn ends now). */
        const launchDeep = async (
          question: string,
          plan: Parameters<typeof research.startDeep>[2],
          d: { id: string; module: string; title: string; status: "queued"; progress: number },
        ) => {
          const jobId = await research.startDeep(question, "deep", plan);
          onEvent({ type: "delegation", delegation: { ...d, status: "running", progress: 0.02 } });
          research
            .waitJob(jobId, (p) => onEvent({ type: "delegation", delegation: { ...d, status: "running", progress: Math.max(0.02, p) } }))
            .then((st) => {
              if (st.state === "done" && st.result) {
                const rep = formatReport(st.result);
                brain?.capture({ kind: "capability", mode: "command", text: rep.slice(0, 4000), capability: "research.deep", ok: true });
                onEvent({ type: "delegation", delegation: { ...d, status: "done", progress: 1 } });
                onEvent({ type: "followup", text: rep });
              } else {
                const errText = st.error ?? st.state;
                brain?.capture({ kind: "capability", mode: "command", text: errText, capability: "research.deep", ok: false });
                onEvent({ type: "delegation", delegation: { ...d, status: "error", progress: 1 } });
                onEvent({ type: "followup", text: `Deep research on "${question}" did not finish: ${errText}.` });
              }
            });
        };

        // A capability call is waiting for approval: the user's yes/no is interpreted here, not by the model.
        let carry: string | null = null;
        if (mode === "command" && brain?.gate.pending) {
          const last = [...recent].reverse().find((m) => m.role === "user")?.text ?? "";
          const pr = await brain.pendingReply(last, host);
          if (pr?.kind === "stop") {
            onEvent({ type: "done" });
            return;
          }
          if (pr?.kind === "feed") carry = pr.feed;
        }
        if (carry) convo = [...convo, { role: "user", content: carry }];

        // A plan is waiting for the user's go-ahead: interpret a plain approval or edit request here, deterministically,
        // instead of trusting the small master model to route it.
        if (mode === "command" && !carry && research.pending) {
          const last = [...recent].reverse().find((m) => m.role === "user")?.text ?? "";
          const kind = classifyPlanReply(last);
          const d0 = { id: rid(), module: "research-engine", title: "", status: "queued" as const, progress: 0 };
          if (kind === "edit") {
            d0.title = `Revising plan · ${last.slice(0, 60)}`;
            onEvent({ type: "delegation", delegation: { ...d0, status: "running", progress: 0.2 } });
            try {
              const plan = await research.revise(last);
              onEvent({ type: "delegation", delegation: { ...d0, status: "done", progress: 1 } });
              onEvent({ type: "delta", text: `Updated the plan:\n\n${formatPlan(research.pending!.question, plan)}` });
            } catch (err) {
              onEvent({ type: "delegation", delegation: { ...d0, status: "error", progress: 1 } });
              onEvent({ type: "delta", text: `I couldn't apply that change (${String(err).slice(0, 160)}). Tell me again, or say **go** to run the plan as it is.` });
            }
            onEvent({ type: "done" });
            return;
          }
          if (kind === "approve") {
            const pend = research.pending;
            research.pending = null;
            d0.title = `Deep research · ${pend.question.slice(0, 70)}`;
            onEvent({ type: "delegation", delegation: { ...d0 } });
            try {
              await launchDeep(pend.question, pend.plan.sub_questions, d0);
              onEvent({ type: "delta", text: "Started. Parallel research sub-agents are working through the plan now; the cited report will appear here when it's done (usually a few minutes)." });
            } catch (err) {
              onEvent({ type: "delegation", delegation: { ...d0, status: "error", progress: 1 } });
              onEvent({ type: "delta", text: `I couldn't start the research: ${String(err).slice(0, 200)}.` });
            }
            onEvent({ type: "done" });
            return;
          }
        }

        let planShown = false; // once a plan is on screen only the USER's next message may start or change it
        for (let round = 0; round < 5; round++) {
          const r = await streamOnce(convo);
          if (cancelled) return;
          if (r.error) {
            onEvent({ type: "error", message: r.error });
            return;
          }
          const call = mode === "command" && round < 2 && !planShown ? parseResearchCall(r.text) : null;
          if (call && call.mode !== "run" && isPlaceholderQuery(call.query)) {
            convo = [
              ...convo,
              { role: "assistant", content: r.text },
              { role: "user", content: "[system] Write the user's real search query inside <research mode=\"quick\">...</research>, not template placeholder words." },
            ];
            continue;
          }
          if (!call && mode === "command" && hasFabricatedResult(r.text)) {
            onEvent({ type: "delta", text: "\n\n_(I started to answer without real search results; that part was discarded. Ask again to retry the lookup.)_" });
          }
          if (!call && mode === "command" && brain && round < 4) {
            // Capability tags (<read>, <call>): the protocol validates, gates and runs them; the model only continues.
            const step = await brain.step(r.text, host);
            if (cancelled) return;
            if (step.kind === "stop") {
              onEvent({ type: "done" });
              return;
            }
            if (step.kind === "feed") {
              convo = [...convo, { role: "assistant", content: r.text }, { role: "user", content: step.feed }];
              if (stripCapTags(r.text)) onEvent({ type: "delta", text: "\n\n" });
              continue;
            }
          }
          if (!call && mode === "command" && brain && round > 0 && !stripCapTags(r.text).trim()) {
            // The model said nothing after a tool result: nudge it once so the user always gets an answer.
            const nudge = brain.emptyReply();
            if (nudge.kind === "feed") {
              convo = [...convo, { role: "assistant", content: r.text || "(no reply)" }, { role: "user", content: nudge.feed }];
              continue;
            }
          }
          if (!call) {
            if (brain && r.text.trim()) brain.capture({ kind: "assistant", mode, text: r.text });
            onEvent({ type: "done" });
            return;
          }
          convo = [...convo, { role: "assistant", content: r.text }];
          if (stripResearchTags(r.text)) onEvent({ type: "delta", text: "\n\n" });
          const d = { id: rid(), module: "research-engine", title: "", status: "queued" as const, progress: 0 };
          if (call.mode === "quick") {
            d.title = `Web research · ${call.query.slice(0, 70)}`;
            onEvent({ type: "delegation", delegation: { ...d } });
            onEvent({ type: "delegation", delegation: { ...d, status: "running", progress: 0.3 } });
            try {
              const ans = await research.quick(call.query, recent.map((m) => ({ role: m.role, content: m.text })));
              if (cancelled) return;
              brain?.gate.markUntrusted();
              const qPrompt = quickResultPrompt(call, ans);
              brain?.capture({ kind: "capability", mode: "command", text: qPrompt.slice(0, 4000), capability: "research.quick", ok: true });
              onEvent({ type: "delegation", delegation: { ...d, status: "done", progress: 1 } });
              convo.push({ role: "user", content: qPrompt });
            } catch (err) {
              onEvent({ type: "delegation", delegation: { ...d, status: "error", progress: 1 } });
              convo.push({ role: "user", content: failedPrompt(call, err) });
            }
          } else if (call.mode === "revise") {
            // The user asked to change the plan: the engine's strong planner applies their words, then we show it again.
            d.title = `Revising plan · ${call.query.slice(0, 60)}`;
            onEvent({ type: "delegation", delegation: { ...d, status: "running", progress: 0.2 } });
            try {
              const plan = await research.revise(call.query);
              planShown = true;
              if (cancelled) return;
              onEvent({ type: "delegation", delegation: { ...d, status: "done", progress: 1 } });
              onEvent({ type: "delta", text: `\n\n${formatPlan(research.pending!.question, plan)}\n\n` });
              convo.push({ role: "user", content: planReadyPrompt({ ...call, query: research.pending!.question }) });
            } catch (err) {
              onEvent({ type: "delegation", delegation: { ...d, status: "error", progress: 1 } });
              convo.push({ role: "user", content: failedPrompt(call, err) });
            }
          } else if (call.mode === "deep" && !call.approve) {
            // Draft the plan with the strong planner and show it; nothing runs until the user says go (or edits it).
            d.title = `Research plan · ${call.query.slice(0, 70)}`;
            onEvent({ type: "delegation", delegation: { ...d, status: "running", progress: 0.2 } });
            try {
              const plan = await research.plan(call.query);
              if (cancelled) return;
              research.pending = { question: call.query, plan };
              planShown = true;
              onEvent({ type: "delegation", delegation: { ...d, status: "done", progress: 1 } });
              onEvent({ type: "delta", text: `\n\n${formatPlan(call.query, plan)}\n\n` });
              convo.push({ role: "user", content: planReadyPrompt(call) });
            } catch (err) {
              onEvent({ type: "delegation", delegation: { ...d, status: "error", progress: 1 } });
              convo.push({ role: "user", content: failedPrompt(call, err) });
            }
          } else {
            // Run: either the approved/edited pending plan (mode "run") or a deep brief the user said not to ask about.
            const pend = research.pending;
            if (call.mode === "run" && !pend) {
              convo.push({ role: "user", content: noPlanPrompt() });
              continue;
            }
            const question = call.mode === "run" ? pend!.question : call.query;
            const edited = call.mode === "run" ? parseEditedPlan(call.query) : [];
            const plan = call.mode === "run" ? (edited.length ? edited : pend!.plan.sub_questions) : undefined;
            if (call.mode === "run") research.pending = null;
            d.title = `Deep research · ${question.slice(0, 70)}`;
            onEvent({ type: "delegation", delegation: { ...d } });
            try {
              await launchDeep(question, plan, d);
              convo.push({ role: "user", content: deepStartedPrompt({ ...call, query: question }) });
            } catch (err) {
              onEvent({ type: "delegation", delegation: { ...d, status: "error", progress: 1 } });
              convo.push({
                role: "user",
                content: `[research failed] could not start deep research: ${String(err).slice(0, 300)}. Tell the user briefly and do not emit another <research> tag.`,
              });
            }
          }
        }
        onEvent({ type: "done" });
      } catch (e) {
        onEvent({ type: "error", message: String(e) });
      }
    })();
    return {
      cancel() {
        cancelled = true;
        if (currentId) core().then(({ invoke }) => invoke("chat_cancel", { id: currentId }));
      },
    };
  },
};

export const useRealModels = () => isTauri();
export type { PromptContext };
