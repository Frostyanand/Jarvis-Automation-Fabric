import { useEffect, useState } from "react";
import { getPlayingPath, playWavPath, stopPlayback, subscribePlayback } from "../lib/audio";
import type { VoiceClip } from "../state/types";

const BARS = [0.35, 0.72, 0.5, 0.92, 0.64, 0.42, 0.85, 0.58, 0.76, 0.48, 0.88, 0.6, 0.4, 0.7];

function fmtDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function VoiceNote({
  clip,
  onCancel,
  onRetry,
  onRemove,
}: {
  clip: VoiceClip;
  onCancel?: () => void;
  onRetry?: () => void;
  onRemove?: () => void;
}) {
  const [playing, setPlaying] = useState(() => getPlayingPath() === clip.path);

  useEffect(() => {
    return subscribePlayback((p) => setPlaying(p === clip.path));
  }, [clip.path]);

  const togglePlay = () => {
    if (playing) {
      stopPlayback();
    } else {
      void playWavPath(clip.path).catch(() => {});
    }
  };

  return (
    <div className="voice-note" data-status={clip.status}>
      <div className="vn-row">
        <button
          type="button"
          className="vn-play"
          onClick={togglePlay}
          aria-label={playing ? "Pause voice note" : "Play voice note"}
          title={playing ? "Pause" : "Play"}
        >
          {playing ? "❚❚" : "▶"}
        </button>
        <div className={"vn-bars" + (playing ? " playing" : "")} aria-hidden>
          {BARS.map((h, i) => (
            <i key={i} style={{ height: `${Math.round(h * 100)}%` }} />
          ))}
        </div>
        <span className="vn-dur">{fmtDur(clip.durationSec)}</span>
      </div>

      {clip.status === "transcribing" && (
        <div className="vn-meta">
          <span className="vn-status">Transcribing on CPU…</span>
          {onCancel && (
            <button type="button" className="vn-act" onClick={onCancel}>
              Cancel
            </button>
          )}
          {onRemove && (
            <button type="button" className="vn-act muted" onClick={onRemove}>
              Undo
            </button>
          )}
        </div>
      )}

      {(clip.status === "cancelled" || clip.status === "error") && (
        <div className="vn-meta">
          <span className="vn-status err">
            {clip.status === "cancelled" ? "Transcription cancelled" : clip.error || "Transcription failed"}
          </span>
          {onRetry && (
            <button type="button" className="vn-act" onClick={onRetry}>
              Retry
            </button>
          )}
          {onRemove && (
            <button type="button" className="vn-act muted" onClick={onRemove}>
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  );
}
