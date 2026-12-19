import type { Registry, Skill } from "./types";

/** SKILL.md = tiny frontmatter (flat `key: value`, lists as [a, b] or JSON) + markdown body (agentskills-style). */
export function parseSkill(path: string, text: string): Skill | { error: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.trim());
  if (!m) return { error: `${path}: missing frontmatter` };
  const meta: Record<string, unknown> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    meta[kv[1]] = parseValue(kv[2].trim());
  }
  const name = String(meta.name ?? "").trim();
  const description = String(meta.description ?? "").trim();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return { error: `${path}: bad or missing name` };
  if (!description) return { error: `${path}: missing description` };
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? [v] : []);
  const runs = list(meta.runs_on).filter((r): r is "master" | "cloud" | "cli" => r === "master" || r === "cloud" || r === "cli");
  return {
    name,
    description,
    runs_on: runs.length ? runs : ["master"],
    modes: list(meta.modes).length ? list(meta.modes) : ["command"],
    triggers: list(meta.triggers),
    capabilities: list(meta.capabilities),
    body: m[2].trim(),
    path,
  };
}

function parseValue(raw: string): unknown {
  if (raw.startsWith("[") || raw.startsWith("{") || raw.startsWith('"')) {
    try {
      return JSON.parse(raw);
    } catch {
      /* fall through to the lenient list form */
    }
  }
  if (raw.startsWith("[") && raw.endsWith("]")) {
    return raw
      .slice(1, -1)
      .split(",")
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ""))
      .filter(Boolean);
  }
  return raw.replace(/^['"]|['"]$/g, "");
}

/**
 * Deterministic skill choice for the master: the best skill that runs on the master, fits the mode and whose trigger
 * matches the user's words. The (small) model never has to pick one. At most `limit` skills, bodies kept short.
 */
export function pickSkills(reg: Registry, text: string, mode: string, limit = 1): Skill[] {
  const scored: Array<{ s: Skill; score: number }> = [];
  for (const s of reg.skills.values()) {
    if (!s.runs_on.includes("master") || !s.modes.includes(mode) || !s.triggers.length) continue;
    let score = 0;
    for (const t of s.triggers) {
      try {
        if (new RegExp(t, "i").test(text)) score++;
      } catch {
        /* bad pattern: ignore */
      }
    }
    if (score) scored.push({ s, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s);
}

/** Skill bodies appended to the prompt of work handed to a cloud model or CLI agent (`inject_skills`). */
export function skillBlock(reg: Registry, names: string[], runsOn: "cloud" | "cli" | "master"): string {
  const parts: string[] = [];
  for (const n of names) {
    const s = reg.skills.get(n);
    if (s && s.runs_on.includes(runsOn)) parts.push(`### ${s.name}\n${s.body}`);
  }
  return parts.join("\n\n");
}

export function skillIndexLine(s: Skill): string {
  return `- ${s.name}: ${s.description}`;
}
