import { useEffect, type ReactNode } from "react";
import { CompanionAvatar } from "../modes/companion/scenes/CozyRoom";
import { PALETTES, SKIN_TONES } from "../modes/companion/palettes";
import { ACCENTS } from "../modes/command/CoreVisual";
import { useStore } from "../state/store";
import type { CommandAccent, Density, HairStyle, Settings, TimeOfDay, Weather } from "../state/types";
import { CloseIcon } from "./icons";

export function SettingsPanel() {
  const { s, dispatch } = useStore();
  const st = s.settings;
  const set = (patch: Partial<Settings>) => dispatch({ t: "settings", patch });
  const close = () => dispatch({ t: "settingsOpen", v: false });

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <aside className="sheet" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="sheet-head">
          <h2>Settings</h2>
          <button className="icon-btn" onClick={close} aria-label="Close settings">
            <CloseIcon />
          </button>
        </div>

        <div className="sheet-body">
          <Section title="Companion" note="How she looks, and the little world she lives in.">
            <Field label="Name">
              <input className="text-in" value={st.companionName} maxLength={24} onChange={(e) => set({ companionName: e.target.value || "Mira" })} />
            </Field>
            <Field label="Style">
              <div className="swatches">
                {Object.entries(PALETTES).map(([k, p]) => (
                  <button key={k} className={"swatch" + (st.palette === k ? " on" : "")} onClick={() => set({ palette: k })} title={p.label}>
                    <CompanionAvatar palette={k} skin={st.skin} size={46} />
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Skin tone">
              <div className="dots">
                {Object.entries(SKIN_TONES).map(([k, t]) => (
                  <button key={k} className={"dot" + (st.skin === k ? " on" : "")} style={{ background: t.skin }} onClick={() => set({ skin: k })} title={t.label} aria-label={t.label} />
                ))}
              </div>
            </Field>
            <Field label="Hair">
              <Seg<HairStyle> value={st.hair} onChange={(hair) => set({ hair })} options={[["long", "Long"], ["bob", "Bob"], ["bun", "Bun"]]} />
            </Field>
            <Field label="Scene">
              <div className="scene-card on">
                <b>Cozy Room</b>
                <span>Bedroom, fairy lights, a sleepy cat.</span>
              </div>
              <div className="scene-card soon">
                <b>Bring your own</b>
                <span>Rive · Live2D · VRM characters, coming later.</span>
              </div>
            </Field>
            <Field label="Time of day">
              <Seg<TimeOfDay>
                value={st.timeOfDay}
                onChange={(timeOfDay) => set({ timeOfDay })}
                options={[["auto", "Auto"], ["morning", "Morning"], ["day", "Day"], ["sunset", "Sunset"], ["night", "Night"]]}
              />
            </Field>
            <Field label="Weather">
              <Seg<Weather> value={st.weather} onChange={(weather) => set({ weather })} options={[["clear", "Clear"], ["rain", "Rain"], ["snow", "Snow"]]} />
            </Field>
            <Toggle label="Show her reply while she types" hint="Off: the message arrives when she taps send, like a real text." value={st.liveTyping} onChange={(liveTyping) => set({ liveTyping })} />
          </Section>

          <Section title="Command" note="The master agent's console.">
            <Field label="Accent">
              <div className="dots">
                {(Object.keys(ACCENTS) as CommandAccent[]).map((k) => (
                  <button
                    key={k}
                    className={"dot" + (st.commandAccent === k ? " on" : "")}
                    style={{ background: `linear-gradient(135deg, ${ACCENTS[k].css}, ${ACCENTS[k].css2})` }}
                    onClick={() => set({ commandAccent: k })}
                    title={k}
                    aria-label={k}
                  />
                ))}
              </div>
            </Field>
            <Field label="Core detail">
              <Seg<Density> value={st.particleDensity} onChange={(particleDensity) => set({ particleDensity })} options={[["low", "Low"], ["medium", "Medium"], ["high", "High"]]} />
            </Field>
          </Section>

          <Section title="General">
            <Toggle label="Speak replies aloud (CPU)" hint="Uses Kokoro INT8 on CPU (0 MB VRAM), so Jarvis stays loaded on GPU." value={st.voiceReplies} onChange={(voiceReplies) => set({ voiceReplies })} />
            <Toggle label="Reduce motion" hint="Keeps reactions, stops ambient loops. Lightest on resources." value={st.reducedMotion} onChange={(reducedMotion) => set({ reducedMotion })} />
            <Toggle label="Start the fabric when Jarvis opens" hint="Runs Core, memory and essential modules on launch." value={st.autoStartFabric} onChange={(autoStartFabric) => set({ autoStartFabric })} />
            <Field label="Core URL">
              <input className="text-in mono" value={st.coreUrl} onChange={(e) => set({ coreUrl: e.target.value })} />
            </Field>
          </Section>
        </div>
      </aside>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="set-sec">
      <h3>{title}</h3>
      {note && <p className="set-note">{note}</p>}
      {children}
    </section>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div>{children}</div>
    </div>
  );
}
function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string]> }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}
function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className="toggle-row" onClick={() => onChange(!value)} role="switch" aria-checked={value}>
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <i className={"switch" + (value ? " on" : "")} />
    </button>
  );
}
