/**
 * Live web research for the master agent (Command mode), backed by the research-engine module.
 *
 * The master model asks for research by emitting ONE tag on its own line:
 *   <research mode="quick">standalone question</research>   – cited answer, ~20–60 s, blocks this turn
 *   <research mode="deep">research brief</research>          – background job (parallel sub-agents, minutes)
 *
 * Quick results are fed back into the same turn as a compact "[research result]" message, so the master's
 * context only ever holds the cited answer + source list, never raw pages. Deep research runs entirely inside
 * the research-engine service (its own planner and parallel sub-question workers), off the master's thread:
 * the master replies immediately, a delegation card tracks the job's live progress, and the finished report
 * arrives later as a new assistant message.
 *
 * Transport is injected (Tauri `local_request` in the app, fetch in the Node test harness), so this file has no
 * Tauri imports and is unit/e2e-testable outside the shell.
 */

export type ResearchMode = "quick" | "deep" | "run" | "revise";

export interface ResearchCall {
  mode: ResearchMode;
  query: string;
  /** deep only: user already said "just do it", so skip the plan-approval step */
  approve?: boolean;
  /** full tag text as it appeared, so callers can strip it */
  raw: string;
}

export interface HttpResult {
  ok: boolean;
  status: number;
  body?: string;
}

/** POST/GET to 127.0.0.1:<port><path> with a JSON body. */
export type Transport = (port: number, method: "GET" | "POST", path: string, body?: unknown, timeoutMs?: number) => Promise<HttpResult>;

export interface Source {
  n: number;
  url: string;
  title?: string;
  published?: string | null;
}

export interface ResearchAnswer {
  result_id?: string;
  question: string;
  answer: string;
  sources: Source[];
  mode?: string;
  confidence?: number;
  stats?: Record<string, unknown>;
  citation_report?: { claims?: number; supported?: number; support_rate?: number };
  warnings?: string[];
}

export interface JobStatus {
  id: string;
  state: "queued" | "running" | "done" | "error" | "cancelled";
  progress: number;
  events?: Array<{ type: string; message: string }>;
  result?: ResearchAnswer | null;
  error?: string | null;
}

export interface PlanSubQuestion {
  question: string;
  queries?: string[];
  focus?: string;
}
export interface ResearchPlan {
  effort?: string;
  profile?: string;
  outline?: string[];
  sub_questions: PlanSubQuestion[];
  max_pages?: number;
  time_sensitive?: boolean;
}

export const CORE_PORT = 11440;
const BASE = "/modules/research-engine";

const TAG = /[<[]research((?:\s+[a-z]+\s*=\s*["']?[a-z]+["']?)*)\s*>([\s\S]*?)<\/research[^>]*>/i;

const PLACEHOLDER_RE = /^(?:complete standalone question(?: with names, dates,? and constraints)?|your (?:actual )?search query|full research brief|\.{3,})$/i;

/** True when a small model literally copied template placeholder text inside a research tag. */
export function isPlaceholderQuery(query: string): boolean {
  return PLACEHOLDER_RE.test(query.trim());
}

/** Find the first research tag in model output. */
export function parseResearchCall(text: string): ResearchCall | null {
  const m = TAG.exec(text);
  if (!m) return null;
  const attrs = m[1] || "";
  const modeRaw = (/mode\s*=\s*["']?([a-z]+)/i.exec(attrs)?.[1] || "quick").toLowerCase();
  const mode: ResearchMode = modeRaw === "deep" ? "deep" : modeRaw === "run" ? "run" : modeRaw === "revise" ? "revise" : "quick";
  // "run" carries an optional edited plan (one sub-question per line), everything else a single-line question
  const query = (mode === "run" ? m[2].trim() : m[2].replace(/\s+/g, " ").trim());
  if (mode !== "run" && query.length < 3) return null;
  const approve = /approve\s*=\s*["']?(yes|true|1)/i.test(attrs);
  return { mode, query: query.slice(0, 2000), approve, raw: m[0] };
}

/** Text the user should see: the model's words with research tags removed. */
export function stripResearchTags(text: string): string {
  return text
    .replace(new RegExp(TAG.source, "gi"), "")
    .replace(/[<[]research[^>]*>[^<\[]*$/i, "")
    // A small model sometimes imitates the tool's reply ("[research result] ...") instead of waiting for it.
    // That text is fabricated: never show it.
    .replace(/^\s*\[research (result|started|failed)\][\s\S]*$/im, "")
    .replace(/<\/?research[^>]*>/gi, "") // stray open/close tags a small model leaves behind
    .replace(/\*{0,2}\[research (result|started|failed|plan ready)\]\*{0,2}:?/gi, "") // echoed tool-reply labels, even mid-line
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** True if the model wrote a fake tool reply instead of waiting for the real one. */
export function hasFabricatedResult(text: string): boolean {
  return /^\s*\[research (result|started)\]/im.test(text);
}

/**
 * Streaming filter: forwards deltas but holds back anything that might be the start of a research tag,
 * so the user never sees `<research …>` flicker into the chat. Call push() per delta, flush() at the end.
 */
export class TagFilter {
  private held = "";
  private inTag = false;
  constructor(private emit: (text: string) => void) {}

  push(delta: string) {
    this.held += delta;
    for (;;) {
      if (this.inTag) {
        const m = /<\/research[^>]*>/i.exec(this.held);
        if (!m) return; // swallow until the tag closes (a small model sometimes writes </research mode="deep">)
        this.held = this.held.slice(m.index + m[0].length);
        this.inTag = false;
        continue;
      }
      const lt = this.held.indexOf("<");
      if (lt < 0) {
        this.out(this.held);
        this.held = "";
        return;
      }
      this.out(this.held.slice(0, lt));
      this.held = this.held.slice(lt);
      const closing = "</research";
      const head = this.held.slice(0, closing.length).toLowerCase();
      if (head === closing) {
        const gt = this.held.indexOf(">");
        if (gt < 0) return; // stray closing tag not finished yet
        this.held = this.held.slice(gt + 1);
        continue;
      }
      if (this.held.length < closing.length && closing.startsWith(head)) return; // might become a stray closing tag
      const probe = this.held.slice(0, 9).toLowerCase();
      if ("<research".startsWith(probe) && this.held.length < 9) return; // might still become a tag: wait
      if (probe === "<research") {
        this.inTag = true;
        continue;
      }
      this.out(this.held[0]);
      this.held = this.held.slice(1);
    }
  }

  flush() {
    if (!this.inTag && this.held) this.out(this.held);
    this.held = "";
  }

  private out(t: string) {
    if (t) this.emit(t);
  }
}

function parse<T>(r: HttpResult): T | null {
  if (!r.body) return null;
  try {
    return JSON.parse(r.body) as T;
  } catch {
    return null;
  }
}

/** One-line source list + answer, capped so the master's context stays small. */
export function formatForModel(a: ResearchAnswer, maxChars = 6000): string {
  const src = (a.sources ?? [])
    .map((s) => `[${s.n}] ${s.title || s.url}${s.published ? ` (${String(s.published).slice(0, 10)})` : ""} - ${s.url}`)
    .join("\n");
  const rep = a.citation_report;
  const meta = rep?.claims ? `\n(citations verified: ${rep.supported ?? 0}/${rep.claims})` : "";
  const body = `${a.answer.trim()}\n\nSources:\n${src}${meta}`;
  return body.length > maxChars ? body.slice(0, maxChars) + "\n…(truncated)" : body;
}

/** Markdown for the chat when a deep report lands. */
export function formatReport(a: ResearchAnswer): string {
  const src = (a.sources ?? [])
    .map((s) => `${s.n}. [${s.title || s.url}](${s.url})${s.published ? ` · ${String(s.published).slice(0, 10)}` : ""}`)
    .join("\n");
  const rep = a.citation_report;
  const pages = (a.stats?.pages_fetched as number | undefined) ?? undefined;
  const secs = (a.stats?.elapsed_s as number | undefined) ?? undefined;
  const meta = [
    pages !== undefined ? `${pages} pages read` : "",
    rep?.claims ? `${rep.supported ?? 0}/${rep.claims} citations verified` : "",
    secs !== undefined ? `${Math.round(secs)} s` : "",
  ].filter(Boolean).join(" · ");
  return `**Deep research complete:** ${a.question}\n\n${a.answer.trim()}\n\n**Sources**\n${src}${meta ? `\n\n_${meta}_` : ""}`;
}

const EDIT_WORDS = /\b(add|also|plus|drop|remove|without|instead|change|replace|exclude|include|skip|rename|merge|split|more|less|but|don'?t|do not|focus)\b/i;
const APPROVE = /^\s*(?:(?:yes|yep|yeah|ok|okay|sure|please|thanks|go|go ahead|run it|run|do it|start|approved?|approve it|looks good|good|great|perfect|fine|proceed|lgtm|confirmed?)\b[\s,.!]*)+(?:to me|with that|with it)?\s*[.!]?\s*$/i;

/**
 * While a research plan waits for the user's go-ahead, decide what their reply means WITHOUT asking the (small)
 * master model: a short "go"/"yes" approves, a reply with change words ("add", "drop", "without"...) is an edit
 * request, anything else (a new topic, a question) falls through to the model.
 */
export function classifyPlanReply(text: string): "approve" | "edit" | null {
  const t = text.trim();
  if (!t) return null;
  if (APPROVE.test(t)) return "approve";
  if (t.split(/\s+/).length <= 60 && EDIT_WORDS.test(t) && !/\?\s*$/.test(t)) return "edit";
  return null;
}

/** Lines of an edited plan the model wrote inside <research mode="run">…</research>. */
export function parseEditedPlan(body: string): string[] {
  const items = body
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((l) => l.length >= 6)
    .slice(0, 10);
  // A real edit lists several sub-questions; one long line is the model restating the topic = plain approval.
  return items.length >= 2 ? items : [];
}

/** Markdown shown to the user when a deep plan is ready for approval. */
export function formatPlan(question: string, p: ResearchPlan): string {
  const subs = p.sub_questions.map((s, i) => `${i + 1}. ${s.question}`).join("\n");
  const pages = p.max_pages ? ` up to ~${p.max_pages} pages` : "";
  return (
    `**Research plan** (${p.effort ?? "deep"}${pages}) for: _${question.slice(0, 160)}_\n\n${subs}\n\n` +
    `Say **go** to run it, or tell me what to add, remove or change.`
  );
}

export function planReadyPrompt(call: ResearchCall): string {
  return (
    `[research plan ready] The engine drafted a plan for "${call.query.slice(0, 160)}" and it has been shown to the user above. NOTHING has been started.\n` +
    "Reply with ONE short sentence inviting the user to approve it or ask for changes. Do not repeat the plan, do not give findings, and do not emit a <research> tag this turn."
  );
}

export function noPlanPrompt(): string {
  return (
    "[research failed] There is no pending research plan to run. Tell the user briefly and, if they still want deep research, " +
    'ask for the topic again. Do not emit another <research> tag.'
  );
}

export class ResearchClient {
  /** the plan awaiting the user's go-ahead (one at a time) */
  pending: { question: string; plan: ResearchPlan } | null = null;

  constructor(private http: Transport, private port = CORE_PORT) {}

  async plan(question: string): Promise<ResearchPlan> {
    const r = await this.http(this.port, "POST", `${BASE}/v1/plan`, { question, depth: "deep" }, 120_000);
    const data = parse<ResearchPlan>(r);
    if (!r.ok || !data?.sub_questions?.length) throw new Error(`could not draft a plan (${r.status}): ${(r.body ?? "").slice(0, 200)}`);
    return data;
  }

  async health(): Promise<boolean> {
    const r = await this.http(this.port, "GET", `${BASE}/health`, undefined, 70_000);
    return r.ok && !!parse<{ ok?: boolean }>(r)?.ok;
  }

  /**
   * Quick cited answer. Runs as a polled background job so no proxy request timeout (Core cuts proxied requests
   * at ~180 s) can cut it off when the engine is busy. Throws with a readable message on failure.
   */
  async quick(question: string, history?: Array<{ role: string; content: string }>, timeoutMs = 300_000): Promise<ResearchAnswer> {
    const body: Record<string, unknown> = { question, async_job: true };
    if (history?.length) body.messages = history.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 600) }));
    const r = await this.http(this.port, "POST", `${BASE}/v1/answer`, body, 60_000);
    const started = parse<{ job_id?: string }>(r);
    if (r.ok && started?.job_id) {
      const st = await this.waitJob(started.job_id, () => {}, { intervalMs: 2000, timeoutMs });
      if (st.state === "done" && st.result?.answer) return st.result;
      throw new Error(`research ${st.state}: ${st.error ?? "no answer"}`);
    }
    return this.quickResponse(question, r);
  }

  private quickResponse(question: string, r: HttpResult): ResearchAnswer {
    const data = parse<ResearchAnswer & { error?: string; context?: { sources?: Source[]; chunks?: Array<{ text: string; url: string }> } }>(r);
    if (r.status === 503 && data?.context) {
      // No LLM reachable inside research-engine: return the raw evidence so the master can still answer.
      const num = new Map((data.context.sources ?? []).map((s) => [s.url, s.n]));
      const ev = (data.context.chunks ?? []).slice(0, 8).map((c) => `[${num.get(c.url) ?? "?"}] ${c.text.slice(0, 600)}`).join("\n\n");
      return { question, answer: `Evidence (no research LLM available):\n\n${ev}`, sources: data.context.sources ?? [] };
    }
    if (!r.ok || !data?.answer) throw new Error(`research failed (${r.status}): ${(r.body ?? "").slice(0, 200)}`);
    return data;
  }

  /** Apply the user's change request to the pending plan (the strong planner rewrites it; we only relay the words). */
  async revise(instruction: string): Promise<ResearchPlan> {
    if (!this.pending) throw new Error("no pending plan");
    const r = await this.http(this.port, "POST", `${BASE}/v1/plan/revise`, {
      question: this.pending.question, plan: this.pending.plan, instruction,
    }, 120_000);
    const data = parse<ResearchPlan>(r);
    if (!r.ok || !data?.sub_questions?.length) throw new Error(`could not revise the plan (${r.status}): ${(r.body ?? "").slice(0, 200)}`);
    this.pending = { question: this.pending.question, plan: data };
    return data;
  }

  async startDeep(question: string, depth: "auto" | "standard" | "deep" = "auto", plan?: Array<string | PlanSubQuestion>): Promise<string> {
    const body: Record<string, unknown> = { question, depth };
    if (plan?.length) body.plan = plan;
    const r = await this.http(this.port, "POST", `${BASE}/v1/research`, body, 90_000);
    const data = parse<{ job_id?: string; detail?: unknown }>(r);
    if (!r.ok || !data?.job_id) throw new Error(`could not start deep research (${r.status}): ${(r.body ?? "").slice(0, 200)}`);
    return data.job_id;
  }

  async job(id: string): Promise<JobStatus | null> {
    const r = await this.http(this.port, "GET", `${BASE}/v1/jobs/${id}?events=3`, undefined, 30_000);
    return r.ok ? parse<JobStatus>(r) : null;
  }

  /** Poll a job until it finishes; onProgress gets (0..1, latest event message). */
  async waitJob(id: string, onProgress: (p: number, msg: string) => void, opts: { intervalMs?: number; timeoutMs?: number; cancelled?: () => boolean } = {}): Promise<JobStatus> {
    const interval = opts.intervalMs ?? 3000;
    const deadline = Date.now() + (opts.timeoutMs ?? 40 * 60_000);
    let misses = 0;
    while (Date.now() < deadline) {
      if (opts.cancelled?.()) {
        await this.http(this.port, "POST", `${BASE}/v1/jobs/${id}/cancel`, {}, 10_000);
        return { id, state: "cancelled", progress: 0 };
      }
      const st = await this.job(id);
      if (st) {
        misses = 0;
        const last = st.events?.[st.events.length - 1]?.message ?? st.state;
        onProgress(st.progress ?? 0, last);
        if (st.state === "done" || st.state === "error" || st.state === "cancelled") return st;
      } else if (++misses > 20) {
        return { id, state: "error", progress: 0, error: "lost contact with research-engine" };
      }
      await new Promise((res) => setTimeout(res, interval));
    }
    return { id, state: "error", progress: 0, error: "deep research timed out" };
  }
}

/** Message fed back to the master after a quick lookup (it then writes the final answer). */
export function failedPrompt(call: ResearchCall, err: unknown): string {
  return (
    `[research failed] The web lookup for "${call.query}" did not return results (${String(err).slice(0, 200)}).\n` +
    "You MUST tell the user plainly that the live lookup failed and that you cannot confirm current facts right now. " +
    "Do NOT state any specific result, winner, score, date, price, version or number for this question, and do not " +
    "pretend you have research results. You may offer what you knew as of your training data, clearly labelled as " +
    "possibly outdated, and suggest trying again. Do not emit another <research> tag."
  );
}

export function quickResultPrompt(call: ResearchCall, a: ResearchAnswer): string {
  return (
    `[research result] for: ${call.query}\n\n${formatForModel(a)}\n\n` +
    "Now answer the user's request using ONLY these findings: do not add facts, names, numbers or sources that are not in them, " +
    "and never mix in details from this chat's system context. Keep their [n] citations and copy the Sources list as given. " +
    "If the findings do not answer it, say what is missing. Do not emit another <research> tag unless a different, essential lookup is needed."
  );
}

/** Message fed back after a deep job was started. */
export function deepStartedPrompt(call: ResearchCall): string {
  return (
    `[research started] Deep research is now running in the background for: ${call.query}\n` +
    "Tell the user in one or two sentences that it is underway (parallel sub-agents across many sources, usually a few minutes) " +
    "and that the cited report will appear here when done. Do NOT give any findings, comparison table, numbers or " +
    "preliminary answer now: anything you write before the report arrives would be unverified guessing. Do not emit another <research> tag."
  );
}
