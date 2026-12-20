// Offline checks for the capability layer (registry, validation, tags, gate, dispatcher, brain flows).  node app/scripts/brain-unit.mjs
import { loadBrainLib, registryFiles } from "./lib/brain-node.mjs";
const B = await loadBrainLib();
let fails = 0;
const assert = (c, m) => { if (!c) { fails++; console.error("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };

// ---- registry
const reg = B.parseRegistry(registryFiles());
assert(reg.problems.length === 0, `registry has no authoring problems ${JSON.stringify(reg.problems.slice(0, 4))}`);
assert(reg.capabilities.size >= 60, `capabilities resolved (${reg.capabilities.size})`);
assert(["audio", "cli", "code", "llm", "transfer", "system"].every((d) => B.availableDomains(reg).some((x) => x.id === d)), "all wired domains available");
const index = B.renderIndex(reg);
assert(index.length < 2600, `index is small (${index.length} chars, ~${Math.round(index.length / 4)} tokens)`);
assert(/<read>audio<\/read>/.test(index) && /<call id=/.test(index), "index teaches the read/call syntax");
for (const d of B.availableDomains(reg)) {
  const card = B.renderDomainCard(reg, d.id);
  assert(card && card.length < 3800, `domain card ${d.id} fits (${card?.length})`);
}
const cliCard = B.renderCapCard(reg, "cli.submit");
assert(/backend \(required\)/.test(cliCard) && /asks the user first/.test(cliCard) && /Long-running/.test(cliCard), "cli.submit card shows required params, permission, async");
assert(!("agent" in reg.capabilities.get("cli.submit").schema.properties), "non-exposed parameters stay hidden");
assert(B.renderDomainCard(reg, "nope") === null, "unknown domain card is null");
assert(B.suggest(reg, "speak text").includes("audio.speak"), "suggest finds audio.speak");

// ---- validation
const sub = reg.capabilities.get("cli.submit").schema;
let v = B.validateArgs(sub, { backend: "Claude", prompt: "hi", workspace: "C:\\x", bogus: 1 });
assert(v.ok && v.value.backend === "claude" && v.dropped[0] === "bogus", "enum case fixed, unknown key dropped");
v = B.validateArgs(sub, { backend: "gpt", prompt: "hi", workspace: "C:\\x" });
assert(!v.ok && /one of/.test(v.errors[0]), "bad enum rejected with the allowed values");
v = B.validateArgs(sub, { backend: "codex" });
assert(!v.ok && v.errors.some((e) => /prompt: required/.test(e)), "missing required reported");
const dl = reg.capabilities.get("transfer.download").schema;
v = B.validateArgs(dl, { url: "https://x.y/f.zip", selectedFiles: "0, 2" });
assert(v.ok && JSON.stringify(v.value.selectedFiles) === "[0,2]", "list coerced from comma string");
const sp = reg.capabilities.get("audio.speak").schema;
v = B.validateArgs(sp, { text: "hello", rate: "1.2" });
assert(v.ok && v.value.rate === 1.2, "number coerced from string");

// ---- tags
assert(B.parseCapTag("ok <read>audio</read>")?.target === "audio", "parse read");
const c1 = B.parseCapTag('sure\n<call id="audio.speak">{"text":"hi",}</call>');
assert(c1?.id === "audio.speak" && c1.args.text === "hi", "parse call with trailing comma");
assert(B.parseCapTag('<call id=audio.speak>```json\n{"text":"x"}\n```</call>')?.args.text === "x", "parse fenced JSON, unquoted id");
assert(B.parseCapTag('<call id="a.b">{"x":1}')?.args.x === 1, "parse unclosed call");
assert(B.parseCapTag('<call id="a.b">not json</call>')?.error, "bad JSON flagged");
assert(B.parseCapTag("plain text") === null, "no tag");
assert(B.stripCapTags('Hi.\n<call id="a.b">{"x":1}</call>') === "Hi.", "strip call");
for (const chunks of [["Sure. <ca", 'll id="audio.speak">{"te', 'xt":"x"}</ca', "ll> done"], ["a < b and <read", ">audio</re", "ad> ok"], ["3 <5 and <callback> ok"], ["x <research mode=\"quick\">q</research> y"]]) {
  let seen = ""; const f = new B.StreamFilter((t) => (seen += t)); chunks.forEach((c) => f.push(c)); f.flush();
  const expect = chunks.join("").replace(/<(call|read|research)(\s|>)[\s\S]*?<\/\1[^>]*>/g, "");
  assert(seen === expect, `StreamFilter ${JSON.stringify(seen)}`);
}
{
  let seen = "", closed = "";
  const f = new B.StreamFilter((t) => (seen += t), (k) => (closed = k));
  ["Let me check.\n<research mode=\"quick\">bill status 2026</re", "search>\n[research result] fake 2023 answer"].forEach((c) => f.push(c));
  f.flush();
  assert(seen === "Let me check.\n" && closed === "research", `StreamFilter halts post-tag hallucination ${JSON.stringify({ seen, closed })}`);
}
{
  let seen = "", closed = "";
  const f = new B.StreamFilter((t) => (seen += t), (k) => (closed = k));
  ["Hold on.\n[res", "earch result] fabricated text"].forEach((c) => f.push(c));
  f.flush();
  assert(seen === "Hold on.\n" && closed === "fabricated", `StreamFilter blocks standalone fabricated result ${JSON.stringify({ seen, closed })}`);
}
{
  let seen = "", closed = "";
  const f = new B.StreamFilter((t) => (seen += t), (k) => (closed = k));
  ["Hi [research paper] [1] ", "[research mode=\"quick\">real q</research> trailing"].forEach((c) => f.push(c));
  f.flush();
  assert(seen === "Hi [research paper] [1] " && closed === "research", `StreamFilter keeps normal brackets and halts bracket tag ${JSON.stringify({ seen, closed })}`);
}
{
  let seen = "", closed = "";
  const f = new B.StreamFilter((t) => (seen += t), (k) => (closed = k));
  ["Checking audio.\n`", "\n<call id=\"audio.voices\">{}</call>`"].forEach((c) => f.push(c));
  f.flush();
  assert(seen === "Checking audio.\n" && closed === "call", `StreamFilter drops orphan backtick fence before tool tag ${JSON.stringify({ seen, closed })}`);
}
{
  let seen = "";
  const f = new B.StreamFilter((t) => (seen += t));
  ["Use `npm test` ok."].forEach((c) => f.push(c));
  f.flush();
  assert(seen === "Use `npm test` ok.", `StreamFilter preserves normal inline backticks ${JSON.stringify(seen)}`);
}
assert(B.trimAfterClosedToolTag('Hi <research mode="quick">x</research>\n[research result] junk') === 'Hi <research mode="quick">x</research>', "trimAfterClosedToolTag clips post-tag junk");

// ---- gate
const g = new B.Gate();
const cap = (id) => reg.capabilities.get(id);
assert(g.decide(cap("audio.speak"), {}).action === "run", "safe runs");
assert(g.decide(cap("cli.submit"), { permission_mode: "workspace" }).action === "ask", "costly asks first");
g.approve(cap("cli.submit"));
assert(g.decide(cap("cli.submit"), { permission_mode: "workspace" }).action === "run", "costly runs after approval");
assert(g.decide(cap("cli.submit"), { permission_mode: "elevated" }).action === "ask", "elevated escalates to external: always asks");
g.markUntrusted();
assert(g.decide(cap("cli.submit"), { permission_mode: "workspace" }).action === "ask", "tainted turn voids prior approval");
assert(g.decide(cap("audio.speak"), {}).action === "run", "safe still runs when tainted");
assert(g.decide(cap("audio.clone_voice"), {}).action === "ask", "external always asks");
assert(B.classifyConfirm("yes") === "yes" && B.classifyConfirm("go ahead") === "yes" && B.classifyConfirm("no, cancel") === "no" && B.classifyConfirm("what does it cost?") === null, "confirm classifier");

// ---- dispatcher prepare
const calls = [];
const fake = {
  async http() { return { ok: true, status: 200, body: JSON.stringify({ free_vram_mb: 4000, total_vram_mb: 6000, nvidia_gpu_name: "RTX", extra: "x" }) }; },
  async mcp(module, tool, args) {
    calls.push({ module, tool, args });
    if (tool === "submit_cli_task") return { ok: true, data: { ok: true, job_id: "J1" }, text: "" };
    if (tool === "check_cli_task") { fake.n = (fake.n || 0) + 1; return { ok: true, data: { status: fake.n < 2 ? "running" : "completed", result: "All done: 3 files changed" }, text: "" }; }
    if (tool === "studio_tts_speak") return { ok: true, data: { ok: true, audio_path: "C:\\out\\a.wav" }, text: "" };
    if (tool === "transcribe") return { ok: true, data: "x", text: "x" };
    return { ok: true, data: { ok: true }, text: "{}" };
  },
};
const brain = new B.Brain(reg, fake, { workspaces: "C:\\ws" });
let p = brain.dispatcher.prepare(cap("transfer.remove"), { id: "t1", trashFile: true });
assert(p.ok && p.args.trashFile === false, "locked param cannot be overridden by the model");
p = brain.dispatcher.prepare(cap("cli.submit"), { backend: "codex", prompt: "Add dark mode", workspace: "C:\\w" }, ["use C:\\w please"]);
assert(p.ok && p.args.permission_mode === "workspace" && /Working agreement/.test(p.args.prompt) && /Verify your work/.test(p.args.prompt), "defaults applied and coding skill injected for CLI agents");
p = brain.dispatcher.prepare(cap("code.run_task"), { goal: "fix the bug" });
assert(p.ok && p.args.backend === "cloud", "code.run_task is locked to the cloud backend (keeps the GPU)");
p = brain.dispatcher.prepare(cap("code.run_task"), { goal: "fix it", backend: "local" });
assert(p.ok && p.args.backend === "cloud" && p.dropped.includes("backend"), "the model cannot choose the local backend");
assert(brain.reg.capabilities.get("code.run_task_local").locked.backend === "local", "local coding is its own capability");

// ---- path provenance
const pa = B.pathAllowed;
const WSR = "C:\\ws";
assert(pa("C:\\Code\\Site", ["add dark mode to C:\\Code\\Site please"], WSR), "path the user wrote is allowed");
assert(pa("C:\\Code\\Site\\src\\a.ts", ["fix C:\\Code\\Site."], WSR), "file inside a folder the user named is allowed (trailing period)");
assert(pa("C:\\Vault 1\\My Proj", ["work on 'C:\\Vault 1\\My Proj' now"], WSR), "paths with spaces work");
assert(!pa("C:\\Users", ["fix C:\\Users\\anura\\proj"], WSR), "a parent of the named folder is rejected");
assert(!pa("C:\\Code\\Site\\..\\Secret", ["C:\\Code\\Site"], WSR), "path traversal rejected");
assert(!pa("C:\\Windows\\System32", ["hello"], WSR), "invented path rejected");
assert(pa("C:\\ws\\audio-engine\\out.wav", [], WSR), "module output under the workspaces folder is allowed");
assert(!pa("C:\\wsx\\a", [], WSR), "workspaces prefix must match at a folder boundary");

// ---- brain flows
const events = [], says = [], follow = [];
const host = { delegation: (d) => events.push(d), say: (t) => says.push(t), followup: (t) => follow.push(t) };
brain.newTurn();
let r = await brain.step("<read>audio</read>", host);
assert(r.kind === "feed" && /audio\.speak/.test(r.feed) && /\[capability domain: audio\]/.test(r.feed), "read domain returns its card");
r = await brain.step('<call id="audio.speak">{"text":"Hello there"}</call>', host);
assert(r.kind === "feed" && /\[result audio\.speak\]/.test(r.feed) && /a\.wav/.test(r.feed), "safe call runs and returns compact result");
r = await brain.step('<call id="audio.speakk">{"text":"x"}</call>', host);
assert(r.kind === "feed" && /unknown capability/.test(r.feed) && /audio\.speak/.test(r.feed), "unknown id gets suggestions");
brain.newTurn();
r = await brain.step('<call id="audio.speak">{}</call>', host);
assert(r.kind === "feed" && /call rejected/.test(r.feed) && /text: required/.test(r.feed), "missing args rejected with a repair message");
r = await brain.step('<call id="audio.speak">{broken</call>', host);
assert(/not valid JSON/.test(r.feed), "bad JSON gets a repair message");
brain.newTurn();
brain.setUserTexts(["use codex on C:\\w to add dark mode"]);
r = await brain.step('<call id="cli.submit">{"backend":"codex","prompt":"Add dark mode","workspace":"C:\\\\Users"}</call>', host);
assert(r.kind === "feed" && /not a path the user named/.test(r.feed), "invented workspace rejected before anything runs");
brain.newTurn();
r = await brain.step('<call id="cli.submit">{"backend":"codex","prompt":"Add dark mode","workspace":"C:\\\\w"}</call>', host);
assert(r.kind === "stop" && /Approval needed/.test(says.at(-1)) && brain.gate.pending, "costly call asks the user and stops the turn");
const before = calls.length;
r = await brain.pendingReply("what does that cost?", host);
assert(r === null && !brain.gate.pending && calls.length === before, "unrelated reply drops the pending call");
brain.newTurn();
await brain.step('<call id="cli.submit">{"backend":"codex","prompt":"Add dark mode","workspace":"C:\\\\w"}</call>', host);
r = await brain.pendingReply("no", host);
assert(r.kind === "stop" && /Cancelled/.test(says.at(-1)) && calls.length === before, "'no' cancels without running");
brain.newTurn();
await brain.step('<call id="cli.submit">{"backend":"codex","prompt":"Add dark mode","workspace":"C:\\\\w"}</call>', host);
r = await brain.pendingReply("yes", host);
assert(r.kind === "feed" && /\[started cli\.submit\]/.test(r.feed) && calls.at(-1).tool === "submit_cli_task", "'yes' runs it and reports it started");
await new Promise((res) => setTimeout(res, 100));
assert(events.some((e) => e.module === "cli-bridge" && e.status === "running"), "delegation card shown while running");
brain.newTurn();
r = await brain.step('<call id="web.lookup">{}</call>', host);
assert(/research mode/.test(r.feed), "web ids redirect to the research tag");
brain.newTurn();
await brain.step('<call id="audio.speak">{"text":"a"}</call>', host);
await brain.step('<call id="audio.speak">{"text":"b"}</call>', host);
r = await brain.step('<call id="audio.speak">{"text":"c"}</call>', host);
assert(/\[limit\]/.test(r.feed), "calls per turn are capped");

// ---- skills + hints + vars
const vars = await brain.promptVars("command", "please read this aloud for me");
assert(/speak-and-audio/.test(vars.skill_block) && /<read>audio<\/read>/.test(vars.protocol_hint), "audio request: skill + domain hint chosen by code");
assert((await brain.promptVars("command", "what is 2+2")).skill_block === "", "no skill for a plain question");
const cv = await brain.promptVars("companion", "i feel so lonely tonight");
assert(/emotional-intelligence/.test(cv.skill_block) && cv.capability_index === "", "companion gets the emotional skill and no tool index");
assert((await brain.promptVars("command", "download https://x.org/a.iso")).protocol_hint.includes("transfer"), "download request hints transfer");
assert(/not connected yet/.test((await brain.promptVars("command", "hi")).memory_block), "without memory the prompt says so");
brain.setMemory({ recall: async () => "User prefers short answers.", capture: async () => {} });
assert((await brain.promptVars("command", "hi")).memory_block.includes("short answers"), "memory hook output reaches the prompt");

console.log(fails ? `\n${fails} FAILED` : "\nall brain checks passed");
