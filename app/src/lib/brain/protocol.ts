import { availableDomains } from "./registry";
import type { Registry } from "./types";

/** Hard limits of one master turn. The protocol (code) enforces them; the model cannot talk its way past them. */
export const LIMITS = {
  readsPerTurn: 3,
  callsPerTurn: 2,
  rejectsPerTurn: 2,
};

/**
 * Pathway hint from the user's words: which capability domain probably applies. Deterministic regex rules declared in
 * registry/domains.json, so the small master model starts at the right door instead of guessing from a long list.
 */
export function domainHints(reg: Registry, text: string, limit = 2): string[] {
  const hits: Array<{ id: string; n: number }> = [];
  for (const d of availableDomains(reg)) {
    let n = 0;
    for (const t of d.triggers) {
      try {
        if (new RegExp(t, "i").test(text)) n++;
      } catch {
        /* ignore a bad pattern */
      }
    }
    if (n) hits.push({ id: d.id, n });
  }
  return hits.sort((a, b) => b.n - a.n).slice(0, limit).map((h) => h.id);
}

export function hintBlock(ids: string[]): string {
  if (!ids.length) return "";
  return `[protocol] This request likely needs the ${ids.map((i) => `**${i}**`).join(" or ")} capability domain. Start with <read>${ids[0]}</read> unless you can answer without acting.`;
}
