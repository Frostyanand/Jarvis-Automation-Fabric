import { useEffect, useState } from "react";
import { isTauri } from "../lib/fabric";
import { runtimeConfig } from "../lib/runtime";
import { useStore } from "../state/store";

/** Shows what model this mode runs and where it is: queued, loading, on GPU. */
export function ModelPill() {
  const { s } = useStore();
  const info = s.runtime[s.mode];
  const [short, setShort] = useState<string>("");
  const [, tick] = useState(0);

  useEffect(() => {
    if (!isTauri()) return;
    runtimeConfig().then((c) => setShort(c.modes?.[s.mode]?.short ?? c.modes?.[s.mode]?.label ?? ""));
  }, [s.mode]);

  useEffect(() => {
    if (info.status !== "pending" && info.status !== "loading") return;
    const id = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [info.status]);

  if (!isTauri()) return <span className="model-pill" data-status="none" title="Browser preview uses a mock model">mock model</span>;

  let text = short || "model";
  let detail = "";
  switch (info.status) {
    case "pending": {
      const left = Math.max(0, Math.ceil(((info.pendingUntil ?? 0) - Date.now()) / 1000));
      detail = `loading in ${left}s`;
      break;
    }
    case "loading":
      detail = "loading to GPU…";
      break;
    case "ready":
      detail = [info.gpu_pct != null ? `GPU ${info.gpu_pct}%` : "", info.vram_mb ? `${(info.vram_mb / 1024).toFixed(1)} GB` : "", info.tok_s ? `${info.tok_s} tok/s` : ""]
        .filter(Boolean)
        .join(" · ");
      break;
    case "error":
      detail = "failed";
      break;
    case "unloading":
    case "unloaded":
    case "none":
      detail = "not loaded";
      break;
  }
  const title =
    info.status === "error"
      ? info.error
      : info.status === "ready"
        ? `${info.label ?? text}\n${info.execution_mode ?? ""} · ctx ${info.num_ctx ?? "?"} · loaded in ${info.load_sec?.toFixed(1) ?? "?"}s${info.ttft_ms ? ` · first token ${info.ttft_ms} ms` : ""}`
        : text;
  return (
    <span className="model-pill" data-status={info.status} title={title}>
      <i />
      <b>{text}</b>
      {detail && <span>{detail}</span>}
    </span>
  );
}
