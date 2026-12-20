import { isTauri } from "./fabric";
import type { Mode } from "../state/types";

const core = () => import("@tauri-apps/api/core");

async function corePost(path: string, body: unknown, timeoutMs = 90_000): Promise<{ ok: boolean; status: number; body?: string }> {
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

let activeAudio: HTMLAudioElement | null = null;
let activeUrl: string | null = null;
let playEpoch = 0;
let lastToolAudioMs = 0;

/** Track explicit `audio.speak` tool playback so the turn doesn't double-speak afterward. */
export function markToolAudio(): void {
  lastToolAudioMs = Date.now();
}

export function spokeFromToolRecently(withinMs = 15_000): boolean {
  return Date.now() - lastToolAudioMs < withinMs;
}

/** Immediately stop any playing TTS audio clip and prevent in-flight speech from auto-playing. */
export function stopPlayback() {
  playEpoch++;
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.src = "";
    } catch {
      /* ignore */
    }
    activeAudio = null;
  }
  if (activeUrl) {
    try {
      URL.revokeObjectURL(activeUrl);
    } catch {
      /* ignore */
    }
    activeUrl = null;
  }
}

/** Play a WAV file located inside `workspaces/audio-engine` via the desktop shell. */
export async function playWavPath(audioPath: string, epoch = ++playEpoch): Promise<void> {
  if (!isTauri() || !audioPath.trim()) return;
  const { invoke } = await core();
  const bytes = (await invoke("read_audio_wav", { path: audioPath })) as number[];
  if (epoch !== playEpoch) return;
  stopPlayback();
  const myEpoch = ++playEpoch;
  const blob = new Blob([new Uint8Array(bytes)], { type: "audio/wav" });
  const url = URL.createObjectURL(blob);
  const el = new Audio(url);
  activeAudio = el;
  activeUrl = url;
  const cleanup = () => {
    if (activeAudio === el) activeAudio = null;
    if (activeUrl === url) activeUrl = null;
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  };
  el.addEventListener("ended", cleanup, { once: true });
  el.addEventListener("error", cleanup, { once: true });
  if (myEpoch !== playEpoch) {
    cleanup();
    return;
  }
  await el.play().catch(cleanup);
}

/** Strip markdown, code blocks, links, and citation tags into clean spoken prose. */
export function stripForSpeech(text: string): string {
  const clean = text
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
  if (clean.length <= 1200) return clean;
  const cut = clean.slice(0, 1200);
  const lastPeriod = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return lastPeriod > 400 ? cut.slice(0, lastPeriod + 1) : cut;
}

/** Synthesize with Kokoro CPU INT8 (`0 MB VRAM`) and play through speakers without offloading Master. */
export async function speakText(text: string, mode: Mode): Promise<void> {
  if (!isTauri()) return;
  const spoken = stripForSpeech(text);
  if (!spoken) return;
  const epoch = ++playEpoch;
  const r = await corePost(
    "/modules/audio-engine/api/v1/tts",
    {
      text: spoken,
      voice_id: mode === "companion" ? "jarvis_warm_en" : "jarvis_calm_en",
      model_id: "studio/kokoro-int8-en",
      device: "cpu",
      emotion: "auto",
    },
    120_000,
  );
  if (!r.ok || !r.body || epoch !== playEpoch) return;
  let audioPath = "";
  try {
    const j = JSON.parse(r.body) as { audio_path?: string };
    audioPath = j.audio_path ?? "";
  } catch {
    return;
  }
  if (audioPath && epoch === playEpoch) await playWavPath(audioPath, epoch);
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
    // Windows default (e.g. sleeping Bluetooth HFP headset) often throws NotReadableError;
    // try every enumerated audioinput device preferring built-in array/laptop mics first.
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

  async stop(): Promise<Uint8Array> {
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
    return encodeWav16k(chunks, sr);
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

/** Save clip into `workspaces/audio-engine/cache/mic` and transcribe on CPU (`0 MB VRAM`). */
export async function transcribeAudio(wavBytes: Uint8Array): Promise<string> {
  if (!isTauri()) throw new Error("Voice input requires the Jarvis desktop app.");
  const { invoke } = await core();
  const audioPath = (await invoke("write_temp_wav", { bytes: Array.from(wavBytes) })) as string;
    for (const model_id of ["studio/faster-whisper-small", "studio/qwen3-asr-0.6b-int8"]) {
      const r = await corePost(
        "/modules/audio-engine/api/v1/transcribe",
        { audio_path: audioPath, model_id, device: "cpu", language: "en", use_vad: false },
        90_000,
      );
      if (r.ok && r.body) {
        const j = JSON.parse(r.body) as { text?: string };
        return (j.text ?? "").trim();
      }
    }
    throw new Error("Audio engine could not transcribe on CPU right now.");
}
