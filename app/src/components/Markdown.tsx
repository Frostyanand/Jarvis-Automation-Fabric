import { Fragment, type ReactNode } from "react";

/** Minimal, safe markdown: fenced code, headings, lists, **bold**, `code`. No HTML injection. */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>);
    else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const parts = text.split(/```/);
  return (
    <div className="md">
      {parts.map((part, pi) => {
        if (pi % 2 === 1) {
          const nl = part.indexOf("\n");
          const body = nl >= 0 ? part.slice(nl + 1) : part;
          return (
            <pre key={pi}>
              <code>{body.replace(/\n$/, "")}</code>
            </pre>
          );
        }
        const lines = part.split("\n");
        return (
          <Fragment key={pi}>
            {lines.map((ln, li) => {
              const k = `${pi}-${li}`;
              const h = /^(#{1,4})\s+(.*)$/.exec(ln);
              if (h) return <div key={k} className={`md-h md-h${h[1].length}`}>{inline(h[2], k)}</div>;
              const b = /^(\s*)[-*•]\s+(.*)$/.exec(ln);
              if (b) return <div key={k} className="md-li" style={{ paddingLeft: 14 + b[1].length * 6 }}><span className="md-bullet">›</span>{inline(b[2], k)}</div>;
              const n = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(ln);
              if (n) return <div key={k} className="md-li" style={{ paddingLeft: 14 + n[1].length * 6 }}><span className="md-num">{n[2]}.</span>{inline(n[3], k)}</div>;
              if (!ln.trim()) return <div key={k} className="md-gap" />;
              return <div key={k}>{inline(ln, k)}</div>;
            })}
          </Fragment>
        );
      })}
    </div>
  );
}
