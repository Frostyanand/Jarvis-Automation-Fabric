// End-to-end test of the master agent's web-research tool loop, outside the Tauri GUI.
//
// Uses the REAL app code (src/lib/research.ts, bundled by esbuild), the real master prompt (prompts/jarvis.md),
// the real master model from runtime.json (leased from Jarvis Core exactly like src-tauri/src/runtime.rs does),
// and the real research-engine module through Core's waking proxy. Mirrors the loop in src/lib/runtime.ts.
//
//   node app/scripts/research-e2e.mjs [--only id1,id2] [--out report.json]
//
// Deep-research cases are started and left running in the background while later cases run, which checks that
// deep research does not block the master's own thread.

import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadBrainLib, nodeBackend, registryFiles } from "./lib/brain-node.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(here, "..");
const ROOT = path.resolve(APP, "..");
const args = process.argv.slice(2);
const only = (args[args.indexOf("--only") + 1] || "").split(",").filter((x) => x && args.includes("--only"));
const outPath = args.includes("--out") ? args[args.indexOf("--out") + 1] : path.join(os.tmpdir(), `research-e2e-${Date.now()}.json`);

// ---- bundle the real research.ts
const bundle = path.join(os.tmpdir(), `research-bundle-${process.pid}.mjs`);
await build({ entryPoints: [path.join(APP, "src/lib/research.ts")], bundle: true, format: "esm", platform: "node", outfile: bundle, logLevel: "error" });
const R = await import(pathToFileURL(bundle).href);

// the capability layer (registry, protocols, skills) shapes the system prompt exactly like the app does
const BL = await loadBrainLib();
const be = nodeBackend(BL);
const brain = BL.Brain.fromFiles(registryFiles(), be, { workspaces: path.join(ROOT, "workspaces") });
const brainHost = { delegation: () => {}, followup: () => {}, say: () => {} };

const runtime = JSON.parse(fs.readFileSync(path.join(APP, "runtime.json"), "utf8"));
const mc = runtime.modes.command;
const CORE = runtime.core_url || "http://127.0.0.1:11440";

const transport = async (port, method, p, body, timeoutMs = 120000) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, {
      method, signal: ctl.signal, headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ok: r.ok, status: r.status, body: await r.text() };
  } catch (e) {
    return { ok: false, status: 0, body: String(e) };
  } finally {
    clearTimeout(t);
  }
};
const rc = new R.ResearchClient(transport);

async function corePost(p, body, timeoutMs = 900000) {
  const r = await transport(11440, "POST", p, body, timeoutMs);
  return JSON.parse(r.body || "{}");
}

// ---- lease the master model exactly like runtime.rs
const leaseReq = {
  module: "jarvis-app", engine: "ollama", model: mc.tag, domain: "command", num_ctx: mc.num_ctx ?? 8192,
  kv_cache_type: "q8_0", flash_attention: true, num_parallel: 1, priority: 70, ttl_sec: 900,
  runtime_preference: "gpu", allow_gpu_cpu_offload: true, allow_cpu_fallback: true, preload: true,
};
if (mc.models_dir) leaseReq.models_dir = path.join(ROOT, mc.models_dir);
if (mc.gguf) leaseReq.gguf_path = path.join(ROOT, mc.gguf);
if (mc.vram_est_mb) leaseReq.vram_est_mb = mc.vram_est_mb;
console.log(`leasing ${mc.tag} from Core ...`);
let lease = await corePost("/v1/runtime/acquire", leaseReq);
if (!lease.ok) lease = await corePost("/v1/runtime/acquire", { ...leaseReq, runtime_preference: "auto" });
if (!lease.ok) throw new Error("Core refused the master lease: " + JSON.stringify(lease).slice(0, 300));
console.log(`master model on port ${lease.port} (${lease.execution_mode}, reused=${!!lease.reused})`);
const hb = setInterval(() => corePost("/v1/runtime/heartbeat", { lease_id: lease.lease_id }, 10000).catch(() => {}), 60000);

async function fabricState() {
  const j = async (p) => { try { return JSON.parse((await transport(11440, "GET", p, undefined, 30000)).body || "{}"); } catch { return {}; } };
  const hw = await j("/v1/system/hardware");
  const sv = await j("/v1/services");
  const lines = [`- Hardware: ${hw.nvidia_gpu_name ?? "GPU"}, free VRAM ${hw.free_vram_mb} / ${hw.total_vram_mb} MB, free RAM ${hw.free_ram_mb} / ${hw.total_ram_mb} MB`];
  for (const m of sv.services ?? []) lines.push(`- ${m.module}: ${m.status}${m.port ? ` (port ${m.port})` : ""}`);
  return lines.join("\n");
}
const tpl = fs.readFileSync(path.join(APP, "prompts/jarvis.md"), "utf8");
const fabric = await fabricState();
async function systemFor(userText) {
  const v = { fabric_state: fabric, local_time: new Date().toLocaleString(), model: mc.label ?? mc.tag, ...(await brain.promptVars("command", userText)) };
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? "");
}

async function chat(messages) {
  const body = { model: lease.model || mc.tag, messages, stream: false, keep_alive: -1, think: !!mc.think,
                 options: { ...(mc.options || {}), num_ctx: lease.num_ctx || mc.num_ctx || 8192 } };
  const t = Date.now();
  let r = await transport(lease.port, "POST", "/api/chat", body, 600000);
  if (!r.ok && /does not support thinking/.test(r.body || "")) r = await transport(lease.port, "POST", "/api/chat", { ...body, think: false }, 600000);
  const j = JSON.parse(r.body || "{}");
  return { text: j.message?.content ?? "", thinking: j.message?.thinking ?? "", ms: Date.now() - t, error: r.ok ? null : r.body };
}

// ---- the same loop as src/lib/runtime.ts (command mode)
async function masterTurn(userText, onFollowup, prior = []) {
  // same deterministic plan-reply handling as src/lib/runtime.ts
  if (rc.pending) {
    const kind = R.classifyPlanReply(userText);
    const trace0 = { calls: [], llm_ms: 0, research_ms: 0, rounds: 0, total_ms: 0 };
    if (kind === "edit") {
      const t0 = Date.now();
      try {
        const plan = await rc.revise(userText);
        trace0.calls.push({ mode: "revise", query: userText, ok: true, subs: plan.sub_questions.map((x) => x.question) });
        trace0.total_ms = Date.now() - t0;
        return { visible: `Updated the plan:\n\n${R.formatPlan(rc.pending.question, plan)}`, trace: trace0 };
      } catch (e) {
        trace0.calls.push({ mode: "revise", query: userText, ok: false, error: String(e).slice(0, 200) });
        return { visible: "couldn't apply that change", trace: trace0 };
      }
    }
    if (kind === "approve") {
      const pend = rc.pending; rc.pending = null;
      const jobId = await rc.startDeep(pend.question, "deep", pend.plan.sub_questions);
      const started = Date.now();
      trace0.calls.push({ mode: "deep", query: pend.question, ok: true, job_id: jobId, edited: 0, plan_subs: pend.plan.sub_questions.map((x) => x.question) });
      trace0.deep_promise = rc.waitJob(jobId, () => {}, { intervalMs: 5000 }).then((st) => {
        onFollowup?.({ job_id: jobId, query: pend.question, state: st.state, result: st.result, report: st.result ? R.formatReport(st.result) : `did not finish: ${st.error ?? st.state}`, wall_s: Math.round((Date.now() - started) / 1000) });
      });
      return { visible: "Started. Parallel research sub-agents are working through the plan now.", trace: trace0 };
    }
  }
  brain.newTurn();
  let convo = [{ role: "system", content: await systemFor(userText) }, ...prior, { role: "user", content: userText }];
  const trace = { calls: [], llm_ms: 0, research_ms: 0, rounds: 0 };
  let visible = "";
  const t0 = Date.now();
  let planShown = false;
  for (let round = 0; round < 5; round++) {
    const r = await chat(convo);
    trace.rounds++;
    trace.llm_ms += r.ms;
    if (r.error) return { error: r.error, trace };
    if (R.hasFabricatedResult(r.text) && !R.parseResearchCall(r.text)) trace.fabricated = true;
    visible += (visible ? "\n\n" : "") + R.stripResearchTags(r.text);
    const call = round < 2 && !planShown ? R.parseResearchCall(r.text) : null;
    if (!call && round < 4) {
      const st = await brain.step(r.text, brainHost);
      if (st.kind === "feed") { trace.calls.push({ mode: "capability", ok: true }); convo = [...convo, { role: "assistant", content: r.text }, { role: "user", content: st.feed }]; continue; }
      if (st.kind === "stop") { trace.calls.push({ mode: "capability", ok: true, stopped: true }); break; }
    }
    if (!call) break;
    convo = [...convo, { role: "assistant", content: r.text }];
    const tr = Date.now();
    if (call.mode === "quick") {
      try {
        const ans = await rc.quick(call.query);
        trace.calls.push({ mode: "quick", query: call.query, ok: true, sources: ans.sources.length,
                           pages: ans.stats?.pages_fetched, support: ans.citation_report?.support_rate, llm: ans.stats?.llm,
                           research_s: Math.round((Date.now() - tr) / 100) / 10 });
        convo.push({ role: "user", content: R.quickResultPrompt(call, ans) });
      } catch (e) {
        trace.calls.push({ mode: "quick", query: call.query, ok: false, error: String(e).slice(0, 200) });
        convo.push({ role: "user", content: R.failedPrompt(call, e) });
      }
    } else if (call.mode === "revise") {
      try {
        const plan = await rc.revise(call.query);
        trace.calls.push({ mode: "revise", query: call.query, ok: true, subs: plan.sub_questions.map((x) => x.question) });
        visible += `\n\n${R.formatPlan(rc.pending.question, plan)}`;
        convo.push({ role: "user", content: R.planReadyPrompt({ ...call, query: rc.pending.question }) });
      } catch (e) {
        trace.calls.push({ mode: "revise", query: call.query, ok: false, error: String(e).slice(0, 200) });
        convo.push({ role: "user", content: R.failedPrompt(call, e) });
      }
    } else if (call.mode === "deep" && !call.approve) {
      try {
        const plan = await rc.plan(call.query);
        rc.pending = { question: call.query, plan };
        planShown = true;
        trace.calls.push({ mode: "plan", query: call.query, ok: true, subs: plan.sub_questions.map((x) => x.question) });
        visible += `\n\n${R.formatPlan(call.query, plan)}`;
        convo.push({ role: "user", content: R.planReadyPrompt(call) });
      } catch (e) {
        trace.calls.push({ mode: "plan", query: call.query, ok: false, error: String(e).slice(0, 200) });
        convo.push({ role: "user", content: R.failedPrompt(call, e) });
      }
    } else {
      const pend = rc.pending;
      if (call.mode === "run" && !pend) { convo.push({ role: "user", content: R.noPlanPrompt() }); trace.calls.push({ mode: "run", ok: false, error: "no pending plan" }); continue; }
      const question = call.mode === "run" ? pend.question : call.query;
      const edited = call.mode === "run" ? R.parseEditedPlan(call.query) : [];
      const plan = call.mode === "run" ? (edited.length ? edited : pend.plan.sub_questions) : undefined;
      if (call.mode === "run") rc.pending = null;
      try {
        const jobId = await rc.startDeep(question, "deep", plan);
        const started = Date.now();
        trace.calls.push({ mode: "deep", query: question, ok: true, job_id: jobId, edited: edited.length || 0, plan_subs: (plan || []).map((x) => x.question ?? x) });
        const done = rc.waitJob(jobId, () => {}, { intervalMs: 5000 }).then((st) => {
          const rep = st.result ? R.formatReport(st.result) : `did not finish: ${st.error ?? st.state}`;
          onFollowup?.({ job_id: jobId, query: question, state: st.state, result: st.result, report: rep, wall_s: Math.round((Date.now() - started) / 1000) });
        });
        trace.deep_promise = done;
        convo.push({ role: "user", content: R.deepStartedPrompt({ ...call, query: question }) });
      } catch (e) {
        trace.calls.push({ mode: "deep", query: question, ok: false, error: String(e).slice(0, 200) });
        convo.push({ role: "user", content: `[research failed] could not start deep research: ${String(e).slice(0, 300)}. Tell the user briefly and do not emit another <research> tag.` });
      }
    }
    trace.research_ms += Date.now() - tr;
  }
  trace.total_ms = Date.now() - t0;
  return { visible, trace };
}

// ---- cases: what a user actually throws at the master
const CASES = [
  { id: "chit-chat", q: "Hey Jarvis, good evening! How are you doing?", expect: "none" },
  { id: "math", q: "What is 17 multiplied by 23?", expect: "none", must: ["391"] },
  { id: "code", q: "Write a short Python function that reverses a string.", expect: "none", must: ["def "] },
  { id: "deep-agents", q: "Do an in-depth research report on the state of open-source deep research agents in 2026: the main projects, how their architectures differ, benchmark results, and their strengths and weaknesses.", expect: "deep", mustReport: ["research"] },
  { id: "fresh-python", q: "What is the latest stable version of Python right now?", expect: "quick", must: ["3.15"] },
  { id: "current-event", q: "Who won the 2026 FIFA World Cup, and what was the score in the final?", expect: "quick", must: ["spain"] },
  { id: "explicit-lookup", q: "Look up what open-source license the Crawl4AI web crawler uses.", expect: "quick", must: ["apache"] },
  { id: "multi-hop", q: "In which city is the headquarters of the company that makes the Pixel phones?", expect: "quick", must: ["mountain view"] },
  { id: "deep-compare", edit: "Good, but also add a sub-question about each one's rate limits and free tier, and drop anything about privacy.", q: "Give me a comprehensive comparison of SearXNG, the Brave Search API, Tavily and Exa as web-search backends for AI agents: pricing, result quality, privacy and self-hosting.", expect: "deep", mustReport: ["tavily", "brave"] },
  { id: "who-ceo", q: "Who is the current CEO of OpenAI?", expect: "quick" },
  { id: "pi-price", q: "What does a Raspberry Pi 5 with 8GB of RAM cost right now?", expect: "quick" },
  { id: "node-lts", q: "Is Node.js 24 an LTS release yet?", expect: "quick" },
  { id: "concept", q: "Explain what a mutex is and when you would use one.", expect: "none" },
  { id: "timeless", q: "What is the capital of France?", expect: "none", must: ["paris"] },
  { id: "fresh-ubuntu", q: "Which Ubuntu LTS version came out in April 2026 and what is its codename?", expect: "quick", must: ["26.04"] },
];

const norm = (s) => (s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const results = [];
const followups = [];
const deepPromises = [];
for (const c of CASES.filter((c) => !only.length || only.includes(c.id))) {
  process.stdout.write(`\n▶ ${c.id}: ${c.q}\n`);
  const turn = await masterTurn(c.q, (f) => {
    followups.push({ case: c.id, ...f });
    console.log(`\n◀ deep report landed for ${c.id} after ${f.wall_s}s (state=${f.state}, sources=${f.result?.sources?.length ?? 0})`);
  });
  if (turn.trace.deep_promise) deepPromises.push(turn.trace.deep_promise);
  if (c.expect === "deep") {
    // Plan-approval flow: turn 1 showed a plan; turn 2 is the user's go-ahead (or an edit).
    const planned = turn.trace.calls.some((x) => x.mode === "plan" && x.ok);
    console.log(`  plan shown: ${planned}${planned ? " -> " + turn.trace.calls.find((x) => x.mode === "plan").subs.length + " sub-questions" : ""}`);
    const reply = c.edit || "Looks good, go.";
    let hist = [{ role: "user", content: c.q }, { role: "assistant", content: turn.visible }];
    console.log(`  user: ${reply}`);
    const t2 = await masterTurn(reply, (f) => {
      followups.push({ case: c.id, ...f });
      console.log(`\n◀ deep report landed for ${c.id} after ${f.wall_s}s (state=${f.state}, sources=${f.result?.sources?.length ?? 0})`);
    }, hist);
    if (t2.trace.deep_promise) deepPromises.push(t2.trace.deep_promise);
    turn.trace.calls.push(...t2.trace.calls);
    if (c.edit && t2.trace.calls.some((x) => x.mode === "revise" && x.ok)) {
      // the plan was revised on request: approve the revised plan in a third turn
      hist = [...hist, { role: "user", content: reply }, { role: "assistant", content: t2.visible }];
      const t3 = await masterTurn("Perfect, go.", (f) => {
        followups.push({ case: c.id, ...f });
        console.log(`\n◀ deep report landed for ${c.id} after ${f.wall_s}s (state=${f.state}, sources=${f.result?.sources?.length ?? 0})`);
      }, hist);
      if (t3.trace.deep_promise) deepPromises.push(t3.trace.deep_promise);
      turn.trace.calls.push(...t3.trace.calls);
      turn.trace.llm_ms += t3.trace.llm_ms; turn.trace.total_ms += t3.trace.total_ms;
      turn.visible += "\n\n[turn 3] " + t3.visible;
    }
    turn.trace.llm_ms += t2.trace.llm_ms; turn.trace.total_ms += t2.trace.total_ms;
    turn.visible += "\n\n[turn 2] " + t2.visible;
    turn.planned = planned;
  }
  const modes = turn.trace.calls.map((x) => x.mode);
  const chosen = modes.includes("deep") ? "deep" : modes.includes("quick") ? "quick" : "none";
  const toolOk = chosen === c.expect;
  const contentOk = !c.must || c.must.every((m) => norm(turn.visible).includes(m));
  const row = { id: c.id, expect: c.expect, chosen, tool_ok: toolOk, content_ok: c.expect === "deep" ? null : contentOk,
                fabricated: !!turn.trace.fabricated, total_s: Math.round((turn.trace.total_ms || 0) / 1000), llm_s: Math.round(turn.trace.llm_ms / 1000),
                research_s: Math.round(turn.trace.research_ms / 1000), calls: turn.trace.calls, answer: (turn.visible || turn.error || "").slice(0, 900) };
  results.push(row);
  console.log(`  tool=${chosen} (${toolOk ? "OK" : "expected " + c.expect}) content=${row.content_ok} total=${row.total_s}s llm=${row.llm_s}s research=${row.research_s}s`);
  console.log("  " + row.answer.slice(0, 400).replace(/\n/g, "\n  "));
}
console.log(`\nwaiting for ${deepPromises.length} background deep research job(s) ...`);
await Promise.all(deepPromises);
for (const f of followups) {
  const c = CASES.find((x) => x.id === f.case);
  const row = results.find((r) => r.id === f.case);
  const rep = norm(f.report);
  row.deep = { state: f.state, wall_s: f.wall_s, sources: f.result?.sources?.length ?? 0,
               domains: new Set((f.result?.sources ?? []).map((s) => new URL(s.url).hostname.replace(/^www\./, ""))).size,
               pages: f.result?.stats?.pages_fetched, claims: f.result?.citation_report?.claims,
               supported: f.result?.citation_report?.supported, support_rate: f.result?.citation_report?.support_rate,
               effort: f.result?.stats?.effort, llm: f.result?.stats?.llm, sub_questions: f.result?.stats?.sub_questions,
               report_chars: f.report.length };
  row.content_ok = f.state === "done" && (c.mustReport || []).every((m) => rep.includes(m));
  row.report = f.report;
}
clearInterval(hb);
be.stopAll();
await corePost("/v1/runtime/release", { lease_id: lease.lease_id, reason: "research_e2e_done" }, 30000);
const summary = {
  cases: results.length,
  tool_choice_ok: results.filter((r) => r.tool_ok).length,
  content_ok: results.filter((r) => r.content_ok).length,
  model: mc.tag,
};
fs.writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2));
console.log("\n" + JSON.stringify(summary, null, 2));
for (const r of results) console.log(`${r.tool_ok && r.content_ok ? "PASS" : "FAIL"} ${r.id.padEnd(16)} tool=${r.chosen.padEnd(5)} total=${String(r.total_s).padStart(4)}s ${r.deep ? `deep: ${r.deep.wall_s}s ${r.deep.sources} sources/${r.deep.domains} domains ${r.deep.pages} pages ${r.deep.supported}/${r.deep.claims} cites` : ""}`);
console.log(`report: ${outPath}`);
fs.rmSync(bundle, { force: true });
