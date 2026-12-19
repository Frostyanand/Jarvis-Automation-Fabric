import { useEffect, useState } from "react";
import { getBootSteps, isTauri, moduleHealthy, probe, startFabric, type BootStep } from "../lib/fabric";
import { useStore } from "../state/store";

type StepState = "wait" | "ok" | "skip" | "fail";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Short boot sequence: start the fabric, wait for health, then reveal the app. */
export function BootScreen() {
  const { s, dispatch } = useStore();
  const [steps, setSteps] = useState<BootStep[]>([]);
  const [state, setState] = useState<Record<string, StepState>>({});
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await getBootSteps();
      if (!alive) return;
      setSteps(list);
      const tauri = isTauri();
      if (tauri && s.settings.autoStartFabric) startFabric().catch(() => {});
      const deadline = performance.now() + (tauri ? 20_000 : 1_600);
      await Promise.all(
        list.map(async (st, i) => {
          await sleep(220 * i);
          if (!st.port && !st.module) {
            setState((m) => ({ ...m, [st.id]: "skip" }));
            return;
          }
          while (alive && performance.now() < deadline) {
            const ok = st.module ? await moduleHealthy(st.module) : (await probe(st.port!, st.health_path ?? "/health")).ok;
            if (ok) {
              setState((m) => ({ ...m, [st.id]: "ok" }));
              return;
            }
            if (!tauri) break;
            await sleep(600);
          }
          setState((m) => ({ ...m, [st.id]: tauri ? (st.optional ? "skip" : "fail") : "skip" }));
        }),
      );
      if (!alive) return;
      await sleep(450);
      setLeaving(true);
      await sleep(600);
      if (alive) dispatch({ t: "booted" });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = (k: StepState | undefined) =>
    k === "ok" ? "online" : k === "skip" ? (isTauri() ? "not installed" : "preview") : k === "fail" ? "offline" : "starting";

  return (
    <div className={"boot" + (leaving ? " out" : "")} data-mode={s.mode}>
      <div className="boot-orb" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      <div className="boot-title">jarvis</div>
      <ul className="boot-steps">
        {steps.map((st) => (
          <li key={st.id} data-state={state[st.id] ?? "wait"}>
            <i />
            <span>{st.label}</span>
            <em>{label(state[st.id])}</em>
          </li>
        ))}
      </ul>
      <button className="boot-skip" onClick={() => dispatch({ t: "booted" })}>
        continue
      </button>
    </div>
  );
}
