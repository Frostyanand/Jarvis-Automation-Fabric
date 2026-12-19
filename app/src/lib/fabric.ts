import { useEffect, useState } from "react";

/** True when running inside the Tauri shell (vs. a plain browser preview). */
export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export interface BootStep {
  id: string;
  label: string;
  port?: number;
  health_path?: string;
  optional?: boolean;
  /** Check health through Core's /v1/services instead of a fixed port. */
  module?: string;
}

export interface ProbeResult {
  ok: boolean;
  status: number;
  body?: string;
}

/** Boot steps come from app/boot.json via the Rust shell. */
export async function getBootSteps(): Promise<BootStep[]> {
  if (!isTauri()) {
    return [
      { id: "core", label: "Jarvis Core broker", port: 11440, health_path: "/health" },
      { id: "memory", label: "Memory subsystem", optional: true },
      { id: "cloud-router", label: "Cloud router", module: "cloud-router" },
    ];
  }
  return invoke<BootStep[]>("boot_steps");
}

/** Ask the shell to launch the fabric (scripts/start.ps1 + boot.json start scripts). */
export async function startFabric(): Promise<string> {
  if (!isTauri()) return "preview";
  return invoke<string>("start_fabric");
}

/** Is a module healthy according to Core's service supervisor? */
export async function moduleHealthy(id: string): Promise<boolean> {
  const r = await probe(11440, "/v1/services");
  if (!r.ok || !r.body) return false;
  try {
    const sv = JSON.parse(r.body);
    const s = (sv.services ?? []).find((x: { module?: string; id?: string }) => x.module === id || x.id === id);
    return !!s && (s.healthy === true || s.status === "running");
  } catch {
    return false;
  }
}

export async function probe(port: number, path = "/health"): Promise<ProbeResult> {
  if (!isTauri()) return { ok: false, status: 0 };
  try {
    return await invoke<ProbeResult>("probe_local", { port, path });
  } catch {
    return { ok: false, status: 0 };
  }
}

// ---------------------------------------------------------------- telemetry

export interface ModuleStatus {
  id: string;
  label: string;
  port: number;
  state: "ready" | "asleep" | "busy" | "offline";
}

export interface Telemetry {
  live: boolean; // true = from Core, false = simulated
  why?: string; // reason telemetry is simulated
  cpu: number; // 0..1, or -1 when Core doesn't report it
  ram: number;
  vram: number;
  vramTotalGb: number;
  ramTotalGb: number;
  gpu: string;
  modules: ModuleStatus[];
}

const BASE_MODULES: ModuleStatus[] = [
  { id: "cloud-router", label: "Cloud Router", port: 11437, state: "ready" },
  { id: "agentic-dev-kit", label: "Agentic Dev Kit", port: 11436, state: "asleep" },
  { id: "audio-engine", label: "Audio Engine", port: 11460, state: "asleep" },
  { id: "cli-bridge", label: "CLI Bridge", port: 11443, state: "asleep" },
];

function simulated(prev?: Telemetry): Telemetry {
  const drift = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v + (Math.random() - 0.5) * 0.06));
  return {
    live: false,
    cpu: drift(prev?.cpu ?? 0.18, 0.05, 0.6),
    ram: drift(prev?.ram ?? 0.46, 0.35, 0.7),
    vram: drift(prev?.vram ?? 0.22, 0.1, 0.5),
    vramTotalGb: 6,
    ramTotalGb: 16,
    gpu: "Simulated · connect Core",
    modules: prev?.modules ?? BASE_MODULES,
  };
}

/**
 * Polls Core (:11440) through the Rust shell. Falls back to a gentle
 * simulation in browser preview or when Core is down.
 */
export function useTelemetry(busyModules: string[] = []): Telemetry {
  const [t, setT] = useState<Telemetry>(() => simulated());
  const busyKey = busyModules.join(",");
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      let next: Telemetry | null = null;
      let why = "browser preview";
      if (isTauri()) {
        try {
          const hw = await probe(11440, "/v1/system/hardware");
          if (!hw.ok || !hw.body) why = `core status ${hw.status}`;
          else {
            const sv = await probe(11440, "/v1/services");
            next = fromCore(JSON.parse(hw.body), sv.ok && sv.body ? JSON.parse(sv.body) : null);
          }
        } catch (e) {
          why = String(e).slice(0, 60);
          next = null;
        }
      }
      if (!alive) return;
      setT((prev) => {
        const base = next ?? { ...simulated(prev), why };
        const busy = new Set(busyKey ? busyKey.split(",") : []);
        return {
          ...base,
          modules: base.modules.map((m) => (busy.has(m.id) ? { ...m, state: "busy" } : m.state === "busy" ? { ...m, state: "ready" } : m)),
        };
      });
    };
    tick();
    const id = setInterval(tick, 2500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [busyKey]);
  return t;
}

// Best-effort mapping of Core's JSON; field names are read defensively.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fromCore(hw: any, sv: any): Telemetry {
  const num = (...xs: unknown[]) => {
    for (const x of xs) if (typeof x === "number" && isFinite(x)) return x;
    return 0;
  };
  const ramTotal = num(hw?.ram?.total_mb, hw?.total_ram_mb, hw?.memory?.total_mb);
  const ramFree = num(hw?.ram?.free_mb, hw?.free_ram_mb, hw?.memory?.free_mb);
  const gpu = (hw?.gpus?.[0] ?? hw?.gpu ?? {}) as Record<string, unknown>;
  const vTotal = num(hw?.total_vram_mb, gpu.vram_total_mb, gpu.memory_total_mb, hw?.vram_total_mb);
  const vFree = num(hw?.effective_free_vram_mb, hw?.free_vram_mb, gpu.vram_free_mb, gpu.memory_free_mb, hw?.vram_free_mb);
  const services: Array<Record<string, unknown>> = Array.isArray(sv?.services) ? sv.services : Array.isArray(sv) ? sv : [];
  const modules = BASE_MODULES.map((m) => {
    const s = services.find((x) => x.id === m.id || x.module === m.id);
    if (!s) return { ...m, state: "offline" as const };
    const port = typeof s.port === "number" && s.port > 0 ? s.port : m.port;
    const busy = num(s.active_requests) > 0 || num(s.active_lease_count) > 0;
    const running = s.running === true || s.healthy === true || s.status === "running" || s.status === "ready";
    return { ...m, port, state: busy ? ("busy" as const) : running ? ("ready" as const) : ("asleep" as const) };
  });
  return {
    live: true,
    cpu: (() => {
      const c = num(hw?.cpu?.load, hw?.cpu_load, hw?.cpu_percent);
      if (!c) return -1;
      return c > 1 ? c / 100 : c;
    })(),
    ram: ramTotal ? 1 - ramFree / ramTotal : 0,
    vram: vTotal ? 1 - vFree / vTotal : 0,
    vramTotalGb: Math.round(vTotal / 1024),
    ramTotalGb: Math.round(ramTotal / 1024),
    gpu: String(hw?.nvidia_gpu_name ?? gpu.name ?? hw?.gpu_name ?? "No NVIDIA GPU"),
    modules,
  };
}
