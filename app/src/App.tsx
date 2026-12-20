import { useEffect } from "react";
import { BootScreen } from "./components/BootScreen";
import { Header } from "./components/Header";
import { SettingsPanel } from "./components/SettingsPanel";
import { isTauri } from "./lib/fabric";
import { CommandView } from "./modes/command/CommandView";
import { CompanionView } from "./modes/companion/CompanionView";
import { useStore } from "./state/store";

export function App() {
  const { s } = useStore();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = s.theme;
    root.dataset.mode = s.mode;
  }, [s.theme, s.mode]);

  // Pause CSS animations & canvas loops whenever Jarvis loses window focus or is hidden (saves iGPU in fullscreen apps).
  useEffect(() => {
    const root = document.documentElement;
    let tauriFocused = true;
    const sync = (focusedOverride?: boolean) => {
      if (typeof focusedOverride === "boolean") tauriFocused = focusedOverride;
      const active = !document.hidden && (isTauri() ? tauriFocused && document.hasFocus() : document.hasFocus());
      root.dataset.paused = active ? "0" : "1";
    };
    const onFocus = () => sync(true);
    const onBlur = () => sync(false);
    const onVis = () => sync();
    sync(document.hasFocus());
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
    let unlistenFocus: (() => void) | null = null;
    if (isTauri()) {
      import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().onFocusChanged(({ payload }) => sync(payload)))
        .then((u) => {
          unlistenFocus = u;
        })
        .catch(() => {});
    }
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVis);
      unlistenFocus?.();
    };
  }, []);

  return (
    <div className="app" data-mode={s.mode} data-theme={s.theme}>
      {!s.booted && <BootScreen />}
      <Header />
      <main className="main" key={s.mode}>
        {s.mode === "command" ? <CommandView /> : <CompanionView />}
      </main>
      {s.settingsOpen && <SettingsPanel />}
    </div>
  );
}
