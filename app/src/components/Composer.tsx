import { useEffect, useRef, useState } from "react";
import { MicRecorder, stopPlayback, transcribeAudio } from "../lib/audio";
import { prefetchMemory } from "../lib/runtime";
import { useStore } from "../state/store";
import { MicIcon, SendIcon, StopIcon } from "./icons";

export function Composer({ placeholder }: { placeholder: string }) {
  const { s, send, stop, dispatch } = useStore();
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [hint, setHint] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const recRef = useRef<MicRecorder | null>(null);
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

  const toggleMic = async () => {
    if (transcribing) return;
    if (!listening) {
      stopPlayback();
      const rec = new MicRecorder();
      recRef.current = rec;
      try {
        await rec.start();
        setListening(true);
        if (s.mode === "command") dispatch({ t: "cmdPhase", p: "listening" });
        const dev = rec.deviceLabel ? ` (${rec.deviceLabel.slice(0, 36)})` : "";
        showHint(`Listening${dev}… click the mic again to send`, 0);
      } catch (e) {
        recRef.current = null;
        showHint(`Mic unavailable: ${e instanceof Error ? e.message : String(e)}`, 4500);
      }
      return;
    }

    setListening(false);
    setTranscribing(true);
    if (s.mode === "command") dispatch({ t: "cmdPhase", p: "thinking" });
    showHint("Transcribing on CPU…", 0);
    try {
      const wav = await recRef.current!.stop();
      recRef.current = null;
      const transcript = await transcribeAudio(wav);
      if (transcript) {
        showHint("", 0);
        send(transcript, { speak: true });
      } else {
        if (s.mode === "command" && !busy) dispatch({ t: "cmdPhase", p: "idle" });
        showHint("Didn't catch any speech — try again.", 3000);
      }
    } catch (e) {
      recRef.current = null;
      if (s.mode === "command" && !busy) dispatch({ t: "cmdPhase", p: "idle" });
      showHint(`Voice transcription failed: ${e instanceof Error ? e.message : String(e)}`, 4500);
    } finally {
      setTranscribing(false);
    }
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
