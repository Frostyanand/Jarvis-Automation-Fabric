import { effectivePermission } from "./registry";
import type { Capability } from "./types";

/**
 * Permission gate: the app, not the model, decides whether a call runs now or needs the user's word.
 *  - safe     runs at once (even after reading untrusted content)
 *  - costly   needs one approval per capability, valid for a while, and none of it counts after untrusted content
 *  - external needs the user's yes every single time
 * Anything read from the web, files or transcripts in the same turn is "tainted": it can never trigger a
 * costly or external action without a fresh yes from the user (prompt-injection hardening).
 */
export interface Pending {
  cap: Capability;
  args: Record<string, unknown>;
  askedAt: number;
}

export type Verdict = { action: "run" } | { action: "ask"; why: string };

export const APPROVAL_TTL_MS = 30 * 60 * 1000;

const YES = /^\s*(?:y|yes|yep|yeah|yup|sure|ok(?:ay)?|go|go ahead|do it|run it|proceed|approve[d]?|confirm(?:ed)?|please do|sounds good|fine)\b[\s!.,]*$/i;
const NO = /^\s*(?:n|no|nope|nah|cancel|stop|abort|don'?t|do not|never ?mind|nvm|skip it|not now|no thanks)\b[\s\S]{0,40}$/i;

export function classifyConfirm(text: string): "yes" | "no" | null {
  const t = text.trim();
  if (!t) return null;
  if (YES.test(t)) return "yes";
  if (NO.test(t)) return "no";
  return null;
}

export class Gate {
  pending: Pending | null = null;
  tainted = false;
  private approved = new Map<string, number>();

  newTurn() {
    this.tainted = false;
  }

  decide(cap: Capability, args: Record<string, unknown>, now = Date.now()): Verdict {
    const perm = effectivePermission(cap, args);
    if (perm === "safe") return { action: "run" };
    if (perm === "external") return { action: "ask", why: "this leaves your machine, changes settings or cannot be undone" };
    const at = this.approved.get(cap.id);
    if (at && now - at < APPROVAL_TTL_MS && !this.tainted) return { action: "run" };
    return { action: "ask", why: this.tainted ? "it follows content read from outside, so I need your say-so" : "it uses time, GPU, quota or disk" };
  }

  approve(cap: Capability, now = Date.now()) {
    this.approved.set(cap.id, now);
  }

  markUntrusted() {
    this.tainted = true;
  }

  clearApprovals() {
    this.approved.clear();
  }
}

/** The line shown to the user while a call waits for approval. Deterministic text, never model-written. */
export function askText(cap: Capability, args: Record<string, unknown>, why: string): string {
  const shown = JSON.stringify(args, (_k, v) => (typeof v === "string" && v.length > 240 ? v.slice(0, 240) + "…" : v), 2);
  return `**Approval needed** to run \`${cap.id}\` (${why}).\n\n${cap.summary}\n\n\`\`\`json\n${shown}\n\`\`\`\nSay **yes** to run it or **no** to cancel.`;
}
