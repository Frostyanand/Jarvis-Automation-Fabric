import { useEffect, useRef, useState } from "react";
import { prefetchMemory } from "../lib/runtime";
import { useStore } from "../state/store";
import { MicIcon, SendIcon, StopIcon } from "./icons";

export function Composer({ placeholder }: { placeholder: string }) {
  const { s, send, stop, dispatch } = useStore();
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const busy = s.busy[s.mode];
  const queued = s.queued[s.mode];

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [text]);

  useEffect(() => {
    ta.current?.focus();
  }, [s.mode]);

  const submit = () => {
    if (!text.trim()) return;
    send(text);
    setText("");
  };

  // Mic is a placeholder until audio-engine is wired.
  const toggleMic = () => {
    const next = !listening;
    setListening(next);
    if (s.mode === "command") dispatch({ t: "cmdPhase", p: next ? "listening" : "idle" });
    setHint(next ? "Voice input isn't connected yet — audio-engine hookup coming soon." : "");
    if (next) setTimeout(() => {
      setListening(false);
      setHint("");
      if (s.mode === "command") dispatch({ t: "cmdPhase", p: "idle" });
    }, 4000);
  };

  return (
    <div className="composer-wrap">
      {queued ? (
        <div className="composer-queued">
          <span>Queued next: {queued}</span>
          <button
            type="button"
            className="composer-queued-x"
            onClick={() => dispatch({ t: "queue", mode: s.mode, text: null })}
            aria-label="Cancel queued message"
            title="Cancel queued message"
          >
            ×
          </button>
        </div>
      ) : (
        hint && <div className="composer-hint">{hint}</div>
      )}
      <form
        className={"composer" + (listening ? " listening" : "")}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <button type="button" className={"c-btn mic" + (listening ? " on" : "")} onClick={toggleMic} aria-label="Voice input" title="Voice input">
          <MicIcon />
          {listening && <span className="mic-ring" aria-hidden />}
        </button>
        <textarea
          ref={ta}
          rows={1}
          value={text}
          placeholder={busy ? "Busy — press Enter to queue next message…" : placeholder}
          onChange={(e) => {
            setText(e.target.value);
            prefetchMemory(s.mode, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label="Message"
        />
        {busy ? (
          <button type="button" className="c-btn send stop" onClick={stop} aria-label="Stop" title="Stop">
            <StopIcon />
          </button>
        ) : (
          <button type="submit" className="c-btn send" disabled={!text.trim()} aria-label="Send" title="Send (Enter)">
            <SendIcon />
          </button>
        )}
      </form>
    </div>
  );
}
