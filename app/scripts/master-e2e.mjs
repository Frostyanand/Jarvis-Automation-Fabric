// End-to-end: the REAL master model (ornith via Core) + REAL registry/protocols + REAL modules.
//   node app/scripts/master-e2e.mjs [--only id,id] [--costly] [--out file.json]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadBrainLib, nodeBackend, registryFiles, ROOT } from "./lib/brain-node.mjs";
import { capabilityTurn, startMaster } from "./lib/master-host.mjs";

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const costly = args.includes("--costly");
const outPath = args.includes("--out") ? args[args.indexOf("--out") + 1] : path.join(os.tmpdir(), `master-e2e-${Date.now()}.json`);
const B = await loadBrainLib();
const be = nodeBackend(B);
const WS = path.join(ROOT, "workspaces", "master-tests");
fs.mkdirSync(path.join(WS, "cli-task"), { recursive: true });
const brain = B.Brain.fromFiles(registryFiles(), be, { workspaces: path.join(ROOT, "workspaces") });
const master = await startMaster();
const said = [], follow = [], cards = [];
const host = { delegation: (d) => cards.push(d), say: (t) => said.push(t), followup: (t) => follow.push(t), lastSaid: () => said.at(-1) ?? "" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each case: user turns; `expect` = capability ids the master should end up calling (in any turn); `approve` = reply to an approval ask.
const CASES = [
  { id: "speak", q: ["Read this out loud for me: Systems nominal, sir."], expect: ["audio.speak"], must: [".wav"] },
  { id: "voices", q: ["Which voices can you speak with?"], expect: ["audio.voices"] },
  { id: "cloud-opinion", q: ["Ask a bigger cloud model for three tradeoffs of microservices versus a monolith, and summarize them."], expect: ["llm.chat"] },
  { id: "chit-chat", q: ["Good evening Jarvis, how are you?"], expect: [] },
  { id: "math", q: ["What is 17 multiplied by 23?"], expect: [], must: ["391"] },
  { id: "deny", costly: true, q: ["Use the Codex CLI to add a README.md to the project in " + path.join(WS, "cli-task") + ".", "no"], expect: ["cli.submit"], mustSay: "Cancelled", noRun: true },
  { id: "codex-job", costly: true, q: ["Use the Codex CLI in read-only mode to list the files in " + path.join(WS, "cli-task") + " and tell me what it finds.", "yes"], expect: ["cli.submit"], job: true },
  { id: "coding-agent", costly: true, q: ["Have your coding agent write a Python script hello2.py that prints hello-two and run it to check.", "yes"], expect: ["code.run_task"], job: true },
  { id: "download", costly: true, q: ["Download https://www.rfc-editor.org/rfc/rfc2324.txt into " + WS + " over the Wi-Fi network.", "yes"], expect: ["transfer.download"], job: true },
];

const results = [];
for (const c of CASES.filter((c) => (!only || only.includes(c.id)) && (!c.costly || costly))) {
  console.log(`\n▶ ${c.id}: ${c.q[0].slice(0, 110)}`);
  said.length = 0; const f0 = follow.length;
  let prior = [], visible = "", steps = [], t0 = Date.now(), ran = [];
  const callsBefore = cards.length;
  for (const [i, q] of c.q.entries()) {
    const turn = await capabilityTurn(B, master, brain, host, q, prior);
    steps.push(...turn.trace.steps.map((s) => ({ turn: i + 1, ...s })));
    prior = [...prior, { role: "user", content: q }, { role: "assistant", content: turn.visible }];
    visible += `\n[turn ${i + 1}] ${turn.visible}`;
    if (turn.error) { visible += ` ERROR ${turn.error}`; break; }
  }
  ran = [...new Set(steps.filter((s) => /^call /.test(s.tag ?? "") && (s.kind === "feed" || s.kind === "stop")).map((s) => s.tag.slice(5)))];
  const ranReal = steps.filter((s) => s.kind === "feed" && /^call /.test(s.tag ?? "") && /\[(result|started) /.test(s.feed ?? "")).map((s) => s.tag.slice(5));
  const executed = c.expect.some((id) => ranReal.includes(id)) || steps.some((s) => s.kind === "pending-reply" && s.result === "feed");
  if (c.job) { for (let i = 0; i < 90 && follow.length === f0; i++) await sleep(5000); }
  const toolOk = c.expect.every((id) => ran.includes(id)) && (c.expect.length || !ran.length);
  const mustOk = !c.must || c.must.every((m) => (visible + follow.slice(f0).join(" ")).toLowerCase().includes(m.toLowerCase()));
  const sayOk = !c.mustSay || said.some((t) => t.includes(c.mustSay));
  const noRunOk = !c.noRun || !executed;
  const jobOk = !c.job || follow.length > f0;
  const row = { id: c.id, tool_ok: toolOk, content_ok: mustOk && sayOk && noRunOk && jobOk, ran, executed, secs: Math.round((Date.now() - t0) / 1000), steps, answer: visible.trim().slice(0, 700), followup: follow.slice(f0).join("\n").slice(0, 500) };
  results.push(row);
  console.log(`  capabilities called: ${ran.join(", ") || "none"}  executed=${executed}  tool=${toolOk ? "OK" : "WRONG (expected " + c.expect.join(",") + ")"} content=${row.content_ok} ${row.secs}s`);
  console.log("  " + row.answer.slice(0, 380).replace(/\n/g, "\n  "));
  if (row.followup) console.log("  followup: " + row.followup.replace(/\s+/g, " ").slice(0, 300));
}
await master.stop(); be.stopAll();
const summary = { cases: results.length, tool_ok: results.filter((r) => r.tool_ok).length, content_ok: results.filter((r) => r.content_ok).length, model: "ornith" };
fs.writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2));
console.log("\n" + JSON.stringify(summary));
for (const r of results) console.log(`${r.tool_ok && r.content_ok ? "PASS" : "FAIL"} ${r.id.padEnd(14)} ${r.ran.join(",") || "-"} ${r.secs}s`);
console.log("report:", outPath);
process.exit(0);
