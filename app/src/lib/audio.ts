import { isTauri } from "./fabric";
import type { Mode } from "../state/types";

const core = () => import("@tauri-apps/api/core");

interface VoiceConfig {
  fast_daemon: boolean;
  port: number;
  stream_stt: boolean;
  overlap_tts: boolean;
  tts_voice_command?: string;
  tts_voice_companion?: string;
}

const DEFAULT_VOICE_CFG: VoiceConfig = {
  fast_daemon: true,
  port: 11461,
  stream_stt: true,
  overlap_tts: true,
  tts_voice_command: "jarvis_british_male_en",
  tts_voice_companion: "jarvis_warm_en",
};

let voiceCfgCache: VoiceConfig | null = null;
let cachedFastUp: { ok: boolean; at: number } = { ok: false, at: 0 };
let cachedMicDeviceId: string | null = null;
let sharedMicCtx: AudioContext | null = null;

async function getVoiceConfig(): Promise<VoiceConfig> {
  if (voiceCfgCache) return voiceCfgCache;
  if (!isTauri()) return DEFAULT_VOICE_CFG;
  try {
    const { invoke } = await core();
    const cfg = (await invoke("runtime_config")) as { voice?: Partial<VoiceConfig> } | null;
    const v = cfg?.voice ?? {};
    voiceCfgCache = {
      fast_daemon: v.fast_daemon !== false,
      port: Number(v.port) > 0 ? Number(v.port) : 11461,
      stream_stt: v.stream_stt !== false,
      overlap_tts: v.overlap_tts !== false,
      tts_voice_command: v.tts_voice_command ?? "jarvis_british_male_en",
      tts_voice_companion: v.tts_voice_companion ?? "jarvis_warm_en",
    };
  } catch {
    voiceCfgCache = DEFAULT_VOICE_CFG;
  }
  return voiceCfgCache;
}

async function localPost(port: number, path: string, body: unknown, timeoutMs = 60_000): Promise<{ ok: boolean; status: number; body?: string }> {
  const { invoke } = await core();
  const r = (await invoke("local_request", {
    port,
    method: "POST",
    path,
    body: JSON.stringify(body),
    timeoutMs,
  })) as { ok: boolean; status: number; body?: string | null };
  return { ok: r.ok, status: r.status, body: r.body ?? undefined };
}

async function corePost(path: string, body: unknown, timeoutMs = 120_000): Promise<{ ok: boolean; status: number; body?: string }> {
  return localPost(11440, path, body, timeoutMs);
}

async function isFastDaemonReady(force = false): Promise<number | null> {
  if (!isTauri()) return null;
  const vcfg = await getVoiceConfig();
  if (!vcfg.fast_daemon) return null;
  const now = Date.now();
  if (!force && now - cachedFastUp.at < 8_000) {
    return cachedFastUp.ok ? vcfg.port : null;
  }
  try {
    const { invoke } = await core();
    const pr = (await invoke("probe_local", { port: vcfg.port, path: "/health" })) as { ok: boolean };
    cachedFastUp = { ok: !!pr.ok, at: now };
    return pr.ok ? vcfg.port : null;
  } catch {
    cachedFastUp = { ok: false, at: now };
    return null;
  }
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

/** Pre-warm slim CPU voice daemon (or single Core ASR worker fallback, `0 MB VRAM`). */
export function prewarmVoice(): void {
  if (!isTauri()) return;
  const now = Date.now();
  if (now - prewarmAtMs < 30_000) return;
  prewarmAtMs = now;
  void (async () => {
    const fastPort = await isFastDaemonReady(true);
    if (fastPort) {
      await localPost(fastPort, "/prewarm", { wait: false }, 10_000).catch(() => {});
      return;
    }
    await corePost(
      "/modules/audio-engine/api/v1/models/studio%2Ffaster-whisper-small/load",
      { device: "cpu", task_type: "asr" },
      60_000,
    ).catch(() => {});
  })();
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

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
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

async function loadDecodedWav(audioPath: string, wavB64?: string): Promise<AudioBuffer> {
  if (!playCtx || playCtx.state === "closed") playCtx = new AudioContext();
  if (wavB64) {
    return decodeWav(playCtx, base64ToBytes(wavB64));
  }
  const { invoke } = await core();
  const bytes = (await invoke("read_audio_wav", { path: audioPath })) as number[];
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

interface SynthClip {
  audioPath: string;
  durationSec: number;
  wavB64?: string;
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

async function synthChunk(chunk: string, mode: Mode): Promise<SynthClip | null> {
  const vcfg = await getVoiceConfig();
  const voiceId =
    mode === "companion"
      ? (vcfg.tts_voice_companion ?? "jarvis_warm_en")
      : (vcfg.tts_voice_command ?? "jarvis_british_male_en");
  const fastPort = await isFastDaemonReady();
  if (fastPort) {
    const fr = await localPost(
      fastPort,
      "/tts",
      { text: chunk, voice_id: voiceId, speed: 1.06, save_file: true },
      30_000,
    ).catch(() => null);
    if (fr?.ok && fr.body) {
      try {
        const j = JSON.parse(fr.body) as { audio_path?: string; duration_s?: number; wav_b64?: string };
        if (j.audio_path || j.wav_b64) {
          return { audioPath: j.audio_path ?? "", durationSec: Number(j.duration_s ?? 0), wavB64: j.wav_b64 };
        }
      } catch {
        /* fall through to Core */
      }
    }
    cachedFastUp = { ok: false, at: Date.now() };
  }

  const r = await corePost(
    "/modules/audio-engine/api/v1/tts",
    {
      text: chunk,
      voice_id: voiceId,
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
 * Synthesize sentence-by-sentence on CPU Kokoro (`0 MB VRAM`) so the first sentence starts playing immediately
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

  let firstClip: SynthClip | null = null;
  let nextPromise: Promise<SynthClip | null> | null = synthChunk(chunks[0], mode);

  for (let i = 0; i < chunks.length; i++) {
    if (epoch !== playEpoch || !nextPromise) break;
    const cur = await nextPromise;
    if (epoch !== playEpoch || !cur) break;
    if (!firstClip) {
      firstClip = cur;
      onFirstClip?.({ audioPath: cur.audioPath, durationSec: cur.durationSec });
    }
    nextPromise = i + 1 < chunks.length ? synthChunk(chunks[i + 1], mode) : null;
    try {
      const ab = await loadDecodedWav(cur.audioPath, cur.wavB64);
      await playBuffer(ab, cur.audioPath || `mem_chunk_${i}`, epoch);
    } catch {
      break;
    }
  }
  return firstClip ? { audioPath: firstClip.audioPath, durationSec: firstClip.durationSec } : null;
}

export interface StreamingSpeaker {
  push(fullRawText: string): void;
  finish(fullRawText: string): Promise<void>;
  abort(): void;
}

/** Extract complete sentences cleanly as tokens stream from the LLM. */
function popReadySentence(rem: string, chunkCount: number): { chunk: string; rest: string } | null {
  const maxLen = chunkCount === 0 ? 90 : 210;
  let cut = -1;
  for (let i = 0; i < rem.length; i++) {
    const ch = rem[i];
    if (ch === "\n" && i >= 18) {
      cut = i + 1;
      break;
    }
    if ((ch === "." || ch === "!" || ch === "?" || (chunkCount === 0 && (ch === "," || ch === ";"))) && i >= 22) {
      const next = rem[i + 1] ?? "";
      const prev = i > 0 ? rem[i - 1] : "";
      // Skip decimal numbers like `1.5` or list prefixes like `1. `
      if (ch === "." && /\d/.test(prev) && (/\d/.test(next) || i < 4)) continue;
      if (!next || /\s/.test(next)) {
        cut = i + 1;
        break;
      }
    }
  }
  if (cut < 0 && rem.length >= maxLen) {
    const sp = rem.lastIndexOf(" ", maxLen);
    if (sp >= 24) cut = sp + 1;
  }
  if (cut < 0) return null;
  const piece = rem.slice(0, cut).trim();
  const rest = rem.slice(cut).trimStart();
  if (!piece) return { chunk: "", rest };
  return { chunk: piece, rest };
}

/**
 * Overlapped streaming speaker: triggers first-sentence Kokoro TTS synthesis on the very first
 * completed sentence during LLM streaming instead of waiting for full turn completion.
 */
export function createStreamingSpeaker(
  mode: Mode,
  onFirstClip?: (clip: { audioPath: string; durationSec: number }) => void,
): StreamingSpeaker {
  stopPlayback();
  const epoch = playEpoch;
  let aborted = false;
  let consumedCleanLen = 0;
  let emittedChars = 0;
  let emittedChunks = 0;
  let firstReported = false;
  let playChain: Promise<void> = Promise.resolve();

  const enqueueChunk = (chunkText: string) => {
    const clean = chunkText.trim();
    if (!clean || aborted || epoch !== playEpoch || emittedChunks >= 4 || emittedChars >= 600) return;
    const idx = emittedChunks++;
    emittedChars += clean.length;
    const synthP = synthChunk(clean, mode);
    playChain = playChain.then(async () => {
      if (aborted || epoch !== playEpoch) return;
      const cur = await synthP;
      if (aborted || epoch !== playEpoch || !cur) return;
      if (!firstReported && cur.audioPath) {
        firstReported = true;
        onFirstClip?.({ audioPath: cur.audioPath, durationSec: cur.durationSec });
      }
      try {
        const ab = await loadDecodedWav(cur.audioPath, cur.wavB64);
        if (aborted || epoch !== playEpoch) return;
        await playBuffer(ab, cur.audioPath || `stream_tts_${idx}`, epoch);
      } catch {
        /* ignore */
      }
    });
  };

  const pump = (fullRawText: string, flushTail: boolean) => {
    if (aborted || epoch !== playEpoch || emittedChunks >= 4 || emittedChars >= 600) return;
    const clean = stripForSpeech(fullRawText);
    if (clean.length <= consumedCleanLen) return;
    let rem = clean.slice(consumedCleanLen);
    let progressed = 0;
    while (emittedChunks < 4 && emittedChars < 600) {
      const popped = popReadySentence(rem, emittedChunks);
      if (!popped) break;
      progressed += rem.length - popped.rest.length;
      rem = popped.rest;
      if (popped.chunk) enqueueChunk(popped.chunk);
    }
    consumedCleanLen += progressed;
    if (flushTail && rem.trim() && emittedChunks < 4 && emittedChars < 600) {
      consumedCleanLen = clean.length;
      for (const tailChunk of chunkForSpeech(rem)) {
        if (emittedChunks >= 4 || emittedChars >= 600) break;
        enqueueChunk(tailChunk);
      }
    }
  };

  return {
    push(fullRawText: string) {
      pump(fullRawText, false);
    },
    async finish(fullRawText: string) {
      const cfg = await getVoiceConfig();
      if (aborted || epoch !== playEpoch) return;
      if (!cfg.overlap_tts && emittedChunks === 0) {
        await speakText(fullRawText, mode, onFirstClip);
        return;
      }
      pump(fullRawText, true);
      await playChain;
    },
    abort() {
      aborted = true;
      if (epoch === playEpoch) stopPlayback();
    },
  };
}

/** Encode mono float32 sample arrays resampled to 16 kHz PCM16 RIFF WAV. */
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

function sliceFloatChunks(chunks: Float32Array[], startSample: number, endSample: number): Float32Array[] {
  const out: Float32Array[] = [];
  let cursor = 0;
  for (const c of chunks) {
    const next = cursor + c.length;
    if (next > startSample && cursor < endSample) {
      const a = Math.max(0, startSample - cursor);
      const b = Math.min(c.length, endSample - cursor);
      if (b > a) out.push(c.subarray(a, b));
    }
    cursor = next;
    if (cursor >= endSample) break;
  }
  return out;
}

export interface MicStopResult {
  wavBytes: Uint8Array;
  wavTailBytes: Uint8Array | null;
  committedPromise: Promise<string>;
  durationSec: number;
}

/**
 * Low-latency microphone capture in WebView2:
 * - Reuses shared AudioContext + caches working mic deviceId for zero repeat probe lag
 * - Streams 3-5.5s speech slices to `voice_daemon` while you speak so stop only decodes the tail
 */
export class MicRecorder {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private proc: ScriptProcessorNode | null = null;
  private gain: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private totalSamples = 0;
  private committedSamples = 0;
  private sampleRate = 48000;
  private aborted = false;
  private chunkTimer: ReturnType<typeof setInterval> | null = null;
  private chunkChain: Promise<string[]> = Promise.resolve([]);
  private onPartial?: (text: string) => void;
  public deviceLabel = "";

  private async openMicStream(): Promise<MediaStream> {
    const md = navigator.mediaDevices;
    if (cachedMicDeviceId) {
      try {
        return await md.getUserMedia({
          audio: {
            deviceId: { ideal: cachedMicDeviceId },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        cachedMicDeviceId = null;
      }
    }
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

  private pumpLiveChunk(forceCheck = false) {
    if (this.aborted || !this.stream) return;
    const sr = Math.max(1, this.sampleRate);
    const pendingSamples = this.totalSamples - this.committedSamples;
    const pendingSec = pendingSamples / sr;
    // Keep <=9s turns intact (1.5-2s decode, zero mid-word slice); split long dictations only on real pauses.
    if (pendingSec < (forceCheck ? 1.5 : 9.0)) return;

    const tailFrames = this.chunks.slice(-3);
    let tailRms = 1;
    let tailLen = 0;
    let tailSq = 0;
    for (const f of tailFrames) {
      tailLen += f.length;
      for (let i = 0; i < f.length; i++) tailSq += f[i] * f[i];
    }
    if (tailLen > 0) tailRms = Math.sqrt(tailSq / tailLen);
    if (!forceCheck && pendingSec < 14.0 && tailRms > 0.008) return;

    const endSample = this.totalSamples;
    const slice = sliceFloatChunks(this.chunks, this.committedSamples, endSample);
    // Avoid hallucinating on pure silence chunks
    let sliceSq = 0;
    let sliceLen = 0;
    for (const s of slice) {
      sliceLen += s.length;
      for (let i = 0; i < s.length; i++) sliceSq += s[i] * s[i];
    }
    this.committedSamples = endSample;
    if (sliceLen === 0 || Math.sqrt(sliceSq / sliceLen) < 0.002) return;

    const wav = encodeWav16k(slice, sr);
    this.chunkChain = this.chunkChain.then(async (parts) => {
      try {
        const fastPort = await isFastDaemonReady();
        if (!fastPort) return parts;
        const txt = await transcribeWavBytes(wav);
        if (!txt) return parts;
        const next = [...parts, txt];
        if (!this.aborted) this.onPartial?.(next.join(" "));
        return next;
      } catch {
        return parts;
      }
    });
  }

  async start(opts?: { onPartial?: (text: string) => void }): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone capture is unavailable in this environment.");
    }
    this.aborted = false;
    this.chunks = [];
    this.totalSamples = 0;
    this.committedSamples = 0;
    this.chunkChain = Promise.resolve([]);
    this.deviceLabel = "";
    this.onPartial = opts?.onPartial;

    prewarmVoice();
    const stream = await this.openMicStream();
    if (this.aborted) {
      for (const tr of stream.getTracks()) tr.stop();
      throw new Error("Recording cancelled");
    }
    this.stream = stream;
    const track = stream.getAudioTracks()[0];
    this.deviceLabel = track?.label ?? "";
    const devId = track?.getSettings?.().deviceId;
    if (devId) cachedMicDeviceId = devId;

    if (!sharedMicCtx || sharedMicCtx.state === "closed") {
      sharedMicCtx = new AudioContext();
    }
    if (sharedMicCtx.state === "suspended") {
      await sharedMicCtx.resume().catch(() => {});
    }
    this.ctx = sharedMicCtx;
    this.sampleRate = this.ctx.sampleRate;
    this.src = this.ctx.createMediaStreamSource(this.stream);
    const inCh = Math.max(1, Math.min(2, this.src.channelCount || 1));
    this.proc = this.ctx.createScriptProcessor(4096, inCh, 1);
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0;
    this.proc.onaudioprocess = (e) => {
      const nCh = e.inputBuffer.numberOfChannels;
      let frame: Float32Array;
      if (nCh <= 1) {
        frame = new Float32Array(e.inputBuffer.getChannelData(0));
      } else {
        const len = e.inputBuffer.length;
        frame = new Float32Array(len);
        for (let c = 0; c < nCh; c++) {
          const data = e.inputBuffer.getChannelData(c);
          for (let i = 0; i < len; i++) frame[i] += data[i] / nCh;
        }
      }
      this.chunks.push(frame);
      this.totalSamples += frame.length;
    };
    this.src.connect(this.proc);
    this.proc.connect(this.gain);
    this.gain.connect(this.ctx.destination);

    const vcfg = await getVoiceConfig();
    if (vcfg.fast_daemon && vcfg.stream_stt) {
      this.chunkTimer = setInterval(() => this.pumpLiveChunk(false), 300);
    }
  }

  async stop(): Promise<MicStopResult> {
    const chunks = this.chunks;
    const sr = this.sampleRate;
    const total = this.totalSamples;
    const committed = this.committedSamples;
    const chain = this.chunkChain;
    this.cleanup();
    if (!chunks.length || total === 0) throw new Error("No microphone audio captured.");

    let sumSq = 0;
    for (const c of chunks) {
      for (let i = 0; i < c.length; i++) sumSq += c[i] * c[i];
    }
    const durSec = total / Math.max(1, sr);
    const rms = total > 0 ? Math.sqrt(sumSq / total) : 0;
    if (durSec < 0.25 || rms < 0.0015) {
      throw new Error("No speech detected — speak closer or hold the mic a bit longer.");
    }

    const wavBytes = encodeWav16k(chunks, sr);
    let wavTailBytes: Uint8Array | null = wavBytes;
    if (committed > 0) {
      const tailSlice = sliceFloatChunks(chunks, committed, total);
      let tailLen = 0;
      let tailSq = 0;
      for (const t of tailSlice) {
        tailLen += t.length;
        for (let i = 0; i < t.length; i++) tailSq += t[i] * t[i];
      }
      if (tailLen / Math.max(1, sr) < 0.15 || (tailLen > 0 && Math.sqrt(tailSq / tailLen) < 0.0015)) {
        wavTailBytes = null;
      } else {
        wavTailBytes = encodeWav16k(tailSlice, sr);
      }
    }

    const committedPromise = chain.then((parts) => parts.join(" ").trim());
    return { wavBytes, wavTailBytes, committedPromise, durationSec: Math.round(durSec * 10) / 10 };
  }

  cancel(): void {
    this.aborted = true;
    this.chunks = [];
    this.totalSamples = 0;
    this.committedSamples = 0;
    this.cleanup();
  }

  private cleanup(): void {
    if (this.chunkTimer) {
      clearInterval(this.chunkTimer);
      this.chunkTimer = null;
    }
    try {
      this.proc?.disconnect();
      this.src?.disconnect();
      this.gain?.disconnect();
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

/** Fast in-memory WAV transcription via slim voice daemon (returns null if fast daemon unavailable). */
export async function transcribeWavBytes(wavBytes: Uint8Array): Promise<string | null> {
  const fastPort = await isFastDaemonReady();
  if (!fastPort) return null;
  const r = await localPost(
    fastPort,
    "/transcribe",
    { wav_b64: bytesToBase64(wavBytes), language: "en", beam_size: 1 },
    60_000,
  ).catch(() => null);
  if (r?.ok && r.body) {
    const j = JSON.parse(r.body) as { text?: string };
    return (j.text ?? "").trim();
  }
  cachedFastUp = { ok: false, at: Date.now() };
  return null;
}

export async function transcribePath(audioPath: string): Promise<string> {
  if (!isTauri()) throw new Error("Voice input requires the Jarvis desktop app.");
  const fastPort = await isFastDaemonReady();
  if (fastPort) {
    const fr = await localPost(
      fastPort,
      "/transcribe",
      { audio_path: audioPath, language: "en", beam_size: 1 },
      60_000,
    ).catch(() => null);
    if (fr?.ok && fr.body) {
      const j = JSON.parse(fr.body) as { text?: string };
      return (j.text ?? "").trim();
    }
    cachedFastUp = { ok: false, at: Date.now() };
  }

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
      120_000,
    );
    if (r.ok && r.body) {
      const j = JSON.parse(r.body) as { text?: string };
      return (j.text ?? "").trim();
    }
    if (r.body) lastErr = `${model_id} (${r.status}): ${r.body.slice(0, 120)}`;
  }
  throw new Error(lastErr);
}
