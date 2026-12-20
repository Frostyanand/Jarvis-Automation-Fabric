import { useEffect, useMemo, useRef, useState } from "react";
import { Composer } from "../../components/Composer";
import { TrashIcon } from "../../components/icons";
import { Markdown } from "../../components/Markdown";
import { VoiceNote } from "../../components/VoiceNote";
import { useTelemetry, type ModuleStatus } from "../../lib/fabric";
import { useStore } from "../../state/store";
import type { CommandPhase, Delegation } from "../../state/types";
import { ACCENTS, CoreVisual } from "./CoreVisual";
import "./command.css";

const PHASE_LABEL: Record<CommandPhase, string> = {
  idle: "STANDBY",
  listening: "LISTENING",
  thinking: "PROCESSING",
  streaming: "TRANSMITTING",
  acting: "DISPATCHING",
};

const fmt = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function CommandView() {
  const { s, dispatch, cancelVoice, retryVoice, removeVoiceMsg } = useStore();
  const st = s.settings;
  const msgs = s.messages.command;
  const list = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const prevLenRef = useRef(msgs.length);
  const acc = ACCENTS[st.commandAccent];

  const running = useMemo(() => {
    const all: Delegation[] = msgs.flatMap((m) => m.delegations ?? []);
    return all.filter((d) => d.status === "running" || d.status === "queued");
  }, [msgs]);
  const recentOps = useMemo(() => msgs.flatMap((m) => m.delegations ?? []).slice(-6).reverse(), [msgs]);
  const tel = useTelemetry([...new Set(running.map((d) => d.module))]);
  const lastMsg = msgs[msgs.length - 1];
  const pulse = lastMsg?.text.length ?? 0;

  const onListScroll = () => {
    const el = list.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const grew = msgs.length > prevLenRef.current;
    prevLenRef.current = msgs.length;
    if (grew && lastMsg?.role === "user") {
      stickRef.current = true;
      el.scrollTop = el.scrollHeight;
      return;
    }
    if (stickRef.current) el.scrollTop = el.scrollHeight;
  }, [msgs.length, lastMsg?.role, lastMsg?.text, lastMsg?.delegations?.length]);

  return (
    <div className="view command-view" style={{ ["--acc" as string]: acc.css, ["--acc2" as string]: acc.css2 }}>
      <section className="stage cmd-stage" aria-label="Jarvis core">
        <div className="cmd-grid" aria-hidden />
        <div className="cmd-core">
          <CoreVisual
            phase={s.commandPhase}
            accent={st.commandAccent}
            density={st.particleDensity}
            pulse={pulse}
            reducedMotion={st.reducedMotion}
            light={s.theme === "light"}
          />
          <Hud phase={s.commandPhase} modules={tel.modules} />
        </div>

        <div className="hud-card hud-tl">
          <div className="hud-title">
            SYSTEM{" "}
            <span className={tel.live ? "live" : "sim"}>
              {tel.live ? "LIVE" : tel.loading ? "LOADING" : "SIM"}
            </span>
          </div>
          {tel.loading ? (
            <>
              <Meter label="CPU" v={-1} />
              <Meter label="RAM" v={-1} />
              <Meter label="VRAM" v={-1} />
            </>
          ) : (
            <>
              {tel.cpu >= 0 && <Meter label="CPU" v={tel.cpu} />}
              <Meter label={`RAM · ${tel.ramTotalGb}G`} v={tel.ram} />
              <Meter label={`VRAM · ${tel.vramTotalGb}G`} v={tel.vram} />
            </>
          )}
          {s.runtime.command.status === "ready" && (
            <div className="hud-model">
              <span>MODEL</span>
              <b>{s.runtime.command.label}</b>
              <em>
                {s.runtime.command.execution_mode === "gpu" ? "FULL GPU" : s.runtime.command.execution_mode?.toUpperCase()} · {s.runtime.command.gpu_pct}% ·{" "}
                {((s.runtime.command.vram_mb ?? 0) / 1024).toFixed(1)} GB
              </em>
            </div>
          )}
          <div className="hud-foot" title={tel.why}>{tel.live ? tel.gpu : tel.loading ? (tel.why ?? "Connecting to Core…") : `Simulated · ${tel.why ?? "preview"}`}</div>
        </div>

        <div className="hud-card hud-tr">
          <div className="hud-title">FABRIC</div>
          {tel.modules.map((m) => (
            <div key={m.id} className="mod-row" data-state={m.state}>
              <i />
              <span>{m.label}</span>
              <em>{m.state === "busy" ? "ACTIVE" : m.state.toUpperCase()}</em>
            </div>
          ))}
          <div className="hud-foot">core · 127.0.0.1:11440</div>
        </div>

        <div className="hud-card hud-bl">
          <div className="hud-title">OPERATIONS</div>
          {recentOps.length === 0 ? (
            <div className="hud-empty">No active operations.</div>
          ) : (
            recentOps.map((d) => <OpRow key={d.id} d={d} />)
          )}
        </div>

        <div className="cmd-phase">
          <span className="cmd-phase-dot" data-phase={s.commandPhase} />
          {PHASE_LABEL[s.commandPhase]}
        </div>
      </section>

      <section className="chat cmd-chat" aria-label="Command log">
        <div className="cmd-chat-head">
          <span className="cmd-chat-title">COMMAND LOG</span>
          <span className="cmd-chat-meta">MASTER AGENT · v0.1</span>
          {msgs.length > 0 && (
            <button className="icon-btn sm" title="Clear log" aria-label="Clear log" onClick={() => dispatch({ t: "clear", mode: "command" })}>
              <TrashIcon width={16} height={16} />
            </button>
          )}
        </div>
        <div className="cmd-messages" ref={list} onScroll={onListScroll}>
          {msgs.length === 0 && <CommandEmpty />}
          {msgs.map((m) => (
            <div key={m.id} className={`cmd-msg ${m.role}`}>
              <div className="cmd-msg-meta">
                <span>{m.role === "user" ? "YOU" : "JARVIS"}</span>
                <time>{fmt(m.at)}</time>
              </div>
              {m.delegations && m.delegations.length > 0 && (
                <div className="cmd-delegs">
                  {m.delegations.map((d) => (
                    <OpRow key={d.id} d={d} big />
                  ))}
                </div>
              )}
              {m.reasoning && (
                <details className="cmd-reasoning" open={m.pending && !m.text}>
                  <summary>REASONING · {m.reasoning.length.toLocaleString()} chars</summary>
                  <div>{m.reasoning}</div>
                </details>
              )}
              <div className="cmd-msg-body">
                {m.audio && (
                  <VoiceNote
                    clip={m.audio}
                    onCancel={() => cancelVoice("command", m.id)}
                    onRetry={() => retryVoice("command", m.id)}
                    onRemove={() => removeVoiceMsg("command", m.id)}
                  />
                )}
                {m.text ? m.role === "assistant" ? <Markdown text={m.text} /> : m.text : m.pending ? <Scramble /> : null}
                {m.pending && m.text && <span className="caret" />}
              </div>
            </div>
          ))}
        </div>
        <Composer placeholder="Issue a directive…" />
      </section>
    </div>
  );
}

function Meter({ label, v }: { label: string; v: number }) {
  const unknown = v < 0;
  const pct = unknown ? 0 : Math.round(Math.max(0, Math.min(1, v)) * 100);
  return (
    <div className="meter">
      <div className="meter-l">
        <span>{label}</span>
        <b>{unknown ? "…" : `${pct}%`}</b>
      </div>
      <div className="meter-bar">
        <i style={{ width: pct + "%" }} />
      </div>
    </div>
  );
}

function OpRow({ d, big }: { d: Delegation; big?: boolean }) {
  return (
    <div className={"op" + (big ? " big" : "")} data-status={d.status}>
      <div className="op-top">
        <span className="op-mod">{d.module}</span>
        <span className="op-title">{d.title}</span>
        <span className="op-st">{d.status === "done" ? "✓ DONE" : d.status === "running" ? Math.round(d.progress * 100) + "%" : d.status.toUpperCase()}</span>
      </div>
      <div className="op-bar">
        <i style={{ width: Math.round(d.progress * 100) + "%" }} />
      </div>
    </div>
  );
}

function CommandEmpty() {
  const { send } = useStore();
  return (
    <div className="cmd-empty">
      <div className="cmd-empty-title">
        Online and ready<span className="caret" />
      </div>
      <p>Tell me what you want done — I can search the web, write and run code, work with audio, transfer files, and remember across sessions.</p>
      <div className="cmd-sugs">
        {["Run a full system diagnostic", "Refactor the auth module and add tests", "Research local TTS models for 6GB VRAM"].map((t) => (
          <button key={t} onClick={() => send(t)}>
            <span>›</span> {t}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Decoding-text effect shown before the first token arrives. */
function Scramble() {
  const [s, set] = useState("");
  useEffect(() => {
    const chars = "▚▞▖▗▘▝01<>/\\#%";
    const id = setInterval(() => {
      set(Array.from({ length: 18 }, () => chars[Math.floor(Math.random() * chars.length)]).join(""));
    }, 70);
    return () => clearInterval(id);
  }, []);
  return <span className="scramble">{s}</span>;
}

/** Rings, ticks and orbiting module satellites around the core. */
function Hud({ phase, modules }: { phase: CommandPhase; modules: ModuleStatus[] }) {
  const step = modules.length > 0 ? 360 / modules.length : 90;
  const sats = modules.map((m, i) => {
    const ang = (-90 + 45 + i * step) * (Math.PI / 180);
    return { ...m, x: 300 + Math.cos(ang) * 238, y: 300 + Math.sin(ang) * 238 };
  });
  return (
    <svg className="hud" viewBox="0 0 600 600" data-phase={phase} aria-hidden>
      <g className="hud-ring r1">
        <circle cx="300" cy="300" r="200" />
        {Array.from({ length: 72 }).map((_, i) => {
          const a = (i * 5 * Math.PI) / 180;
          const long = i % 6 === 0;
          const r1 = long ? 188 : 194;
          return <line key={i} x1={300 + Math.cos(a) * r1} y1={300 + Math.sin(a) * r1} x2={300 + Math.cos(a) * 200} y2={300 + Math.sin(a) * 200} />;
        })}
      </g>
      <g className="hud-ring r2">
        <circle cx="300" cy="300" r="216" strokeDasharray="60 18 8 18" />
      </g>
      <g className="hud-ring r3">
        <path d="M300 74 A226 226 0 0 1 526 300" />
        <path d="M300 526 A226 226 0 0 1 74 300" />
      </g>
      <g className="hud-ring r4">
        <circle cx="300" cy="300" r="166" strokeDasharray="2 10" />
      </g>
      {sats.map((s) => (
        <g key={s.id} className="sat" data-state={s.state}>
          <line className="sat-link" x1="300" y1="300" x2={s.x} y2={s.y} />
          <g transform={`translate(${s.x} ${s.y})`}>
            <rect className="sat-box" x="-9" y="-9" width="18" height="18" transform="rotate(45)" />
            <circle className="sat-dot" r="3.5" />
            <text y={s.y < 300 ? -18 : 28} textAnchor="middle">
              {s.label.toUpperCase()}
            </text>
          </g>
        </g>
      ))}
    </svg>
  );
}
