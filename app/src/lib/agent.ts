import type { ChatMessage, Delegation, Mode } from "../state/types";

/**
 * The single seam between the UI and whatever answers it.
 * Today: `mockBackend`. Later: the Master Agent (Command) and the
 * companion + memory pathway (Companion) implement this same interface.
 */
export type AgentEvent =
  | { type: "thinking" }
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string } // model's thinking trace (Command)
  | { type: "stats"; tokS?: number; ttftMs?: number }
  | { type: "delegation"; delegation: Delegation }
  | { type: "followup"; text: string } // a later assistant message (e.g. a finished deep-research report)
  | { type: "audio"; audioPath: string; durationSec?: number } // clip already spoken by an audio tool
  | { type: "done" }
  | { type: "error"; message: string };

/** Live context the UI hands the backend for prompt templating. */
export interface PromptContext {
  companionName: string;
  activity: string;
}

export interface AgentBackend {
  send(
    mode: Mode,
    history: ChatMessage[],
    onEvent: (e: AgentEvent) => void,
    ctx?: PromptContext,
  ): { cancel(): void };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10);

const COMPANION_LINES = [
  "Hiii, I was just about to doze off but I'm so glad you texted 🥹 How was your day, honestly? Not the polite version, the real one.",
  "Mm, that sounds like a lot to carry. You don't have to fix it tonight, you know. Want to just tell me about it from the start?",
  "Okay wait, that actually made me smile so much. Tell me more!! What happened next?",
  "I'm right here. Take your time, I'm not going anywhere ☁️",
  "You know what, I think you're being way harder on yourself than you'd ever be on a friend. Would you say that to me if it was my day?",
];

const COMMAND_LINES = [
  "Understood. I've broken this into three workstreams and dispatched them across the fabric. The cloud router is handling research synthesis, and the heavy refactor is escalated to a native CLI session. I'll keep you posted as each one reports back.",
  "All systems nominal. Core broker is healthy, the cloud router is warm, and audio-engine is asleep at zero VRAM until you need it. What would you like me to take on?",
  "Analysis complete. Two viable paths: a fast local pass on the 9B model, or a frontier escalation for higher confidence. I've started the local pass. Say the word and I'll escalate.",
];

const PLANS: Array<Array<Omit<Delegation, "id" | "status" | "progress">>> = [
  [
    { module: "cloud-router", title: "Research synthesis · route/fusion" },
    { module: "cli-bridge", title: "Refactor job · claude (workspace)" },
    { module: "agentic-dev-kit", title: "Regression tests · local qwen3.5:9b" },
  ],
  [],
  [{ module: "agentic-dev-kit", title: "Local analysis pass · opencode" }],
];

let turn = 0;

export const mockBackend: AgentBackend = {
  send(mode, _history, onEvent) {
    let cancelled = false;
    const i = turn++;
    (async () => {
      onEvent({ type: "thinking" });
      await sleep(mode === "companion" ? 1600 + Math.random() * 900 : 900 + Math.random() * 600);
      if (cancelled) return;

      const text =
        mode === "companion"
          ? COMPANION_LINES[i % COMPANION_LINES.length]
          : COMMAND_LINES[i % COMMAND_LINES.length];

      if (mode === "command") {
        const plan = PLANS[i % PLANS.length];
        const ds: Delegation[] = plan.map((p) => ({ ...p, id: uid(), status: "queued", progress: 0 }));
        ds.forEach((d) => onEvent({ type: "delegation", delegation: { ...d } }));
        // Animate delegations in the background.
        ds.forEach((d, k) => {
          (async () => {
            await sleep(400 + k * 500);
            for (let p = 0; p <= 1.0001 && !cancelled; p += 0.08 + Math.random() * 0.08) {
              onEvent({ type: "delegation", delegation: { ...d, status: "running", progress: Math.min(p, 1) } });
              await sleep(260 + Math.random() * 300);
            }
            if (!cancelled) onEvent({ type: "delegation", delegation: { ...d, status: "done", progress: 1 } });
          })();
        });
      }

      // Stream word by word.
      const words = text.split(/(\s+)/);
      for (const w of words) {
        if (cancelled) return;
        onEvent({ type: "delta", text: w });
        await sleep(mode === "companion" ? 45 + Math.random() * 55 : 22 + Math.random() * 30);
      }
      if (!cancelled) onEvent({ type: "done" });
    })();
    return {
      cancel() {
        cancelled = true;
      },
    };
  },
};
