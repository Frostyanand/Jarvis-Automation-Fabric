// Real end-to-end checks: the master's Brain calling the actual modules through the registry.
//   node app/scripts/capability-e2e.mjs [--only id,id] [--costly]     (--costly also runs jobs that use quota or disk)
import fs from "node:fs";
import path from "node:path";
import { loadBrainLib, nodeBackend, registryFiles, ROOT } from "./lib/brain-node.mjs";

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const costly = args.includes("--costly");
const B = await loadBrainLib();
const be = nodeBackend(B);
const WS = path.join(ROOT, "workspaces", "master-tests");
fs.mkdirSync(WS, { recursive: true });
const brain = B.Brain.fromFiles(registryFiles(), be, { workspaces: path.join(ROOT, "workspaces") });
const says = [], follow = [], cards = [];
const host = { delegation: (d) => cards.push(d), say: (t) => says.push(t), followup: (t) => follow.push(t) };
let fails = 0;
const results = [];

async function call(id, a, { approve = false, label } = {}) {
  brain.newTurn();
  const t = Date.now();
  let r = await brain.step(`<call id="${id}">${JSON.stringify(a)}</call>`, host);
  if (r.kind === "stop" && approve) r = await brain.pendingReply("yes", host);
  const s = ((Date.now() - t) / 1000).toFixed(1);
  const ok = r.kind === "feed" && /^\[(result|started) /.test(r.feed);
  console.log(`${ok ? "ok  " : "FAIL"} ${label ?? id} (${s}s) ${r.kind === "feed" ? r.feed.replace(/\s+/g, " ").slice(0, 260) : r.kind}`);
  if (!ok) fails++;
  results.push({ id, ok, s });
  return r;
}
const run = (name) => !only || only.includes(name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (run("system")) { await call("system.hardware", {}); await call("system.services", {}); }
if (run("llm")) { await call("llm.status", {}); await call("llm.chat", { prompt: "Reply with exactly the word: pong" }); await call("llm.endpoints", {}); }
if (run("cli")) { await call("cli.status", {}); await call("cli.list", {}); }
if (run("code")) { await call("code.status", {}); await call("code.models", {}); }
if (run("audio")) {
  await call("audio.status", {}); await call("audio.voices", {});
  const r = await call("audio.speak", { text: "Hello from Jarvis. The audio engine is wired into the master." });
  const m = /"audio_path":"(.+?\.wav)"/.exec(r.feed ?? "");
  const wav = m ? JSON.parse(`"${m[1]}"`) : null;
  if (wav) console.log("     file:", wav, fs.existsSync(wav) ? `exists ${fs.statSync(wav).size} bytes` : "MISSING");
  if (wav && fs.existsSync(wav)) await call("audio.transcribe", { audio_path: wav });
}
if (run("transfer")) {
  await call("transfer.networks", {}); await call("transfer.space", { dir: WS }); await call("transfer.list", {}); await call("transfer.settings", {});
  await call("transfer.probe", { url: "https://www.rfc-editor.org/rfc/rfc2324.txt" });
  if (costly) {
    const r = await call("transfer.download", { url: "https://www.rfc-editor.org/rfc/rfc2324.txt", destinationDir: WS, interfaceIds: ["Wi-Fi"] }, { approve: true, label: "transfer.download (poll job)" });
    for (let i = 0; i < 20 && !follow.length; i++) await sleep(2000);
    console.log("     followup:", follow.at(-1)?.replace(/\s+/g, " ").slice(0, 300) ?? "(none)");
    console.log("     file exists:", fs.existsSync(path.join(WS, "rfc2324.txt")));
  }
}
if (run("cli") && costly) {
  const dir = path.join(WS, "cli-task"); fs.mkdirSync(dir, { recursive: true });
  await call("cli.submit", { backend: process.env.CLI_BACKEND || "codex", prompt: "Reply with the single word OK. Do not create or modify any files.", workspace: dir, permission_mode: "read_only", effort: "low" }, { approve: true, label: "cli.submit (poll job)" });
  for (let i = 0; i < 60 && follow.length < 1; i++) await sleep(5000);
  console.log("     followup:", follow.at(-1)?.replace(/\s+/g, " ").slice(0, 400) ?? "(none)");
}
if (run("code") && costly) {
  const before = follow.length;
  await call("code.run_task", { goal: "Create hello.py that prints the text hello-from-jarvis, run it with python, and report the output." }, { approve: true, label: "code.run_task (background job)" });
  for (let i = 0; i < 150 && follow.length === before; i++) await sleep(5000);
  console.log("     followup:", follow.at(-1)?.replace(/\s+/g, " ").slice(0, 700) ?? "(none)");
}
be.stopAll();
console.log(fails ? `\n${fails} FAILED` : "\nall capability checks passed");
process.exit(fails ? 1 : 0);
