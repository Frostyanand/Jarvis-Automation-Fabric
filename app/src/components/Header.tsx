import { stopPlayback } from "../lib/audio";
import { useStore } from "../state/store";
import { GearIcon, HeartIcon, HexIcon, MoonIcon, SunIcon, VolumeOffIcon, VolumeOnIcon } from "./icons";
import { ModelPill } from "./ModelPill";

export function Header() {
  const { s, dispatch } = useStore();
  const cmd = s.mode === "command";
  const voice = s.settings.voiceReplies;
  const toggleVoice = () => {
    const next = !voice;
    if (!next) stopPlayback();
    dispatch({ t: "settings", patch: { voiceReplies: next } });
  };
  return (
    <header className="hdr" data-tauri-drag-region>
      <div className="hdr-brand" data-tauri-drag-region>
        <span className="hdr-logo" aria-hidden>
          <span />
        </span>
        <span className="hdr-name">{cmd ? "J.A.R.V.I.S" : "jarvis"}</span>
        <span className="hdr-sub">{cmd ? "// command" : `with ${s.settings.companionName}`}</span>
      </div>

      <div className="mode-switch" role="tablist" aria-label="Mode">
        <span className="mode-thumb" data-mode={s.mode} aria-hidden />
        <button role="tab" aria-selected={cmd} className={cmd ? "on" : ""} onClick={() => dispatch({ t: "mode", mode: "command" })}>
          <HexIcon width={16} height={16} /> Command
        </button>
        <button role="tab" aria-selected={!cmd} className={!cmd ? "on" : ""} onClick={() => dispatch({ t: "mode", mode: "companion" })}>
          <HeartIcon width={16} height={16} /> Companion
        </button>
      </div>

      <div className="hdr-actions">
        <ModelPill />
        <button
          className={"icon-btn" + (voice ? " on" : "")}
          title={voice ? "Voice replies on (CPU, 0 MB VRAM)" : "Voice replies off (click to speak replies aloud)"}
          aria-label={voice ? "Disable voice replies" : "Enable voice replies"}
          aria-pressed={voice}
          onClick={toggleVoice}
        >
          {voice ? <VolumeOnIcon /> : <VolumeOffIcon />}
        </button>
        <button
          className="icon-btn"
          title={s.theme === "dark" ? "Light mode" : "Dark mode"}
          aria-label="Toggle light or dark mode"
          onClick={() => dispatch({ t: "theme", theme: s.theme === "dark" ? "light" : "dark" })}
        >
          {s.theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
        <button className="icon-btn" title="Settings" aria-label="Open settings" onClick={() => dispatch({ t: "settingsOpen", v: true })}>
          <GearIcon />
        </button>
      </div>
    </header>
  );
}
