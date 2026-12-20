import type { MemoryHooks, TurnEvent } from "./brain";

/** Response shape from Rust `mem_request` command (mirrors `ProbeResult`). */
export interface MemResponse {
  ok: boolean;
  status: number;
  body: string | null;
}

export type MemTransport = (
  client: "master" | "buddy",
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  timeoutMs?: number,
) => Promise<MemResponse>;

const MASTER_SCOPES = ["dev/*", "ops/*", "agent/*", "master", "user/*", "life"];

const sessionId = (prefix: string) =>
  `${prefix}_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}_${Math.random().toString(36).slice(2, 8)}`;

function parseJson<T = Record<string, unknown>>(res: MemResponse): T | null {
  if (!res.body) return null;
  try {
    return JSON.parse(res.body) as T;
  } catch {
    return null;
  }
}

export interface AppMemory extends MemoryHooks {
  prefetch(mode: string, partialText: string): Promise<void>;
}

/**
 * Memory Fabric adapter plugged into `Brain.setMemory(...)`.
 * - Command mode uses the `master` token against `memory.db` (`master` stream, `/v1/recall`, `/v1/context`).
 * - Companion mode uses the `buddy` token against encrypted `vault.db` (`/v1/buddy/prefetch`, `/v1/buddy/turn-context`,
 *   `buddy` stream, `/v1/feedback`). Degrades gracefully if the service is offline or the vault returns 423 (locked).
 */
export function createAppMemory(transport: MemTransport): AppMemory {
  const streams: Record<string, string> = {};
  const sessions: Record<string, string> = {
    command: sessionId("master"),
    companion: sessionId("buddy"),
  };
  let lastBuddyMentioned: string[] = [];
  let lastBuddyUsed: string[] = [];
  let briefSent = false;

  async function ensureStream(mode: "command" | "companion"): Promise<string | null> {
    if (streams[mode]) return streams[mode];
    const client = mode === "companion" ? "buddy" : "master";
    const payload =
      mode === "companion"
        ? { namespace: "buddy", kind: "chat", external_ref: sessions.companion }
        : { namespace: "master", kind: "master", external_ref: sessions.command };
    const r = await transport(client, "POST", "/v1/streams", payload, 5_000);
    if (!r.ok) return null;
    const j = parseJson<{ stream_id?: string }>(r);
    if (j?.stream_id) {
      streams[mode] = j.stream_id;
      return j.stream_id;
    }
    return null;
  }

  async function recallCommand(query: string): Promise<string> {
    const parts: string[] = [];
    // Include a concise Master brief on the first turn of each desktop app session
    if (!briefSent) {
      briefSent = true;
      const br = await transport("master", "POST", "/v1/context", { intent: "master_brief", budget: 800 }, 5_000);
      if (br.ok) {
        const bj = parseJson<{ packet_text?: string }>(br);
        if (bj?.packet_text?.trim()) parts.push(bj.packet_text.trim());
      }
    }
    if (query.trim()) {
      const r = await transport(
        "master",
        "POST",
        "/v1/recall",
        { query, scopes: MASTER_SCOPES, budget: 1500 },
        5_000,
      );
      if (!r.ok) {
        return parts.length
          ? parts.join("\n\n")
          : "Long-term memory is temporarily unreachable: you only know this conversation.";
      }
      const j = parseJson<{ packet_text?: string }>(r);
      if (j?.packet_text?.trim()) parts.push(j.packet_text.trim());
    }
    return parts.join("\n\n");
  }

  async function recallCompanion(query: string): Promise<string> {
    lastBuddyMentioned = [];
    lastBuddyUsed = [];
    if (!query.trim()) return "";
    const r = await transport(
      "buddy",
      "POST",
      "/v1/buddy/turn-context",
      { text: query, session_id: sessions.companion, budget: 1500 },
      5_000,
    );
    if (r.status === 423) {
      return "Your private memory vault is locked (or not initialized yet): you remember only this conversation right now. Do not invent past memories.";
    }
    if (!r.ok) {
      return "Long-term memory is temporarily unreachable: you remember only this conversation right now.";
    }
    const j = parseJson<{
      packed_text?: string;
      memories?: Array<{ mem_id?: string; usage?: string }>;
    }>(r);
    if (Array.isArray(j?.memories)) {
      lastBuddyMentioned = j.memories
        .filter((m) => m.usage === "MENTION_OK" && m.mem_id)
        .map((m) => String(m.mem_id));
      lastBuddyUsed = j.memories.filter((m) => m.mem_id).map((m) => String(m.mem_id));
    }
    return (j?.packed_text ?? "").trim();
  }

  return {
    async recall(query: string, mode: string): Promise<string> {
      try {
        return mode === "companion" ? await recallCompanion(query) : await recallCommand(query);
      } catch {
        return "Long-term memory is temporarily unreachable: you only know this conversation.";
      }
    },

    async prefetch(mode: string, partialText: string): Promise<void> {
      if (mode !== "companion" || partialText.trim().length < 6) return;
      try {
        await transport(
          "buddy",
          "POST",
          "/v1/buddy/prefetch",
          { session_id: sessions.companion, partial_text: partialText },
          2_500,
        );
      } catch {
        /* prefetch is best-effort */
      }
    },

    async capture(e: TurnEvent): Promise<void> {
      const m: "command" | "companion" = e.mode === "companion" ? "companion" : "command";
      const client = m === "companion" ? "buddy" : "master";
      try {
        const sid = await ensureStream(m);
        if (!sid) return;
        const isCap = e.kind === "capability";
        const isWeb = isCap && (e.capability ?? "").startsWith("research.");
        const role = isCap ? "tool_result" : e.kind;
        const kind = isCap ? "tool_result" : "message";
        const meta = isCap
          ? { tool_name: e.capability ?? "capability", ok: e.ok ?? true, ...(isWeb ? { untrusted: true } : {}) }
          : undefined;
        await transport(
          client,
          "POST",
          "/v1/events",
          {
            stream_id: sid,
            role,
            kind,
            content: e.text,
            ...(meta ? { meta } : {}),
            idem_key: `${sessions[m]}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
          },
          5_000,
        );
        // Feed the buddy tact gate's 3-turn / 24 h cooldown rules after each reply
        if (m === "companion" && e.kind === "assistant" && (lastBuddyMentioned.length || lastBuddyUsed.length)) {
          await transport(
            "buddy",
            "POST",
            "/v1/feedback",
            {
              session_id: sessions.companion,
              mentioned: lastBuddyMentioned,
              used: lastBuddyUsed,
            },
            3_000,
          );
          lastBuddyMentioned = [];
          lastBuddyUsed = [];
        }
      } catch {
        /* capture never blocks the chat */
      }
    },
  };
}
