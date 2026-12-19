// Refresh registry/mcp/<module>.json from each module's own MCP server (tools/list).  node app/scripts/registry-snapshot.mjs [module ...]
// Run it after a module adds or changes tools; brain-unit.mjs then flags any capability whose tool or parameter vanished.
import fs from "node:fs";
import path from "node:path";
import { loadBrainLib, nodeBackend, ROOT } from "./lib/brain-node.mjs";

const B = await loadBrainLib();
const be = nodeBackend(B);
const mods = JSON.parse(fs.readFileSync(path.join(ROOT, "modules", "modules.json"), "utf8")).modules.filter((m) => m.mcp_bat);
const want = process.argv.slice(2);
for (const m of mods.filter((m) => !want.length || want.includes(m.id))) {
  try {
    const tools = (await be.listTools(m.id)).map((t) => ({ name: t.name, description: (t.description ?? "").trim(), inputSchema: t.inputSchema ?? {} }));
    const file = path.join(ROOT, "registry", "mcp", `${m.id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ module: m.id, generated_by: "app/scripts/registry-snapshot.mjs (tools/list of the module's own MCP server)", tools }, null, 1) + "\n");
    console.log(`${m.id}: ${tools.length} tools`);
  } catch (e) {
    console.log(`${m.id}: FAILED ${String(e).slice(0, 120)}`);
  }
}
be.stopAll();
process.exit(0);
