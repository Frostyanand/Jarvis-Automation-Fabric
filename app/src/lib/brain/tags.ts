/** Capability tags the master writes: <read>target</read> and <call id="x">{json}</call>. Parsed strictly but tolerantly. */

export type CapTag =
  | { kind: "read"; target: string; raw: string }
  | { kind: "call"; id: string; args: unknown; error?: string; raw: string };

const READ_RE = /<read\b[^>]*>\s*([\w.\-]+)\s*<\/read\s*>/i;
const READ_OPEN_RE = /<read\b[^>]*>\s*([\w.\-]+)\s*$/i;
const CALL_RE = /<call\s+id\s*=\s*["']?([\w.\-]+)["']?\s*>([\s\S]*?)<\/call\s*>/i;
const CALL_OPEN_RE = /<call\s+id\s*=\s*["']?([\w.\-]+)["']?\s*>([\s\S]*)$/i;

/** Parse JSON a small model wrote: code fences, smart quotes and trailing commas are forgiven. */
export function parseLooseJson(body: string): { value?: unknown; error?: string } {
  let s = body.trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (!s) return { value: {} };
  const first = s.indexOf("{");
  const last = s.lastIndexOf("}");
  if (first < 0 || last < first) return { error: "no JSON object found" };
  s = s.slice(first, last + 1).replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
  const attempts = [s, s.replace(/,\s*([}\]])/g, "$1")];
  for (const a of attempts) {
    try {
      return { value: JSON.parse(a) };
    } catch {
      /* try the next repair */
    }
  }
  return { error: "invalid JSON" };
}

/** First capability tag in the model's output, or null. */
export function parseCapTag(text: string): CapTag | null {
  const r = READ_RE.exec(text) ?? READ_OPEN_RE.exec(text);
  const c = CALL_RE.exec(text) ?? CALL_OPEN_RE.exec(text);
  const rIdx = r ? r.index : Infinity;
  const cIdx = c ? c.index : Infinity;
  if (!r && !c) return null;
  if (rIdx < cIdx && r) return { kind: "read", target: r[1].toLowerCase(), raw: r[0] };
  if (c) {
    const parsed = parseLooseJson(c[2]);
    return { kind: "call", id: c[1].toLowerCase(), args: parsed.value, error: parsed.error, raw: c[0] };
  }
  return null;
}

/** Remove capability tags (and the text a model wrote after the first one) from visible output. */
export function stripCapTags(text: string): string {
  return text
    .replace(/<call\b[\s\S]*?<\/call\s*>/gi, "")
    .replace(/<call\b[\s\S]*$/i, "")
    .replace(/<read\b[\s\S]*?<\/read\s*>/gi, "")
    .replace(/<read\b[\s\S]*$/i, "")
    .replace(/<\/(?:call|read)\s*>/gi, "")
    .trim();
}

const NAMES = ["research", "call", "read"];

/**
 * Streaming filter that hides tool tags (`<research…>`, `<call…>`, `<read>`) from the visible stream while forwarding
 * everything else. A tag may arrive split across deltas, so anything that might still become one is held back.
 */
export class StreamFilter {
  private held = "";
  private inTag: string | null = null;
  constructor(private emit: (text: string) => void) {}

  push(delta: string) {
    this.held += delta;
    for (;;) {
      if (this.inTag) {
        const close = new RegExp(`</${this.inTag}[^>]*>`, "i").exec(this.held);
        if (!close) return; // swallow until the tag closes
        this.held = this.held.slice(close.index + close[0].length);
        this.inTag = null;
        continue;
      }
      const lt = this.held.indexOf("<");
      if (lt < 0) {
        this.out(this.held);
        this.held = "";
        return;
      }
      this.out(this.held.slice(0, lt));
      this.held = this.held.slice(lt);
      const rest = this.held.slice(1).toLowerCase();
      let decided = false;
      for (const n of NAMES) {
        // stray closing tag: </name ... >
        const closing = "/" + n;
        if (rest.startsWith(closing)) {
          const gt = this.held.indexOf(">");
          if (gt < 0) return;
          this.held = this.held.slice(gt + 1);
          decided = true;
          break;
        }
        if (closing.startsWith(rest) && rest.length < closing.length) return; // could still become </name
        // opening tag: <name followed by whitespace, > or /
        if (rest.startsWith(n)) {
          if (rest.length === n.length) return; // need the next character
          if (/[\s>\/]/.test(rest[n.length])) {
            this.inTag = n;
            decided = true;
            break;
          }
        } else if (n.startsWith(rest) && rest.length < n.length) {
          return; // could still become <name
        }
      }
      if (decided) continue;
      this.out("<");
      this.held = this.held.slice(1);
    }
  }

  flush() {
    if (!this.inTag && this.held) this.out(this.held);
    this.held = "";
    this.inTag = null;
  }

  private out(t: string) {
    if (t) this.emit(t);
  }
}
