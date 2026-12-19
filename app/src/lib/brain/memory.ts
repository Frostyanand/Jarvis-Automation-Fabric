/**
 * Memory seam. The memory module plugs in here: `recall` returns a small, bounded block that is added to the system
 * prompt for the turn; `capture` receives what happened (user turn, assistant answer, capability results) so the
 * module can store it. Until memory is wired both are no-ops, so nothing else in the master changes when it lands.
 */
export interface TurnEvent {
  kind: "user" | "assistant" | "capability";
  mode: string;
  text: string;
  /** capability id when kind === "capability" */
  capability?: string;
  ok?: boolean;
}

export interface MemoryHooks {
  recall(query: string, mode: string): Promise<string>;
  capture(e: TurnEvent): Promise<void>;
}

export const nullMemory: MemoryHooks = {
  async recall() {
    return "";
  },
  async capture() {
    /* memory module not connected yet */
  },
};
