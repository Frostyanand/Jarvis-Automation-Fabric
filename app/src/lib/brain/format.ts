/** Compact module output for the (8K-context) master: keep what matters, never dump raw JSON blobs. */

function getPath(v: unknown, path: string): unknown {
  let cur: unknown = v;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}
export { getPath };

function prune(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return v.length > 500 ? v.slice(0, 500) + "…" : v;
  if (Array.isArray(v)) {
    const items = v.slice(0, 10).map((x) => prune(x, depth + 1));
    return v.length > 10 ? [...items, `(+${v.length - 10} more)`] : items;
  }
  if (v && typeof v === "object") {
    if (depth > 4) return "…";
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (x === null || x === undefined || x === "" || (Array.isArray(x) && !x.length)) continue;
      if (x && typeof x === "object" && !Array.isArray(x) && !Object.keys(x).length) continue;
      out[k] = prune(x, depth + 1);
    }
    return out;
  }
  return v;
}

export interface OutputSpec {
  pick?: string[];
  /** Keep only these fields of every item of the array at `path` (lists of services, endpoints, models...). */
  rows?: { path: string; fields: string[] };
  max_chars?: number;
}

export function compact(data: unknown, text: string, opts?: OutputSpec): string {
  const max = opts?.max_chars ?? 1800;
  let body: unknown = data;
  if (data !== null && typeof data === "object" && opts?.rows) {
    const arr = getPath(data, opts.rows.path);
    if (Array.isArray(arr)) {
      body = {
        count: arr.length,
        items: arr.slice(0, 12).map((it) => Object.fromEntries(opts.rows!.fields.map((f) => [f, getPath(it, f)]).filter(([, v]) => v !== undefined && v !== null && v !== ""))),
      };
    }
  }
  if (data !== null && typeof data === "object" && !opts?.rows && opts?.pick?.length) {
    if (opts.pick.length === 1) body = getPath(data, opts.pick[0]);
    else {
      const o: Record<string, unknown> = {};
      for (const p of opts.pick) {
        const v = getPath(data, p);
        if (v !== undefined) o[p.split(".").pop()!] = v;
      }
      body = o;
    }
  }
  let s: string;
  if (body !== null && typeof body === "object") s = JSON.stringify(prune(body));
  else s = typeof body === "string" ? body : text;
  s = s.trim();
  return s.length > max ? s.slice(0, max) + "…(truncated)" : s;
}
