import type { McpResult } from "./types";

/** Turn an MCP `tools/call` result into data: structured content first, then JSON text, then plain text. */
export function unwrapMcp(res: unknown): McpResult {
  const r = (res ?? {}) as { content?: Array<{ type?: string; text?: string }>; structuredContent?: unknown; isError?: boolean };
  const text = (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
  let data: unknown = r.structuredContent ?? null;
  if (data && typeof data === "object" && typeof (data as { result?: unknown }).result === "string") {
    const inner = (data as { result: string }).result;
    try {
      data = JSON.parse(inner);
    } catch {
      data = inner;
    }
  }
  if (data === null || data === undefined) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { ok: !r.isError, data, text, error: r.isError ? text.slice(0, 400) : undefined };
}
