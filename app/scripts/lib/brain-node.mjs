// Node-side host for the master's capability layer: same registry/protocol code as the app (bundled with esbuild),
// with a real backend (loopback HTTP + MCP stdio) so capability tests exercise the actual modules.
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const ROOT = path.resolve(APP, "..");

export async function loadBrainLib() {
  const out = path.join(os.tmpdir(), `brain-lib-${process.pid}-${Date.now()}.mjs`);
  await build({ entryPoints: [path.join(APP, "src/lib/brain/index.ts")], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
  return import(pathToFileURL(out).href);
}

/** Same file set the Rust `registry_files` command returns. */
export function registryFiles() {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(json|md)$/i.test(e.name)) files.push({ path: path.relative(ROOT, p).replace(/\\/g, "/"), text: fs.readFileSync(p, "utf8") });
    }
  };
  walk(path.join(ROOT, "registry"));
  const mods = path.join(ROOT, "modules");
  files.push({ path: "modules/modules.json", text: fs.readFileSync(path.join(mods, "modules.json"), "utf8") });
  for (const d of fs.readdirSync(mods, { withFileTypes: true })) {
    const f = path.join(mods, d.name, "jarvis_capabilities.json");
    if (d.isDirectory() && fs.existsSync(f)) files.push({ path: `modules/${d.name}/jarvis_capabilities.json`, text: fs.readFileSync(f, "utf8") });
  }
  return files;
}

class McpProc {
  constructor(moduleId) {
    const mods = JSON.parse(fs.readFileSync(path.join(ROOT, "modules", "modules.json"), "utf8")).modules;
    const m = mods.find((x) => x.id === moduleId);
    if (!m?.mcp_bat) throw new Error(`no MCP server for ${moduleId}`);
    const dir = path.join(ROOT, "modules", m.folder);
    this.p = spawn("cmd", ["/C", path.join(dir, m.mcp_bat)], { cwd: dir, stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env: { ...process.env, JARVIS_ROOT: ROOT } });
    this.pending = new Map();
    this.id = 0;
    let buf = "";
    this.p.stdout.setEncoding("utf8");
    this.p.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith("{")) continue;
        try {
          const v = JSON.parse(line);
          if (v.id != null && this.pending.has(v.id)) {
            this.pending.get(v.id)(v);
            this.pending.delete(v.id);
          }
        } catch {
          /* ignore */
        }
      }
    });
    this.p.on("exit", () => {
      for (const f of this.pending.values()) f({ error: { message: "server closed" } });
      this.pending.clear();
    });
  }
  rpc(method, params, ms = 120000) {
    const id = ++this.id;
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.pending.delete(id);
        resolve({ error: { message: `timed out after ${Math.round(ms / 1000)} s` } });
      }, ms);
      this.pending.set(id, (v) => {
        clearTimeout(t);
        resolve(v);
      });
      this.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  async init() {
    const r = await this.rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "jarvis-test", version: "1" } }, 90000);
    if (r.error) throw new Error(r.error.message);
    this.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  }
  stop() {
    try {
      spawn("taskkill", ["/PID", String(this.p.pid), "/T", "/F"], { windowsHide: true });
    } catch {
      /* ignore */
    }
  }
}

/** Real backend: loopback HTTP via fetch, MCP tools via stdio processes (kept warm per module). */
export function nodeBackend(B) {
  const procs = new Map();
  const get = async (mod) => {
    if (!procs.has(mod)) {
      const p = new McpProc(mod);
      procs.set(mod, p.init().then(() => p));
    }
    return procs.get(mod);
  };
  return {
    async http(port, method, p, body, timeoutMs = 30000) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(body ?? {}) : undefined, signal: AbortSignal.timeout(timeoutMs) });
        return { ok: r.ok, status: r.status, body: await r.text() };
      } catch (e) {
        return { ok: false, status: 0, body: String(e) };
      }
    },
    async mcp(module, tool, args, timeoutMs = 120000) {
      let proc;
      try {
        proc = await get(module);
      } catch (e) {
        return { ok: false, data: null, text: "", error: String(e) };
      }
      const r = await proc.rpc("tools/call", { name: tool, arguments: args }, timeoutMs);
      if (r.error) return { ok: false, data: null, text: "", error: r.error.message };
      return B.unwrapMcp(r.result);
    },
    async listTools(module) {
      const proc = await get(module);
      const r = await proc.rpc("tools/list", {}, 120000);
      if (r.error) throw new Error(r.error.message);
      return r.result?.tools ?? [];
    },
    stopAll() {
      for (const p of procs.values()) p.then((x) => x.stop()).catch(() => {});
    },
  };
}
