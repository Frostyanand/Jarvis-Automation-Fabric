// Shared test host for the master: leases the real master model from Core (like src-tauri/src/runtime.rs) and runs
// the capability loop exactly as src/lib/runtime.ts does, but non-streaming.
import fs from "node:fs";
import path from "node:path";
import { APP, ROOT } from "./brain-node.mjs";

const runtime = JSON.parse(fs.readFileSync(path.join(APP, "runtime.json"), "utf8"));
export const mc = runtime.modes.command;

export const transport = async (port, method, p, body, timeoutMs = 120000) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, signal: ctl.signal, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: r.ok, status: r.status, body: await r.text() };
  } catch (e) {
    return { ok: false, status: 0, body: String(e) };
  } finally {
    clearTimeout(t);
  }
};
const corePost = async (p, body, ms = 900000) => JSON.parse((await transport(11440, "POST", p, body, ms)).body || "{}");

export async function startMaster() {
  const req = { module: "jarvis-app", engine: "ollama", model: mc.tag, domain: "command", num_ctx: mc.num_ctx ?? 8192, kv_cache_type: "q8_0", flash_attention: true, num_parallel: 1, priority: 70, ttl_sec: 900, runtime_preference: "gpu", allow_gpu_cpu_offload: true, allow_cpu_fallback: true, preload: true };
  if (mc.models_dir) req.models_dir = path.join(ROOT, mc.models_dir);
  if (mc.gguf) req.gguf_path = path.join(ROOT, mc.gguf);
  if (mc.vram_est_mb) req.vram_est_mb = mc.vram_est_mb;
  console.log(`leasing ${mc.tag} from Core ...`);
  let lease = await corePost("/v1/runtime/acquire", req);
  if (!lease.ok) lease = await corePost("/v1/runtime/acquire", { ...req, runtime_preference: "auto" });
  if (!lease.ok) throw new Error("Core refused the master lease: " + JSON.stringify(lease).slice(0, 300));
  console.log(`master model on port ${lease.port} (${lease.execution_mode}, reused=${!!lease.reused})`);
  const hb = setInterval(() => corePost("/v1/runtime/heartbeat", { lease_id: lease.lease_id }, 10000).catch(() => {}), 60000);
  const tpl = fs.readFileSync(path.join(APP, "prompts/jarvis.md"), "utf8");
  const fabric = async () => {
    const j = async (p) => { try { return JSON.parse((await transport(11440, "GET", p, undefined, 30000)).body || "{}"); } catch { return {}; } };
    const hw = await j("/v1/system/hardware"); const sv = await j("/v1/services");
    const lines = [`- Hardware: ${hw.nvidia_gpu_name ?? "GPU"}, free VRAM ${hw.free_vram_mb} / ${hw.total_vram_mb} MB, free RAM ${hw.free_ram_mb} / ${hw.total_ram_mb} MB`];
    for (const m of sv.services ?? []) lines.push(`- ${m.module}: ${m.status}${m.port ? ` (port ${m.port})` : ""}`);
    return lines.join("\n");
  };
  return {
    lease,
    async systemFor(brain, userText) {
      const v = { fabric_state: await fabric(), local_time: new Date().toLocaleString(), model: mc.label ?? mc.tag, ...(await brain.promptVars("command", userText)) };
      return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? "");
    },
    async chat(messages) {
      const body = { model: lease.model || mc.tag, messages, stream: false, keep_alive: -1, think: !!mc.think, options: { ...(mc.options || {}), num_ctx: lease.num_ctx || mc.num_ctx || 8192 } };
      const t = Date.now();
      let r = await transport(lease.port, "POST", "/api/chat", body, 600000);
      if (!r.ok && /does not support thinking/.test(r.body || "")) r = await transport(lease.port, "POST", "/api/chat", { ...body, think: false }, 600000);
      const j = JSON.parse(r.body || "{}");
      return { text: j.message?.content ?? "", ms: Date.now() - t, error: r.ok ? null : r.body };
    },
    async stop() {
      clearInterval(hb);
      await corePost("/v1/runtime/release", { lease_id: lease.lease_id, reason: "master_e2e_done" }, 30000);
    },
  };
}

/** One user turn through the capability loop (mirrors src/lib/runtime.ts for command mode, minus the research tags). */
export async function capabilityTurn(B, master, brain, host, userText, prior = []) {
  brain.newTurn();
  brain.setUserTexts([...prior.filter((m) => m.role === "user").map((m) => m.content), userText]);
  const trace = { steps: [], rounds: 0, llm_ms: 0 };
  let convo = [{ role: "system", content: await master.systemFor(brain, userText) }, ...prior, { role: "user", content: userText }];
  let visible = "";
  if (brain.gate.pending) {
    const pr = await brain.pendingReply(userText, host);
    trace.steps.push({ kind: "pending-reply", result: pr?.kind ?? "dropped" });
    if (pr?.kind === "stop") return { visible: host.lastSaid(), trace, stopped: true };
    if (pr?.kind === "feed") convo = [...convo, { role: "user", content: pr.feed }];
  }
  for (let round = 0; round < 5; round++) {
    const r = await master.chat(convo);
    trace.rounds++; trace.llm_ms += r.ms;
    if (r.error) return { visible, trace, error: r.error };
    const shown = B.stripCapTags(r.text);
    if (shown) visible += (visible ? "\n\n" : "") + shown;
    let step = round < 4 ? await brain.step(r.text, host) : { kind: "none" };
    if (step.kind === "none" && round > 0 && !shown.trim()) step = brain.emptyReply();
    if (step.kind === "none") break;
    const tag = B.parseCapTag(r.text);
    trace.steps.push({ kind: step.kind, tag: tag ? (tag.kind === "read" ? `read ${tag.target}` : `call ${tag.id}`) : "?", feed: step.feed?.slice(0, 160) });
    if (step.kind === "stop") return { visible: visible + (visible ? "\n\n" : "") + host.lastSaid(), trace, stopped: true };
    convo = [...convo, { role: "assistant", content: r.text }, { role: "user", content: step.feed }];
  }
  return { visible, trace };
}
