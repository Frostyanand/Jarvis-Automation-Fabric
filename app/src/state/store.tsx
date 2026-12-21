import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from "react";
import { mockBackend, type AgentBackend } from "../lib/agent";
import {
  createStreamingSpeaker,
  saveTempWav,
  stopPlayback,
  transcribePath,
  transcribeWavBytes,
  type MicStopResult,
  type StreamingSpeaker,
} from "../lib/audio";
import { isTauri } from "../lib/fabric";
import { ensureMode, onRuntimeStatus, runtimeConfig, tauriBackend, type RuntimeInfo } from "../lib/runtime";
import {
  DEFAULT_SETTINGS,
  type ChatMessage,
  type CommandPhase,
  type CompanionPhase,
  type Delegation,
  type IdleActivity,
  type Mode,
  type Settings,
  type Theme,
} from "./types";

interface State {
  mode: Mode;
  theme: Theme;
  settings: Settings;
  messages: Record<Mode, ChatMessage[]>;
  commandPhase: CommandPhase;
  companionPhase: CompanionPhase;
  idleActivity: IdleActivity;
  busy: Record<Mode, boolean>;
  queued: Record<Mode, string | null>;
  settingsOpen: boolean;
  booted: boolean;
  runtime: Record<Mode, RuntimeInfo>;
}

type Action =
  | { t: "mode"; mode: Mode }
  | { t: "theme"; theme: Theme }
  | { t: "settings"; patch: Partial<Settings> }
  | { t: "push"; mode: Mode; msg: ChatMessage }
  | { t: "patchMsg"; mode: Mode; id: string; patch: Partial<ChatMessage> }
  | { t: "removeMsg"; mode: Mode; id: string }
  | { t: "upsertDelegation"; mode: Mode; id: string; d: Delegation }
  | { t: "clear"; mode: Mode }
  | { t: "cmdPhase"; p: CommandPhase }
  | { t: "compPhase"; p: CompanionPhase }
  | { t: "idle"; a: IdleActivity }
  | { t: "busy"; mode: Mode; v: boolean }
  | { t: "queue"; mode: Mode; text: string | null }
  | { t: "settingsOpen"; v: boolean }
  | { t: "booted" }
  | { t: "runtime"; mode: Mode; info: Partial<RuntimeInfo>; replace?: boolean };

const KEY = "jarvis.ui.v1";
const ACTIVITIES: IdleActivity[] = ["sleeping", "music", "scrolling", "reading"];
export const randomActivity = (not?: IdleActivity): IdleActivity => {
  const pool = ACTIVITIES.filter((a) => a !== not);
  return pool[Math.floor(Math.random() * pool.length)];
};

function load(): State {
  const base: State = {
    mode: "companion",
    theme: window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    settings: DEFAULT_SETTINGS,
    messages: { command: [], companion: [] },
    commandPhase: "idle",
    companionPhase: "idle",
    idleActivity: randomActivity(),
    busy: { command: false, companion: false },
    queued: { command: null, companion: null },
    settingsOpen: false,
    booted: false,
    runtime: { command: { status: "none" }, companion: { status: "none" } },
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    return {
      ...base,
      mode: saved.mode ?? base.mode,
      theme: saved.theme ?? base.theme,
      settings: { ...DEFAULT_SETTINGS, ...(saved.settings ?? {}) },
      messages: {
        command: (saved.messages?.command ?? []).map((m: ChatMessage) => ({
          ...m,
          pending: false,
          audio: m.audio?.status === "transcribing" ? { ...m.audio, status: "cancelled" } : m.audio,
        })),
        companion: (saved.messages?.companion ?? []).map((m: ChatMessage) => ({
          ...m,
          pending: false,
          audio: m.audio?.status === "transcribing" ? { ...m.audio, status: "cancelled" } : m.audio,
        })),
      },
    };
  } catch {
    return base;
  }
}

function reducer(s: State, a: Action): State {
  switch (a.t) {
    case "mode":
      return { ...s, mode: a.mode };
    case "theme":
      return { ...s, theme: a.theme };
    case "settings":
      return { ...s, settings: { ...s.settings, ...a.patch } };
    case "push":
      return { ...s, messages: { ...s.messages, [a.mode]: [...s.messages[a.mode], a.msg] } };
    case "patchMsg":
      return {
        ...s,
        messages: {
          ...s.messages,
          [a.mode]: s.messages[a.mode].map((m) => (m.id === a.id ? { ...m, ...a.patch } : m)),
        },
      };
    case "removeMsg":
      return {
        ...s,
        messages: { ...s.messages, [a.mode]: s.messages[a.mode].filter((m) => m.id !== a.id) },
      };
    case "upsertDelegation":
      return {
        ...s,
        messages: {
          ...s.messages,
          [a.mode]: s.messages[a.mode].map((m) => {
            if (m.id !== a.id) return m;
            const list = m.delegations ?? [];
            const has = list.some((d) => d.id === a.d.id);
            return { ...m, delegations: has ? list.map((d) => (d.id === a.d.id ? a.d : d)) : [...list, a.d] };
          }),
        },
      };
    case "clear":
      return { ...s, messages: { ...s.messages, [a.mode]: [] } };
    case "cmdPhase":
      return { ...s, commandPhase: a.p };
    case "compPhase":
      return { ...s, companionPhase: a.p };
    case "idle":
      return { ...s, idleActivity: a.a };
    case "busy":
      return { ...s, busy: { ...s.busy, [a.mode]: a.v } };
    case "queue":
      return { ...s, queued: { ...s.queued, [a.mode]: a.text } };
    case "settingsOpen":
      return { ...s, settingsOpen: a.v };
    case "booted":
      return { ...s, booted: true };
    case "runtime":
      return {
        ...s,
        runtime: { ...s.runtime, [a.mode]: a.replace ? (a.info as RuntimeInfo) : { ...s.runtime[a.mode], ...a.info } },
      };
  }
}

interface Ctx {
  s: State;
  dispatch: React.Dispatch<Action>;
  send: (text: string, opts?: { speak?: boolean }) => void;
  sendVoice: (clip: MicStopResult) => Promise<void>;
  cancelVoice: (mode: Mode, id: string) => void;
  retryVoice: (mode: Mode, id: string) => void;
  removeVoiceMsg: (mode: Mode, id: string) => void;
  stop: () => void;
}

const StoreCtx = createContext<Ctx | null>(null);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function StoreProvider({ children, backend = isTauri() ? tauriBackend : mockBackend }: { children: React.ReactNode; backend?: AgentBackend }) {
  const [s, dispatch] = useReducer(reducer, undefined, load);
  const stateRef = useRef(s);
  stateRef.current = s;
  const cancelRef = useRef<Record<Mode, (() => void) | null>>({ command: null, companion: null });
  const speakQueueRef = useRef<Record<Mode, boolean>>({ command: false, companion: false });
  const queuedUserIdRef = useRef<Record<Mode, string | undefined>>({ command: undefined, companion: undefined });
  const voiceEpochsRef = useRef<Map<string, number>>(new Map());

  // Persist the durable parts.
  useEffect(() => {
    const t = setTimeout(() => {
      const trim = (l: ChatMessage[]) => l.filter((m) => !m.pending).slice(-200);
      localStorage.setItem(
        KEY,
        JSON.stringify({
          mode: s.mode,
          theme: s.theme,
          settings: s.settings,
          messages: { command: trim(s.messages.command), companion: trim(s.messages.companion) },
        }),
      );
    }, 300);
    return () => clearTimeout(t);
  }, [s.mode, s.theme, s.settings, s.messages]);

  // Companion wanders between idle activities when nothing is going on.
  useEffect(() => {
    if (s.companionPhase !== "idle") return;
    const t = setTimeout(
      () => dispatch({ t: "idle", a: randomActivity(stateRef.current.idleActivity) }),
      45_000 + Math.random() * 45_000,
    );
    return () => clearTimeout(t);
  }, [s.companionPhase, s.idleActivity]);

  // ---- Model runtime: status events + debounced swap on mode change.
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined;
    onRuntimeStatus((st) => {
      const { mode, ...info } = st;
      if (info.status === "ready" || info.status === "loading" || info.status === "error") {
        dispatch({ t: "runtime", mode, info: { ...info, pendingUntil: undefined } });
      } else {
        dispatch({ t: "runtime", mode, info: { status: info.status, pendingUntil: undefined } });
      }
    }).then((u) => (off = u));
    return () => off?.();
  }, []);

  const firstSwap = useRef(true);
  useEffect(() => {
    if (!isTauri() || !s.booted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    (async () => {
      const cfg = await runtimeConfig().catch(() => ({ swap_delay_sec: 5 }));
      if (!alive) return;
      const mode = s.mode;
      const other: Mode = mode === "command" ? "companion" : "command";
      const otherLoaded = ["ready", "loading"].includes(stateRef.current.runtime[other].status);
      const mine = stateRef.current.runtime[mode].status;
      // First load, or nothing resident: load right away. Otherwise wait so a quick flip back costs nothing.
      const delay = firstSwap.current || !otherLoaded ? 0 : (cfg.swap_delay_sec ?? 5) * 1000;
      firstSwap.current = false;
      if (mine === "ready" || mine === "loading") return;
      if (delay > 0) dispatch({ t: "runtime", mode, info: { status: "pending", pendingUntil: Date.now() + delay } });
      timer = setTimeout(() => {
        if (stateRef.current.mode === mode) ensureMode(mode).catch(() => {});
        else dispatch({ t: "runtime", mode, info: { status: "none", pendingUntil: undefined } });
      }, delay);
    })();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      const m = s.mode;
      if (stateRef.current.runtime[m].status === "pending") dispatch({ t: "runtime", mode: m, info: { status: "none", pendingUntil: undefined } });
    };
  }, [s.mode, s.booted]);

  const startTurn = useCallback(
    (mode: Mode, rawText: string, speak = false, existingUserId?: string) => {
      const clean = rawText.trim();
      if (!clean || stateRef.current.busy[mode]) return;
      stateRef.current.busy[mode] = true;
      const shouldSpeak = (toolSpoke: boolean) => !toolSpoke && (speak || stateRef.current.settings.voiceReplies);
      let history: ChatMessage[];
      if (existingUserId) {
        history = stateRef.current.messages[mode].map((m) => (m.id === existingUserId ? { ...m, text: clean } : m));
      } else {
        const user: ChatMessage = { id: uid(), role: "user", text: clean, at: Date.now() };
        dispatch({ t: "push", mode, msg: user });
        history = [...stateRef.current.messages[mode], user];
      }
      dispatch({ t: "busy", mode, v: true });
      const replyId = uid();

      if (mode === "command") {
        dispatch({ t: "cmdPhase", p: "thinking" });
        dispatch({ t: "push", mode, msg: { id: replyId, role: "assistant", text: "", at: Date.now(), pending: true } });
        let buf = "";
        let toolSpoke = false;
        const willSpeak = speak || stateRef.current.settings.voiceReplies;
        let speaker: StreamingSpeaker | null = willSpeak
          ? createStreamingSpeaker("command", (res) => {
              dispatch({
                t: "patchMsg",
                mode,
                id: replyId,
                patch: { audio: { path: res.audioPath, durationSec: res.durationSec, status: "ready" } },
              });
            })
          : null;
        let actingTimer: ReturnType<typeof setTimeout> | null = null;
        const ctx = { companionName: stateRef.current.settings.companionName, activity: stateRef.current.idleActivity };
        let reasoning = "";
        const h = backend.send(mode, history, (e) => {
          if (e.type === "reasoning") {
            reasoning += e.text;
            dispatch({ t: "patchMsg", mode, id: replyId, patch: { reasoning } });
            if (stateRef.current.commandPhase !== "thinking") dispatch({ t: "cmdPhase", p: "thinking" });
          } else if (e.type === "audio") {
            toolSpoke = true;
            speaker?.abort();
            speaker = null;
            dispatch({
              t: "patchMsg",
              mode,
              id: replyId,
              patch: { audio: { path: e.audioPath, durationSec: e.durationSec ?? 0, status: "ready" } },
            });
          } else if (e.type === "stats") {
            dispatch({ t: "runtime", mode, info: e.tokS ? { tok_s: e.tokS } : { ttft_ms: e.ttftMs } });
          } else if (e.type === "delegation") {
            dispatch({ t: "upsertDelegation", mode, id: replyId, d: e.delegation });
            if (e.delegation.status === "queued") {
              dispatch({ t: "cmdPhase", p: "acting" });
              if (actingTimer) clearTimeout(actingTimer);
              actingTimer = setTimeout(() => {
                if (stateRef.current.commandPhase === "acting")
                  dispatch({ t: "cmdPhase", p: stateRef.current.busy.command ? "streaming" : "idle" });
              }, 1400);
            }
          } else if (e.type === "followup") {
            // Arrives after the turn finished (background deep research): a new assistant message.
            dispatch({ t: "push", mode, msg: { id: uid(), role: "assistant", text: e.text, at: Date.now() } });
          } else if (e.type === "delta") {
            buf += e.text;
            dispatch({ t: "patchMsg", mode, id: replyId, patch: { text: buf } });
            if (!toolSpoke && shouldSpeak(toolSpoke)) speaker?.push(buf);
            if (stateRef.current.commandPhase !== "acting") dispatch({ t: "cmdPhase", p: "streaming" });
          } else if (e.type === "done" || e.type === "error") {
            if (e.type === "error") buf += `\n[error] ${e.message}`;
            dispatch({ t: "patchMsg", mode, id: replyId, patch: { text: buf, pending: false, at: Date.now() } });
            dispatch({ t: "cmdPhase", p: "idle" });
            dispatch({ t: "busy", mode, v: false });
            cancelRef.current.command = null;
            if (e.type === "done" && shouldSpeak(toolSpoke) && buf.trim()) {
              if (!speaker) {
                speaker = createStreamingSpeaker("command", (res) => {
                  dispatch({
                    t: "patchMsg",
                    mode,
                    id: replyId,
                    patch: { audio: { path: res.audioPath, durationSec: res.durationSec, status: "ready" } },
                  });
                });
              }
              void speaker.finish(buf).catch(() => {});
            } else {
              speaker?.abort();
            }
          }
        }, ctx);
        cancelRef.current.command = () => {
          speaker?.abort();
          h.cancel();
          dispatch({ t: "patchMsg", mode, id: replyId, patch: { text: buf + (buf ? " …" : "(stopped)"), pending: false } });
          dispatch({ t: "cmdPhase", p: "idle" });
          dispatch({ t: "busy", mode, v: false });
        };
        return;
      }

      // ---- Companion choreography: notified -> reading -> thinking -> typing -> sent -> idle
      let cancelled = false;
      let buf = "";
      let firstDelta: () => void = () => {};
      let finished: () => void = () => {};
      const gotFirst = new Promise<void>((r) => (firstDelta = r));
      const gotDone = new Promise<void>((r) => (finished = r));
      let sawFirst = false;
      const live = () => stateRef.current.settings.liveTyping;
      let compSpeaker: StreamingSpeaker | null = shouldSpeak(false)
        ? createStreamingSpeaker("companion", (res) => {
            dispatch({
              t: "patchMsg",
              mode,
              id: replyId,
              patch: { audio: { path: res.audioPath, durationSec: res.durationSec, status: "ready" } },
            });
          })
        : null;

      dispatch({ t: "compPhase", p: "notified" });
      const ctx = { companionName: stateRef.current.settings.companionName, activity: stateRef.current.idleActivity };
      const h = backend.send(mode, history, (e) => {
        if (cancelled) return;
        if (e.type === "stats") {
          dispatch({ t: "runtime", mode, info: e.tokS ? { tok_s: e.tokS } : { ttft_ms: e.ttftMs } });
        } else if (e.type === "error") {
          buf = buf || `(she couldn't reply: ${e.message})`;
          compSpeaker?.abort();
          if (!sawFirst) firstDelta();
          finished();
        } else if (e.type === "delta") {
          buf += e.text;
          compSpeaker?.push(buf);
          if (!sawFirst) {
            sawFirst = true;
            firstDelta();
          }
          if (live() && stateRef.current.companionPhase === "typing")
            dispatch({ t: "patchMsg", mode, id: replyId, patch: { text: buf } });
        } else if (e.type === "done") {
          if (!sawFirst) firstDelta();
          finished();
        }
      }, ctx);

      (async () => {
        await sleep(950);
        if (cancelled) return;
        dispatch({ t: "compPhase", p: "reading" });
        await sleep(1300);
        if (cancelled) return;
        if (!sawFirst) dispatch({ t: "compPhase", p: "thinking" });
        await gotFirst;
        if (cancelled) return;
        dispatch({ t: "compPhase", p: "typing" });
        if (live()) dispatch({ t: "push", mode, msg: { id: replyId, role: "assistant", text: buf, at: Date.now(), pending: true } });
        const typingStart = performance.now();
        await gotDone;
        const left = 1500 - (performance.now() - typingStart);
        if (left > 0) await sleep(left);
        if (cancelled) return;
        dispatch({ t: "compPhase", p: "sent" });
        await sleep(450);
        if (live()) dispatch({ t: "patchMsg", mode, id: replyId, patch: { text: buf, pending: false, at: Date.now() } });
        else dispatch({ t: "push", mode, msg: { id: replyId, role: "assistant", text: buf, at: Date.now() } });
        dispatch({ t: "busy", mode, v: false });
        cancelRef.current.companion = null;
        if (shouldSpeak(false) && buf.trim()) {
          if (!compSpeaker) {
            compSpeaker = createStreamingSpeaker("companion", (res) => {
              dispatch({
                t: "patchMsg",
                mode,
                id: replyId,
                patch: { audio: { path: res.audioPath, durationSec: res.durationSec, status: "ready" } },
              });
            });
          }
          void compSpeaker.finish(buf).catch(() => {});
        } else {
          compSpeaker?.abort();
        }
        await sleep(1400);
        if (stateRef.current.companionPhase === "sent") {
          dispatch({ t: "idle", a: randomActivity() });
          dispatch({ t: "compPhase", p: "idle" });
        }
      })();

      cancelRef.current.companion = () => {
        cancelled = true;
        compSpeaker?.abort();
        h.cancel();
        const existing = stateRef.current.messages.companion.find((m) => m.id === replyId);
        if (existing) dispatch({ t: "patchMsg", mode, id: replyId, patch: { pending: false } });
        dispatch({ t: "compPhase", p: "idle" });
        dispatch({ t: "busy", mode, v: false });
      };
    },
    [backend],
  );

  const runVoiceTranscribe = useCallback(
    async (
      mode: Mode,
      id: string,
      path: string,
      durationSec: number,
      liveClip?: { wavTailBytes: Uint8Array | null; committedPromise: Promise<string> },
    ) => {
      const nextEpoch = (voiceEpochsRef.current.get(id) ?? 0) + 1;
      voiceEpochsRef.current.set(id, nextEpoch);
      try {
        let transcript = "";
        if (liveClip) {
          const [committedText, tailText] = await Promise.all([
            liveClip.committedPromise.catch(() => ""),
            liveClip.wavTailBytes ? transcribeWavBytes(liveClip.wavTailBytes).catch(() => null) : Promise.resolve(""),
          ]);
          if (tailText !== null) {
            transcript = [committedText, tailText].filter(Boolean).join(" ").trim();
          }
        }
        if (!transcript) {
          transcript = await transcribePath(path);
        }
        if (voiceEpochsRef.current.get(id) !== nextEpoch) return;
        if (!transcript) {
          dispatch({
            t: "patchMsg",
            mode,
            id,
            patch: { audio: { path, durationSec, status: "error", error: "No speech detected" } },
          });
          return;
        }
        dispatch({
          t: "patchMsg",
          mode,
          id,
          patch: { text: transcript, audio: { path, durationSec, status: "ready" } },
        });
        if (stateRef.current.busy[mode]) {
          speakQueueRef.current[mode] = true;
          queuedUserIdRef.current[mode] = id;
          dispatch({ t: "queue", mode, text: transcript });
        } else {
          startTurn(mode, transcript, true, id);
        }
      } catch (e) {
        if (voiceEpochsRef.current.get(id) !== nextEpoch) return;
        const msg = e instanceof Error ? e.message : String(e);
        dispatch({
          t: "patchMsg",
          mode,
          id,
          patch: { audio: { path, durationSec, status: "error", error: msg.slice(0, 80) } },
        });
      }
    },
    [startTurn],
  );

  const sendVoice = useCallback(
    async (clip: MicStopResult) => {
      const mode = stateRef.current.mode;
      const path = await saveTempWav(clip.wavBytes);
      const id = uid();
      dispatch({
        t: "push",
        mode,
        msg: { id, role: "user", text: "", at: Date.now(), audio: { path, durationSec: clip.durationSec, status: "transcribing" } },
      });
      void runVoiceTranscribe(mode, id, path, clip.durationSec, {
        wavTailBytes: clip.wavTailBytes,
        committedPromise: clip.committedPromise,
      });
    },
    [runVoiceTranscribe],
  );

  const cancelVoice = useCallback((mode: Mode, id: string) => {
    const prev = voiceEpochsRef.current.get(id) ?? 0;
    voiceEpochsRef.current.set(id, prev + 1);
    const cur = stateRef.current.messages[mode].find((m) => m.id === id);
    if (cur?.audio) {
      dispatch({ t: "patchMsg", mode, id, patch: { audio: { ...cur.audio, status: "cancelled" } } });
    }
  }, []);

  const retryVoice = useCallback(
    (mode: Mode, id: string) => {
      const cur = stateRef.current.messages[mode].find((m) => m.id === id);
      if (!cur?.audio) return;
      dispatch({
        t: "patchMsg",
        mode,
        id,
        patch: { audio: { ...cur.audio, status: "transcribing", error: undefined } },
      });
      void runVoiceTranscribe(mode, id, cur.audio.path, cur.audio.durationSec);
    },
    [runVoiceTranscribe],
  );

  const removeVoiceMsg = useCallback((mode: Mode, id: string) => {
    const prev = voiceEpochsRef.current.get(id) ?? 0;
    voiceEpochsRef.current.set(id, prev + 1);
    dispatch({ t: "removeMsg", mode, id });
  }, []);

  const send = useCallback(
    (text: string, opts?: { speak?: boolean }) => {
      const mode = stateRef.current.mode;
      const clean = text.trim();
      if (!clean) return;
      if (stateRef.current.busy[mode]) {
        const prev = stateRef.current.queued[mode];
        if (opts?.speak) speakQueueRef.current[mode] = true;
        queuedUserIdRef.current[mode] = undefined;
        dispatch({ t: "queue", mode, text: prev ? `${prev}\n${clean}` : clean });
        return;
      }
      startTurn(mode, clean, !!opts?.speak);
    },
    [startTurn],
  );

  // Auto-dispatch queued follow-up message as soon as the active turn finishes.
  useEffect(() => {
    for (const m of ["command", "companion"] as const) {
      const nextText = s.queued[m];
      if (!s.busy[m] && nextText) {
        const sp = speakQueueRef.current[m];
        const qUid = queuedUserIdRef.current[m];
        speakQueueRef.current[m] = false;
        queuedUserIdRef.current[m] = undefined;
        dispatch({ t: "queue", mode: m, text: null });
        startTurn(m, nextText, sp, qUid);
      }
    }
  }, [s.busy.command, s.busy.companion, s.queued.command, s.queued.companion, startTurn]);

  const stop = useCallback(() => {
    const mode = stateRef.current.mode;
    speakQueueRef.current[mode] = false;
    queuedUserIdRef.current[mode] = undefined;
    stopPlayback();
    dispatch({ t: "queue", mode, text: null });
    cancelRef.current[mode]?.();
    cancelRef.current[mode] = null;
  }, []);

  const value = useMemo(
    () => ({ s, dispatch, send, sendVoice, cancelVoice, retryVoice, removeVoiceMsg, stop }),
    [s, send, sendVoice, cancelVoice, retryVoice, removeVoiceMsg, stop],
  );
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside StoreProvider");
  return c;
}
