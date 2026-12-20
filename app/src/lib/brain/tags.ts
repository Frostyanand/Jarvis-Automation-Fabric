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
const BRACKET_TAG_RE = /^research(?:\s+[a-z]+\s*=\s*["']?[a-z]+["']?)*\s*>/i;
const BRACKET_OPEN_CANDIDATES = ["research ", "research>"];
const FAKE_RESULT_PREFIXES = ["research result]", "research started]"];

function couldMatchPrefix(afterBracketLower: string, candidates: string[]): boolean {
  return candidates.some((c) => c.startsWith(afterBracketLower));
}

/** Trim anything generated after the first closed tool tag (`</research>`, `</call>`, `</read>`). */
export function trimAfterClosedToolTag(text: string): string {
  const m = /<([\/])?(research|call|read)\b[\s\S]*?<\/\2[^>]*>/i.exec(text)
    ?? /\[research(?:\s+[a-z]+\s*=\s*["']?[a-z]+["']?)*\s*>[\s\S]*?<\/research[^>]*>/i.exec(text);
  return m ? text.slice(0, m.index + m[0].length) : text;
}

/**
 * Streaming filter that hides tool tags (`<research…>`, `<call…>`, `<read>`) from the visible stream while forwarding
 * everything else. A tag may arrive split across deltas, so anything that might still become one is held back.
 *
 * When `onToolClosed` is provided (live Command stream), closing an opened tool tag immediately halts further emission
 * and notifies the caller so post-tag model hallucinations (e.g. fake `[research result]...`) never reach the UI.
 */
export class StreamFilter {
  private held = "";
  private inTag: string | null = null;
  private halted = false;
  constructor(
    private emit: (text: string) => void,
    private onToolClosed?: (tag: string) => void,
  ) {}

  push(delta: string) {
    if (this.halted) return;
    this.held += delta;
    for (;;) {
      if (this.halted) {
        this.held = "";
        return;
      }
      if (this.inTag) {
        const close = new RegExp(`</${this.inTag}[^>]*>`, "i").exec(this.held);
        if (!close) return; // swallow until the tag closes
        this.held = this.held.slice(close.index + close[0].length);
        const closed = this.inTag;
        this.inTag = null;
        if (this.onToolClosed) {
          this.halted = true;
          this.held = "";
          this.onToolClosed(closed);
          return;
        }
        continue;
      }
      const lt = this.held.indexOf("<");
      const lb = this.held.indexOf("[");
      const bt = this.held.indexOf("`");
      const candidates = [lt, lb, bt].filter((i) => i >= 0);
      const next = candidates.length ? Math.min(...candidates) : -1;
      if (next < 0) {
        this.out(this.held);
        this.held = "";
        return;
      }
      this.out(this.held.slice(0, next));
      this.held = this.held.slice(next);
      const ch = this.held[0];
      const rest = this.held.slice(1).toLowerCase();

      if (ch === "`") {
        // Drop orphan backticks/code fences wrapping a tool tag (e.g. "`\n<call ...>`").
        const m = /^(`+\s*)([\s\S]*)$/.exec(this.held);
        const fence = m ? m[1] : "`";
        const after = m ? m[2] : "";
        const afterLow = after.toLowerCase();
        if (!after) {
          if (fence.length < 16) return;
        } else if (after[0] === "<") {
          const inner = afterLow.slice(1);
          const partialTag = NAMES.some((n) => n.startsWith(inner) || inner.startsWith(n) || ("/" + n).startsWith(inner));
          if (partialTag && !afterLow.startsWith("</")) {
            // Confirm `<tag` + delimiter if complete, else wait for more chars.
            const confirmed = NAMES.some((n) => inner.startsWith(n) && inner.length > n.length && /[\s>\/]/.test(inner[n.length]));
            if (confirmed) {
              this.held = after;
              continue;
            }
            if (after.length < 12) return;
          }
        } else if (afterLow.startsWith("[")) {
          const inner = afterLow.slice(1);
          if (BRACKET_TAG_RE.test(after.slice(1))) {
            this.held = after;
            continue;
          }
          if ((couldMatchPrefix(inner, BRACKET_OPEN_CANDIDATES) || /^research(?:\s+[a-z0-9_="'\-\s]*)$/.test(inner)) && after.length < 80) {
            return;
          }
        }
        this.out(fence);
        this.held = after;
        continue;
      }

      if (ch === "[") {
        // Guard against 9B writing `[research mode="quick">...</research>` or hallucinating `[research result]...`.
        if (BRACKET_TAG_RE.test(this.held.slice(1))) {
          this.inTag = "research";
          continue;
        }
        if (this.onToolClosed && FAKE_RESULT_PREFIXES.some((p) => rest.startsWith(p))) {
          this.halted = true;
          this.held = "";
          this.onToolClosed("fabricated");
          return;
        }
        const waitOpen = couldMatchPrefix(rest, BRACKET_OPEN_CANDIDATES)
          || (this.onToolClosed && couldMatchPrefix(rest, FAKE_RESULT_PREFIXES));
        const hasPartialAttr = /^research(?:\s+[a-z0-9_="'\-\s]*)$/.test(rest);
        if ((waitOpen || hasPartialAttr) && this.held.length < 80) return;
        this.out("[");
        this.held = this.held.slice(1);
        continue;
      }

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
    if (!this.halted && !this.inTag && this.held) this.out(this.held);
    this.held = "";
    this.inTag = null;
  }

  private out(t: string) {
    if (t) this.emit(t);
  }
}
