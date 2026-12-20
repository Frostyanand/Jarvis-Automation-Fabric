import { isTauri } from "./fabric";
import type { Mode } from "../state/types";

const core = () => import("@tauri-apps/api/core");

async function corePost(path: string, body: unknown, timeoutMs = 60_000): Promise<{ ok: boolean; status: number; body?: string }> {
  const { invoke } = await core();
  const r = (await invoke("local_request", {
    port: 11440,
    method: "POST",
    path,
    body: JSON.stringify(body),
    timeoutMs,
  })) as { ok: boolean; status: number; body?: string | null };
  return { ok: r.ok, status: r.status, body: r.body ?? undefined };
}

let playCtx: AudioContext | null = null;
let activeSrc: AudioBufferSourceNode | null = null;
let playingPath: string | null = null;
let playEpoch = 0;
let prewarmAtMs = 0;
const listeners = new Set<(path: string | null) => void>();

function notifyPlaying(path: string | null) {
  playingPath = path;
  for (const cb of listeners) cb(path);
}

export function getPlayingPath(): string | null {
  return playingPath;
}

export function subscribePlayback(cb: (path: string | null) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Pre-warm audio-engine and CPU STT/TTS workers while the user speaks (`0 MB VRAM`). */
export function prewarmVoice(): void {
  if (!isTauri()) return;
  const now = Date.now();
  if (now - prewarmAtMs < 60_000) return;
  prewarmAtMs = now;
  void corePost(
    "/modules/audio-engine/api/v1/models/studio%2Ffaster-whisper-small/load",
    { device: "cpu", task_type: "asr" },
    45_000,
  ).catch(() => {});
  void corePost(
    "/modules/audio-engine/api/v1/models/studio%2Fkokoro-int8-en/load",
    { device: "cpu", task_type: "tts" },
    45_000,
  ).catch(() => {});
}

/** Immediately stop any playing TTS/voice clip and cancel any queued spoken chunks. */
export function stopPlayback() {
  playEpoch++;
  if (activeSrc) {
    try {
      activeSrc.onended = null;
      activeSrc.stop();
      activeSrc.disconnect();
    } catch {
      /* ignore */
    }
    activeSrc = null;
  }
  notifyPlaying(null);
}

/** Decode RIFF WAV (`PCM_16`/`24`/`32` or `IEEE_FLOAT` 32-bit as written by soundfile) into an AudioBuffer. */
async function decodeWav(ctx: AudioContext, raw: Uint8Array): Promise<AudioBuffer> {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw.byteLength >= 44 && dv.getUint32(0, false) === 0x52494646 && dv.getUint32(8, false) === 0x57415645) {
    let off = 12;
    let audioFmt = 0;
    let channels = 1;
    let sampleRate = 24000;
    let bits = 16;
    let dataOff = -1;
    let dataLen = 0;
    while (off + 8 <= raw.byteLength) {
      const id = dv.getUint32(off, false);
      const size = dv.getUint32(off + 4, true);
      const next = off + 8 + size + (size & 1);
      if (id === 0x666d7420 && off + 24 <= raw.byteLength) {
        audioFmt = dv.getUint16(off + 8, true);
        channels = Math.max(1, dv.getUint16(off + 10, true));
        sampleRate = Math.max(8000, dv.getUint32(off + 12, true));
        bits = dv.getUint16(off + 22, true);
      } else if (id === 0x64617461) {
        dataOff = off + 8;
        dataLen = Math.min(size, raw.byteLength - dataOff);
        break;
      }
      off = next;
    }
    if (dataOff >= 0 && dataLen > 0 && (audioFmt === 1 || audioFmt === 3)) {
      const bytesPerSample = bits / 8;
      const frames = Math.floor(dataLen / (channels * bytesPerSample));
      if (frames > 0) {
        const ab = ctx.createBuffer(channels, frames, sampleRate);
        for (let ch = 0; ch < channels; ch++) {
          const dst = ab.getChannelData(ch);
          for (let i = 0; i < frames; i++) {
            const p = dataOff + (i * channels + ch) * bytesPerSample;
            if (audioFmt === 3 && bits === 32) {
              dst[i] = dv.getFloat32(p, true);
            } else if (audioFmt === 1 && bits === 16) {
              dst[i] = dv.getInt16(p, true) / 32768;
            } else if (audioFmt === 1 && bits === 32) {
              dst[i] = dv.getInt32(p, true) / 2147483648;
            } else if (audioFmt === 1 && bits === 8) {
              dst[i] = (dv.getUint8(p) - 128) / 128;
            }
          }
        }
        return ab;
      }
    }
  }
  const copy = new ArrayBuffer(raw.byteLength);
  new Uint8Array(copy).set(raw);
  return ctx.decodeAudioData(copy);
}

async function playBuffer(ab: AudioBuffer, labelPath: string, epoch: number): Promise<void> {
  if (epoch !== playEpoch) return;
  if (!playCtx || playCtx.state === "closed") playCtx = new AudioContext();
  if (playCtx.state === "suspended") await playCtx.resume().catch(() => {});
  if (epoch !== playEpoch) return;
  if (activeSrc) {
    try {
      activeSrc.onended = null;
      activeSrc.stop();
      activeSrc.disconnect();
    } catch {
      /* ignore */
    }
    activeSrc = null;
  }
  await new Promise<void>((resolve) => {
    const src = playCtx!.createBufferSource();
    src.buffer = ab;
    src.connect(playCtx!.destination);
    activeSrc = src;
    notifyPlaying(labelPath);
    src.onended = () => {
      if (activeSrc === src) activeSrc = null;
      if (playingPath === labelPath) notifyPlaying(null);
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
      resolve();
    };
    src.start();
  });
}

async function loadDecodedWav(audioPath: string): Promise<AudioBuffer> {
  const { invoke } = await core();
  const bytes = (await invoke("read_audio_wav", { path: audioPath })) as number[];
  if (!playCtx || playCtx.state === "closed") playCtx = new AudioContext();
  return decodeWav(playCtx, new Uint8Array(bytes));
}

/** Play any WAV file inside `workspaces/audio-engine` via WebAudio (supports both PCM16 & 32-bit Float WAV). */
export async function playWavPath(audioPath: string): Promise<void> {
  if (!isTauri() || !audioPath.trim()) return;
  stopPlayback();
  const myEpoch = playEpoch;
  const ab = await loadDecodedWav(audioPath);
  await playBuffer(ab, audioPath, myEpoch);
}

/** Strip markdown, code blocks, links, and citation tags into clean spoken prose. */
export function stripForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\[(?:\d+(?:\s*,\s*\d+)*)\]/g, "")
    .replace(/^\s*(?:Sources?|References?):[\s\S]*$/im, "")
    .replace(/^[#>*-]+\s+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split spoken reply into snappy sentence chunks (~150 chars first for instant audio playback). */
function chunkForSpeech(clean: string): string[] {
  if (!clean) return [];
  const rawSents = clean.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [clean];
  const chunks: string[] = [];
  let total = 0;
  let cur = "";
  for (const raw of rawSents) {
    const s = raw.trim();
    if (!s) continue;
    const limit = chunks.length === 0 ? 150 : 230;
    if (cur && cur.length + 1 + s.length > limit) {
      chunks.push(cur);
      total += cur.length;
      if (total >= 600 || chunks.length >= 4) return chunks;
      cur = s;
    } else {
      cur = cur ? `${cur} ${s}` : s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function synthChunk(chunk: string, mode: Mode): Promise<{ audioPath: string; durationSec: number } | null> {
  const r = await corePost(
    "/modules/audio-engine/api/v1/tts",
    {
      text: chunk,
      voice_id: mode === "companion" ? "jarvis_warm_en" : "jarvis_calm_en",
      model_id: "studio/kokoro-int8-en",
      device: "cpu",
      emotion: "auto",
    },
    60_000,
  );
  if (!r.ok || !r.body) return null;
  try {
    const j = JSON.parse(r.body) as { audio_path?: string; duration_s?: number };
    return j.audio_path ? { audioPath: j.audio_path, durationSec: Number(j.duration_s ?? 0) } : null;
  } catch {
    return null;
  }
}

/**
 * Synthesize sentence-by-sentence on CPU Kokoro (`0 MB VRAM`) so the first sentence starts playing in ~1.5-2.5s
 * while later sentences pre-render behind it.
 */
export async function speakText(
  text: string,
  mode: Mode,
  onFirstClip?: (clip: { audioPath: string; durationSec: number }) => void,
): Promise<{ audioPath: string; durationSec: number } | null> {
  if (!isTauri()) return null;
  const chunks = chunkForSpeech(stripForSpeech(text));
  if (!chunks.length) return null;

  stopPlayback();
  const epoch = playEpoch;

  let firstClip: { audioPath: string; durationSec: number } | null = null;
  let nextPromise: Promise<{ audioPath: string; durationSec: number } | null> | null = synthChunk(chunks[0], mode);

  for (let i = 0; i < chunks.length; i++) {
    if (epoch !== playEpoch || !nextPromise) break;
    const cur = await nextPromise;
    if (epoch !== playEpoch || !cur) break;
    if (!firstClip) {
      firstClip = cur;
      onFirstClip?.(cur);
    }
    // Kick off the next sentence synthesis while decoding and playing the current one.
    nextPromise = i + 1 < chunks.length ? synthChunk(chunks[i + 1], mode) : null;
    try {
      const ab = await loadDecodedWav(cur.audioPath);
      await playBuffer(ab, cur.audioPath, epoch);
    } catch {
      break;
    }
  }
  return firstClip;
}

/** Encode mono float32 samples resampled to 16 kHz PCM16 RIFF WAV. */
function encodeWav16k(chunks: Float32Array[], sourceRate: number): Uint8Array {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const merged = new Float32Array(totalLen);
  let off = 0;
  for (const c of chunks) {
    merged.set(c, off);
    off += c.length;
  }
  const targetRate = 16000;
  const outLen = Math.max(1, Math.round((merged.length * targetRate) / Math.max(1, sourceRate)));
  const resampled = new Float32Array(outLen);
  const ratio = sourceRate / targetRate;
  for (let i = 0; i < outLen; i++) {
    const idx = i * ratio;
    const lo = Math.floor(idx);
    const hi = Math.min(merged.length - 1, lo + 1);
    const frac = idx - lo;
    resampled[i] = merged[lo] * (1 - frac) + merged[hi] * frac;
  }
  const buf = new ArrayBuffer(44 + outLen * 2);
  const dv = new DataView(buf);
  const writeStr = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(pos + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  dv.setUint32(4, 36 + outLen * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, targetRate, true);
  dv.setUint32(28, targetRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, "data");
  dv.setUint32(40, outLen * 2, true);
  for (let i = 0; i < outLen; i++) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    dv.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

/** Captures microphone audio in WebView2 and exports a 16 kHz mono PCM16 WAV buffer on stop. */
export class MicRecorder {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private proc: ScriptProcessorNode | null = null;
  private gain: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleRate = 48000;
  public deviceLabel = "";

  private async openMicStream(): Promise<MediaStream> {
    const md = navigator.mediaDevices;
    const attempts: MediaStreamConstraints[] = [
      { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } },
      { audio: true },
    ];
    let lastErr: unknown = null;
    for (const c of attempts) {
      try {
        return await md.getUserMedia(c);
      } catch (e) {
        lastErr = e;
      }
    }
    if (md.enumerateDevices) {
      const devs = (await md.enumerateDevices().catch(() => []))
        .filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
      const score = (label: string) => {
        const low = label.toLowerCase();
        if (/array|internal|realtek|smart sound/.test(low)) return 0;
        if (/hands-free|headset|bluetooth/.test(low)) return 2;
        return 1;
      };
      devs.sort((a, b) => score(a.label) - score(b.label));
      for (const d of devs) {
        try {
          return await md.getUserMedia({ audio: { deviceId: { exact: d.deviceId } } });
        } catch (e) {
          lastErr = e;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "Could not open any microphone"));
  }

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone capture is unavailable in this environment.");
    }
    this.chunks = [];
    this.deviceLabel = "";
    this.stream = await this.openMicStream();
    prewarmVoice();
    this.deviceLabel = this.stream.getAudioTracks()[0]?.label ?? "";
    this.ctx = new AudioContext();
    this.sampleRate = this.ctx.sampleRate;
    this.src = this.ctx.createMediaStreamSource(this.stream);
    const inCh = Math.max(1, Math.min(2, this.src.channelCount || 1));
    this.proc = this.ctx.createScriptProcessor(4096, inCh, 1);
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0;
    this.proc.onaudioprocess = (e) => {
      const nCh = e.inputBuffer.numberOfChannels;
      if (nCh <= 1) {
        this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        return;
      }
      const len = e.inputBuffer.length;
      const mono = new Float32Array(len);
      for (let c = 0; c < nCh; c++) {
        const data = e.inputBuffer.getChannelData(c);
        for (let i = 0; i < len; i++) mono[i] += data[i] / nCh;
      }
      this.chunks.push(mono);
    };
    this.src.connect(this.proc);
    this.proc.connect(this.gain);
    this.gain.connect(this.ctx.destination);
  }

  async stop(): Promise<{ wavBytes: Uint8Array; durationSec: number }> {
    const chunks = this.chunks;
    const sr = this.sampleRate;
    this.cleanup();
    if (!chunks.length) throw new Error("No microphone audio captured.");
    let total = 0;
    let sumSq = 0;
    for (const c of chunks) {
      total += c.length;
      for (let i = 0; i < c.length; i++) sumSq += c[i] * c[i];
    }
    const durSec = total / Math.max(1, sr);
    const rms = total > 0 ? Math.sqrt(sumSq / total) : 0;
    if (durSec < 0.25 || rms < 0.0015) {
      throw new Error("No speech detected — speak closer or hold the mic a bit longer.");
    }
    return { wavBytes: encodeWav16k(chunks, sr), durationSec: Math.round(durSec * 10) / 10 };
  }

  cancel(): void {
    this.chunks = [];
    this.cleanup();
  }

  private cleanup(): void {
    try {
      this.proc?.disconnect();
      this.src?.disconnect();
      this.gain?.disconnect();
      this.ctx?.close().catch(() => {});
    } catch {
      /* ignore */
    }
    for (const tr of this.stream?.getTracks() ?? []) {
      try {
        tr.stop();
      } catch {
        /* ignore */
      }
    }
    this.proc = null;
    this.src = null;
    this.gain = null;
    this.ctx = null;
    this.stream = null;
  }
}

export async function saveTempWav(wavBytes: Uint8Array): Promise<string> {
  if (!isTauri()) throw new Error("Voice input requires the Jarvis desktop app.");
  const { invoke } = await core();
  return (await invoke("write_temp_wav", { bytes: Array.from(wavBytes) })) as string;
}

export async function transcribePath(audioPath: string): Promise<string> {
  if (!isTauri()) throw new Error("Voice input requires the Jarvis desktop app.");
  let lastErr = "Audio engine could not transcribe on CPU right now.";
  for (const model_id of ["studio/faster-whisper-small", "studio/qwen3-asr-0.6b-int8"]) {
    const r = await corePost(
      "/modules/audio-engine/api/v1/transcribe",
      {
        audio_path: audioPath,
        model_id,
        device: "cpu",
        language: "en",
        use_vad: false,
        beam_size: 1,
        word_timestamps: false,
        export_formats: [],
      },
      45_000,
    );
    if (r.ok && r.body) {
      const j = JSON.parse(r.body) as { text?: string };
      return (j.text ?? "").trim();
    }
    if (r.body) lastErr = `${model_id} (${r.status}): ${r.body.slice(0, 120)}`;
  }
  throw new Error(lastErr);
}
