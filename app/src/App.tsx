import { useEffect } from "react";
import { BootScreen } from "./components/BootScreen";
import { Header } from "./components/Header";
import { SettingsPanel } from "./components/SettingsPanel";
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
