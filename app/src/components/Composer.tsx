import { useEffect, useRef, useState } from "react";
import { MicRecorder, stopPlayback, type MicStopResult } from "../lib/audio";
import { prefetchMemory } from "../lib/runtime";
import { useStore } from "../state/store";
import { MicIcon, SendIcon, StopIcon } from "./icons";

export function Composer({ placeholder }: { placeholder: string }) {
  const { s, send, sendVoice, stop, dispatch } = useStore();
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const recRef = useRef<MicRecorder | null>(null);
  const recStartRef = useRef<Promise<void> | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = s.busy[s.mode];
  const queued = s.queued[s.mode];

  const showHint = (msg: string, ms = 3500) => {
    if (hintTimer.current) clearTimeout(hintTimer.current);
    setHint(msg);
    if (msg && ms > 0) {
      hintTimer.current = setTimeout(() => setHint(""), ms);
    }
  };

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [text]);

  useEffect(() => {
    ta.current?.focus();
  }, [s.mode]);

  useEffect(() => () => {
    recRef.current?.cancel();
    if (hintTimer.current) clearTimeout(hintTimer.current);
  }, []);

  const submit = () => {
    if (!text.trim()) return;
    send(text);
    setText("");
  };

  const cancelListening = () => {
    recRef.current?.cancel();
    recRef.current = null;
    recStartRef.current = null;
    setListening(false);
    if (s.mode === "command" && !busy) dispatch({ t: "cmdPhase", p: "idle" });
    showHint("Recording discarded.", 2000);
  };

  const toggleMic = async () => {
    if (!listening) {
      stopPlayback();
      const rec = new MicRecorder();
      recRef.current = rec;
      // Flip UI synchronously on click so mic activation never lags 300-500 ms.
      setListening(true);
      if (s.mode === "command") dispatch({ t: "cmdPhase", p: "listening" });
      showHint("Listening… click mic to send", 0);

      const startP = rec
        .start({
          onPartial: (partial) => {
            if (recRef.current !== rec) return;
            const snippet = partial.length > 72 ? "…" + partial.slice(-69) : partial;
            showHint(`Listening: "${snippet}"`, 0);
          },
        })
        .then(() => {
          if (recRef.current === rec) {
            const dev = rec.deviceLabel ? ` (${rec.deviceLabel.slice(0, 32)})` : "";
            setHint((prev) => (prev.startsWith('Listening: "') ? prev : `Listening${dev}… click mic to send`));
          }
        });
      recStartRef.current = startP;

      try {
        await startP;
      } catch (e) {
        if (recRef.current === rec) {
          recRef.current = null;
          recStartRef.current = null;
          setListening(false);
          if (s.mode === "command" && !busy) dispatch({ t: "cmdPhase", p: "idle" });
          const msg = e instanceof Error ? e.message : String(e);
          if (msg !== "Recording cancelled") {
            showHint(`Mic unavailable: ${msg}`, 4500);
          }
        }
      }
      return;
    }

    const rec = recRef.current;
    const startP = recStartRef.current;
    recRef.current = null;
    recStartRef.current = null;
    setListening(false);
    if (s.mode === "command" && !busy) dispatch({ t: "cmdPhase", p: "idle" });
    showHint("", 0);
    if (!rec) return;
    try {
      await startP?.catch(() => {});
      const res: MicStopResult = await rec.stop();
      await sendVoice(res);
    } catch (e) {
      showHint(e instanceof Error ? e.message : String(e), 3500);
    }
  };

  return (
    <div className="composer-wrap">
      {listening ? (
        <div className="composer-queued">
          <span>{hint || "Listening… click mic to send"}</span>
          <button
            type="button"
            className="composer-queued-x"
            onClick={cancelListening}
            aria-label="Discard recording"
            title="Discard recording"
          >
            ×
          </button>
        </div>
      ) : queued ? (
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
