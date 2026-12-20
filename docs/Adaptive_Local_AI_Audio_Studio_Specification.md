# Adaptive Local AI Audio Studio

## Research-backed architecture and phased implementation specification

**Research snapshot:** 9 December 2026\
**Target:** Windows 11 x64, Intel i7-13700HX, NVIDIA RTX 4050 6 GB VRAM,
16 GB RAM. Assume only 6--7 GB system RAM is available for model
workloads until runtime telemetry proves otherwise.\
**Foundation:** Fork VoiceStudio-Labs/VoiceStudio, retain its complete
backend and Electron desktop application.\
**Implementer:** Antigravity.\
**Future integration:** Jarvis master brain via MCP/API, deliberately
out of scope until this Audio Studio is independently functional.

------------------------------------------------------------------------

# 0. Executive decision

Build a complete, adaptive, local AI Audio Studio, not a thin wrapper
around ASR/TTS models.

Fork VoiceStudio and preserve its existing standalone product
functionality, including Electron. Extend it with a genuinely headless
backend/CLI mode, stable local APIs, an MCP interface, integration with
the user's existing machine-wide resource broker, real-time
conversation, expressive TTS, voice profiles, meeting transcription,
diarization, telephony, music generation, DSP/post-production, dubbing
and automatic hardware-tier model selection.

The central innovation is the integrated system design: **model
selection + runtime isolation + hardware-aware resource allocation +
streaming + audio production pipelines + quality evaluation + artifact
lineage**.

Do not reinvent proven libraries. Do not blindly copy every repository.
Inspect what VoiceStudio already does, preserve it, and integrate proven
specialist projects only where they add capability.

The Audio Studio must be useful and testable without the future Jarvis
brain. Antigravity acts as the test orchestrator. The future brain is
just another client of stable MCP/API contracts.

## Product outcomes

1.  Text-to-speech with multiple selectable voices.
2.  Streaming TTS with low time-to-first-audio.
3.  Microphone/audio transcription with strong Indian English
    evaluation.
4.  Natural conversational speech with pauses, emphasis, emotion and
    interruption handling.
5.  Reusable voice profiles and consent-aware voice cloning.
6.  Meeting transcription with speaker labels, timestamps and
    uncertainty.
7.  Bounded autonomous phone conversations through a telephony provider.
8.  Music, songs, instrumentals and sound effects as heavyweight jobs.
9.  Long-form narration, audiobook and dubbing workflows.
10. Professional audio processing: denoise, EQ, dynamics, loudness, time
    stretch, mixing, mastering and stem separation.
11. Full standalone Electron app, headless service, CLI, HTTP API and
    MCP.
12. Automatic model/runtime selection for weak, target and high-end
    hardware.
13. Model/version/resource telemetry, benchmarks and reproducible
    artifacts.

## Non-goals

-   Building the master Jarvis LLM/agent.
-   Replacing the existing host resource broker.
-   Training foundation models from scratch.
-   Claiming all models can run concurrently on 6 GB VRAM.
-   Treating a TTS effects chain as professional music mastering.
-   Selecting models based on parameter count or marketing claims alone.

------------------------------------------------------------------------

# 1. Research confidence and mandatory verification

This specification combines repository research, official model
documentation and engineering recommendations. Treat upstream
model/runtime claims as candidates until reproduced on the target
Windows machine.

For every dependency/model, pin: - Repository URL and exact
commit/revision. - Model revision and file hashes where available. -
Code license and weight license separately. - OS/runtime support. -
Required custom code and dependencies. - Download size, measured
RAM/VRAM and latency. - Tested capabilities and known limitations.

A benchmark on an A100/4090 is not a performance prediction for an RTX
4050 laptop. Separate model quality from hardware feasibility.

------------------------------------------------------------------------

# 2. VoiceStudio fork strategy

**Upstream:** https://github.com/VoiceStudio-Labs/VoiceStudio

Fork the repository, add the original as `upstream`, pin a baseline
commit and retain the Electron app and existing backend. Do not
immediately rename or move upstream files. Keep upstream paths to make
merges easier.

Inspect these paths on the pinned commit (confirm they still exist;
paths may change): - `backend/config/models.yaml` -
`backend/services/model_manager.py` -
`backend/services/engine_routing.py` -
`backend/services/model_lifecycle.py` - `backend/core/job_queue.py` -
`backend/core/voice_leases.py` - `backend/core/model_fingerprint.py` -
`backend/services/tts_backend.py` - `backend/services/asr_backend.py` -
`backend/services/chunked_tts.py` -
`backend/services/audio_quality.py` -
`backend/services/speaker_clone.py` -
`backend/services/diarization_local.py` - `backend/mcp_server.py` -
`backend/engines/` - `docs/engine-acceptance.md` -
`docs/audio-quality.md` - `docs/expressive-speech.md` -
`docs/licensing/model-inventory.md`

## Fork rules

1.  Preserve Electron and all working upstream functionality.
2.  Electron must remain an optional client, never a dependency for
    inference.
3.  Keep upstream changes distinguishable from project-specific
    extensions.
4.  Prefer additive adapters/configuration over invasive rewrites.
5.  Document every modified upstream file and why.
6.  Establish a repeatable upstream-sync procedure.
7.  Keep dependency/model license and provenance registers.
8.  Add tests for every extension; retain relevant upstream tests.

## Licensing gate

VoiceStudio was identified as AGPL-3.0-only in the earlier repository
review. Verify the exact selected commit's license and obligations.
Private local modification is not the same as distributing a modified
copy or making a modified service available to others. Obtain legal
advice if distribution or network access by others changes.

Each model, checkpoint, tokenizer, codec, VAE, vocoder, plugin and
dependency has its own terms. An application license does not grant
rights to model weights. Record: - Component/model and exact revision. -
Source URL. - Code license and weight license. - Commercial-use
status. - Attribution/redistribution requirements. - Remote-code
requirements. - Consent/data restrictions. - Verification date.

------------------------------------------------------------------------

# 3. Architecture

## 3.1 Four planes

**Control plane:** FastAPI, CLI, MCP, Electron client, job
submission/status/cancellation, model catalogue, voice profiles,
diagnostics and configuration.

**Data plane:** HTTP file upload/download, WebSocket or equivalent
bidirectional audio streaming, streaming text/audio events and worker
IPC. MCP controls sessions and jobs; it is not the transport for
continuous high-bandwidth microphone audio.

**Execution plane:** isolated ASR/TTS/music/diarization/DSP workers,
sidecar processes and native/CPU inference.

**Resource plane:** the user's existing machine-wide hardware/resource
broker is the authority. Audio Studio requests allocations from it. It
must not run a competing GPU scheduler.

## 3.2 Modules

-   `foundation_adapter`: existing VoiceStudio services and engines.
-   `headless_host`: backend-only startup/shutdown.
-   `cli`: agent-friendly local commands.
-   `api`: versioned HTTP API.
-   `mcp`: tools/resources for external clients.
-   `realtime`: microphone, VAD, ASR streaming, endpointing, TTS
    playback, barge-in.
-   `speech`: TTS, cloning, voice design, narration.
-   `transcription`: batch ASR, diarization, alignment.
-   `telephony`: provider adapters and call sessions.
-   `music`: music/song/SFX generation.
-   `dsp`: processing graph and effects.
-   `dubbing`: translation, voice casting, timing and mix.
-   `artifacts`: lineage/versioning.
-   `evaluation`: benchmark suites and regression.
-   `resource_adapter`: bridge to the existing host broker.

Start as a modular monolith with isolated worker processes. Do not
create many microservices without a demonstrated need.

------------------------------------------------------------------------

# 4. Standalone, headless, CLI, API and MCP

## Desktop mode

-   Preserve Electron and its current workflows.
-   Electron uses the same backend/domain services as CLI/API.
-   UI may start/manage the backend or connect to an existing backend.
-   UI closure must not corrupt jobs/artifacts.

## Headless mode

-   Starts without Electron/display.
-   Exposes API, job manager and optional MCP.
-   Supports worker startup on demand, health/readiness, graceful
    shutdown and restart recovery.

## CLI

Provide equivalents of: - `audio-studio doctor` -
`audio-studio hardware` - `audio-studio models list` -
`audio-studio models recommend` - `audio-studio models install <id>` -
`audio-studio models status` - `audio-studio serve` -
`audio-studio mcp serve` - `audio-studio tts` -
`audio-studio transcribe` - `audio-studio diarize` -
`audio-studio enhance` - `audio-studio music generate` -
`audio-studio job status <id>` - `audio-studio job cancel <id>` -
`audio-studio artifacts inspect <id>` -
`audio-studio benchmark run <suite>`

Follow existing upstream CLI conventions if present. Provide JSON output
for agent clients.

## API

-   Version endpoints (`/api/v1`).
-   Validate requests with typed schemas.
-   Large files use upload/download or streaming endpoints, not giant
    JSON/base64.
-   Long jobs return `job_id`, persist status and support cancellation.
-   Use idempotency keys, bounded payloads and timeouts.
-   Expose engine capabilities; do not assume all engines support the
    same parameters.
-   Structured errors must include failure stage and retryability.
-   Publish OpenAPI documentation.

## MCP

Suggested tools: - `audio_get_capabilities`,
`audio_get_hardware_profile` - `audio_list_models`,
`audio_recommend_model` - `audio_tts_generate`,
`audio_tts_stream_session_start`, `audio_tts_stream_session_cancel` -
`audio_transcribe`, `audio_transcribe_stream_start`,
`audio_transcribe_stream_stop` - `audio_diarize`, `audio_enhance` -
`audio_voice_profile_list`, `audio_voice_profile_create`,
`audio_voice_profile_validate`, `audio_voice_profile_delete` -
`audio_music_generate`, `audio_sound_effect_generate` -
`audio_dub_job_create` - `audio_job_status`, `audio_job_cancel` -
`audio_artifact_get` - `audio_call_session_create`,
`audio_call_session_status`, `audio_call_session_end`

Resources: - `audio://capabilities`, `audio://hardware`,
`audio://models`, `audio://voices` - `audio://jobs/{job_id}`,
`audio://artifacts/{artifact_id}`, `audio://benchmarks/{suite}`

Do not expose arbitrary shell, Python or unrestricted file access. Use
MCP stdio for local agent development and Streamable HTTP for persistent
local service where suitable. Pin and test the official MCP Python SDK:
https://py.sdk.modelcontextprotocol.io/

------------------------------------------------------------------------

# 5. Hardware tiers and resource allocation

## Known target

-   i7-13700HX.
-   RTX 4050 Laptop, 6 GB VRAM.
-   16 GB RAM.
-   Assume only 6--7 GB RAM is available to model workloads until
    telemetry proves otherwise.
-   Windows 11 x64.

Detect actual free/committed RAM, GPU free VRAM, process usage,
pagefile, disk, driver/runtime, CPU and host-broker reservations every
time a model is selected. Never assume all installed RAM is free.

## Suggested tiers (initial policy, calibrate)

  -----------------------------------------------------------------------
  Tier                    Hardware                Default policy
  ----------------------- ----------------------- -----------------------
  T0                      CPU-only / \<=4 GB VRAM Tiny CPU models; no
                          / \<=8 GB RAM           concurrent heavy
                                                  inference

  T1                      4--6 GB VRAM, 16 GB RAM Target laptop;
                                                  quantized/offloaded
                                                  models; one heavy GPU
                                                  job

  T2                      8--12 GB VRAM, 24--32   More resident speech
                          GB RAM                  models; limited
                                                  concurrency

  T3                      16--24 GB VRAM, 32--64  Larger speech/music
                          GB RAM                  models

  T4                      \>=24 GB VRAM, \>=64 GB High-end TTS/music and
                          RAM                     concurrent workloads
  -----------------------------------------------------------------------

These are policy tiers, not a promise that every model fits. Store
tested model profiles.

## Host broker contract

First inspect the actual existing broker code. Do not invent its API.

Audio adapter must request named leases with estimated VRAM/RAM/CPU and
priority; receive granted/denied/deferred; renew/release; report actual
peak use; support expiry, cancellation and exclusive music mode.

Priorities: 1. Active live conversation/call. 2. Interactive ASR/TTS. 3.
User foreground job. 4. Meeting/background jobs. 5. Optional
enhancement. 6. Music unless explicitly promoted to exclusive premium
mode.

Music must never silently evict an active conversation. It waits, asks
for explicit suspension, or uses configured CPU/remote worker. Never
kill Ollama or unrelated processes directly; ask the broker.

## Memory optimisation

-   Lazy imports and lazy weight loading.
-   Isolated environments for incompatible dependencies.
-   Quantization only where the model/runtime supports it and quality
    remains acceptable.
-   CPU offload only after measuring speed and RAM.
-   Reuse loaded models and reference conditioning when safe.
-   Avoid duplicate GPU copies.
-   Track CUDA context, activations, VAE/vocoder, temporary tensors, KV
    cache and buffers.
-   Use pinned memory, non-blocking transfers, FlashAttention/SDPA,
    compilation and graph capture only when supported and measured.
-   Release/terminate worker processes when memory must truly be
    returned; do not rely only on `empty_cache()`.

**KV cache is not a universal audio optimisation.** It applies to
autoregressive transformer components. Diffusion TTS/music models may
not have a conventional KV cache. Expose cache settings only for engines
that actually use one. Bound context, reuse prompt/reference encodings
where supported, and measure cache memory.

------------------------------------------------------------------------

# 6. Model registry and automatic setup

Each manifest entry must declare task, stable ID, repository/revision,
required files, download size, code/weight license, supported languages,
sample rates, architecture, tokenizer/codec/VAE/vocoder, runtimes, OS
support, memory estimates, quantization/offload, streaming,
voice/emotion features, batch limits, tested hardware, limitations and
acceptance state.

Setup workflow: 1. `doctor` detects hardware, drivers, memory, disk and
broker state. 2. Read manifests and supported runtime combinations. 3.
Rank models per task and hardware tier. 4. Show
download/disk/RAM/VRAM/license/dependency plan. 5. Ask before optional
large downloads. 6. Download pinned revisions with resume. 7. Verify
checksums or record file hashes/revision. 8. Install isolated
environment. 9. Run import/device test. 10. Run tiny inference smoke
test. 11. Measure actual peak RAM/VRAM and latency. 12. Mark READY only
after acceptance.

Do not download every candidate.

States:
`NOT_INSTALLED → INSTALLED → VALIDATING → READY → LOADING → LOADED → BUSY → EVICTING → UNLOADED`
Failures: `UNAVAILABLE`, `LOAD_FAILED`, `INFERENCE_FAILED`, `OOM`,
`CRASHED`, `LICENSE_BLOCKED`, `UNSUPPORTED_HARDWARE`.

------------------------------------------------------------------------

# 7. ASR: speech recognition

Accuracy is paramount for spoken commands and Indian English. Build a
local benchmark corpus before choosing the default.

## Candidate models

**Small/low-resource** - Faster-Whisper tiny/base/small. - whisper.cpp
quantized small/base. - Distil-Whisper variants where multilingual
coverage is suitable. - Qwen3-ASR-0.6B. - Other compact ASR only after
official verification.

**Target medium** - Qwen3-ASR-0.6B: first serious candidate; official
repository lists English/Hindi, streaming/offline modes, language
detection and timestamp prediction. - Faster-Whisper small/medium. -
Whisper large-v3-turbo through CTranslate2/whisper.cpp if measured
memory fits. - Qwen3-ASR-1.7B as high-resource/offload candidate, not
assumed default.

**Stronger hardware** - Qwen3-ASR-1.7B. - Whisper large-v3 and
large-v3-turbo. - Other current multilingual models after benchmark.

OpenAI's Whisper README lists approximate reference GPU memory:
tiny/base \~1 GB, small \~2 GB, medium \~5 GB, large \~10 GB, turbo \~6
GB. These are not guaranteed laptop figures. Turbo is faster with some
accuracy trade-off relative to large-v3. Faster-Whisper uses CTranslate2
and must be benchmarked independently.

Official Qwen3-ASR: https://github.com/QwenLM/Qwen3-ASR\
Whisper: https://github.com/openai/whisper\
Faster-Whisper: https://github.com/SYSTRAN/faster-whisper\
whisper.cpp: https://github.com/ggml-org/whisper.cpp

## ASR pipeline

`input → decode → resample/channel mapping → VAD/segmentation → streaming/batch ASR → language detection → normalization → optional alignment → confidence/uncertainty → transcript artifact`

Preserve original audio. Do not aggressively denoise away consonants.
Partial transcripts are provisional; final output confirms/replaces
them. Preserve timestamps and uncertainty. Support proper nouns,
code-switching and custom vocabulary where model supports it. Do not
execute consequential commands from low-confidence transcription without
confirmation.

## Indian English benchmark

Include consented speakers across varied regional accents, names,
Chennai/Tamil-influenced and Hindi-influenced English where available,
technical terms/acronyms, numbers/currency/dates/phone numbers, fast
speech, fillers, interruptions, laptop mic/headset/noisy rooms and
intentional code-switching.

Metrics: - WER/CER. - Proper noun and number/entity accuracy. -
Command-critical token accuracy. - Language detection. - Partial
stability. - Time to first partial/final. - RTF and failure rate.

------------------------------------------------------------------------

# 8. TTS, voice profiles and cloning

## Candidate models

### Small / CPU fallback

-   MOSS-TTS-Nano: official project describes 100M parameters, CPU
    inference, multilingual speech, cloning and 48 kHz stereo. Verify
    Windows path and actual language quality.
-   Kokoro-82M: small preset-voice TTS; useful fast fallback.
-   Supertonic: lightweight candidate; verify current
    version/voices/languages.
-   PocketTTS: CPU-oriented candidate; verify limitations.
-   LuxTTS: evaluate low-resource/48 kHz claims and Windows support.
-   Piper: reliable lightweight fallback for supported voices, less
    expressive than newer cloning/instruction models.

### Target 6 GB tier

-   Qwen3-TTS 0.6B Base and CustomVoice.
-   OmniVoice.
-   CosyVoice 3.
-   Chatterbox Turbo.
-   MOSS-TTS-Nano and Kokoro as fallback.
-   Test quantized/native routes only when official implementation
    supports them.

### Larger systems

-   Qwen3-TTS 1.7B Base, CustomVoice, VoiceDesign.
-   VoxCPM2 (2B): official project lists 30 languages, voice design,
    controllable cloning, reference audio + transcript mode and native
    48 kHz. Official docs report about 8 GB inference VRAM; not a normal
    6 GB choice.
-   IndexTTS-2.5: cloning, emotion reference/control, speed and
    pronunciation controls; official language list includes English,
    Chinese, Japanese, Spanish and Arabic. Indian English needs testing.
-   Higher-resource CosyVoice and MOSS variants.

Official repositories: - Qwen3-TTS:
https://github.com/QwenLM/Qwen3-TTS - CosyVoice:
https://github.com/FunAudioLLM/CosyVoice - OmniVoice:
https://github.com/k2-fsa/OmniVoice - VoxCPM2:
https://github.com/OpenBMB/VoxCPM - IndexTTS:
https://github.com/index-tts/index-tts - MOSS-TTS-Nano:
https://github.com/OpenMOSS/MOSS-TTS-Nano - Kokoro:
https://github.com/hexgrad/kokoro - Chatterbox:
https://github.com/resemble-ai/chatterbox

Qwen3-TTS official family includes 0.6B/1.7B variants, voice cloning,
voice design and streaming. Its published language list has ten major
languages and does not list Hindi; do not infer Hindi support from
Qwen3-ASR. Qwen3-ASR and Qwen3-TTS are different models with different
language coverage.

## Model roles

Maintain separate profiles: - `fast_system_voice` -
`conversation_voice` - `expressive_voice` - `clone_voice` -
`premium_narration` - `fallback_voice`

Do not keep every model resident. Keep only the active voice/runtime
warm within budget.

## Voice profile

Store ID, display name, source type (preset/designed/cloned/licensed),
reference audio, optional verified transcript, quality report,
consent/authorization scope, model/revision, model-specific conditioning
cache, language/accent metadata, voice description, preferred synthesis
profile, provenance and deletion/revocation support.

Embeddings/prompts are model-specific unless explicitly documented as
portable.

## Reference preparation

`audio → validate → channel handling → silence trim → loudness/noise/clipping report → optional enhancement → transcript verification → model-specific segmentation → conditioning cache → profile`

Do not over-clean reference audio. Require explicit authorization for
cloning another person's voice. Block impersonation/fraud/deceptive use.
Record provenance and synthetic-media status.

## Expressive control

Common API can request delivery (`warm`, `excited`, `calm`, `serious`,
`sad`, `urgent`, `whisper`, `narration`), pace, intensity, pause hints
and pronunciation. But adapters must expose native controls. Do not
claim every model supports the same emotions. Chatterbox Turbo tags are
engine-specific; Voicebox explicitly warns that other models may read
tags literally.

------------------------------------------------------------------------

# 9. Real-time conversation

Use a proven pipeline framework such as Pipecat rather than rebuilding
streaming transport/turn logic. Pipecat is not the master brain; it
manages live audio pipeline/session behavior.

Repository: https://github.com/pipecat-ai/pipecat\
Docs: https://docs.pipecat.ai/

Pipeline:
`microphone → transport → VAD → streaming ASR → endpoint/turn detector → external LLM stream → text segmenter → streaming TTS → playback`

Required: - Push-to-talk and continuous modes. - Partial ASR and
endpoint detection. - Barge-in. - Cancel pending TTS. - Sequence IDs to
prevent stale chunks. - Backpressure and reconnection. - Device
selection and mic/speaker loopback tests. - Echo cancellation where
needed. - Session logs and latency telemetry. - Half/full duplex where
supported.

Targets (measure, do not promise): - VAD onset \<150 ms where
practical. - First partial ASR \<500 ms for short clear speech on warm
model. - Final short-turn ASR \<500--1000 ms after endpoint where
feasible. - First audible TTS \<700--1000 ms after LLM text becomes
available for tuned warm model. - Stop stale playback \<200 ms after
barge-in. - No dropped/reordered chunks in 30-minute soak test.

Use VAD for speech activity, not as the sole semantic turn detector. Do
not cut long natural pauses. Partial ASR must not trigger irreversible
actions. On barge-in, stop playback, cancel synthesis and invalidate old
sequence IDs.

Companion mode is a use case: stable voice, expressive TTS, natural
pause/segmentation, consistent identity and low-latency interruption.
Avoid mandatory reverb/chorus.

------------------------------------------------------------------------

# 10. Telephony

Evaluate Patter as telephony SDK/provider integration and compare with
Pipecat transports. Avoid two competing agent loops: decide who owns
call state and turn-taking.

Patter: https://github.com/PatterAI/Patter

Call flow:
`brief → permission/compliance validation → create session → provider dial → AI identity disclosure → listen → ASR → bounded conversation agent → TTS → caller → structured notes → summary → result`

Call brief must specify purpose, identity/disclosure, allowed facts,
questions, prohibited topics, decisions allowed, commitment limits,
escalation/transfer conditions, data to capture, time limit and end
conditions.

Never claim to be human, invent commitments, make unauthorised purchases
or disclose sensitive information. Include manual hang-up/emergency
stop.

Before live India outbound calling, verify current
TRAI/DLT/telemarketing requirements and provider terms. Obtain
appropriate recording/voice-cloning consent. Respect do-not-call
preferences. Use sandbox/test numbers first. Store only necessary
recordings/transcripts with retention/deletion controls.

------------------------------------------------------------------------

# 11. Meeting transcription and diarization

Pipeline:
`recording → decode/normalise → optional enhancement → VAD → ASR → diarization → alignment → speaker reconciliation → transcript QC → structured transcript`

Candidates: - Qwen3-ASR. - Faster-Whisper / Whisper large-v3-turbo. -
WhisperX for word-level alignment and diarization-oriented workflow. -
pyannote.audio for speaker diarization and embeddings.

Repositories: - WhisperX: https://github.com/m-bain/whisperX -
pyannote.audio: https://github.com/pyannote/pyannote-audio

Output segment fields: `start`, `end`, `text`, anonymous `speaker_id`,
word timestamps, ASR confidence/uncertainty, diarization uncertainty,
language, source interval and model/version.

Preserve overlapping speech where possible. Offer exclusive speaker
timeline for downstream summarisation. Never infer real-world identity
from voice. Keep original and corrected transcript separately. Human
review is required for important legal/business records.

------------------------------------------------------------------------

# 12. DSP and professional post-production

Build a configurable, non-destructive processing graph, not one fixed
chain.

## Libraries to evaluate

-   Spotify Pedalboard: effects, EQ, compression, limiter, reverb,
    delay, pitch shift, VST3 support.
    https://github.com/spotify/pedalboard
-   FFmpeg: decode/encode, resample, channel mapping, mixing, media
    extraction, loudness. https://ffmpeg.org/
-   DeepFilterNet: speech denoising/enhancement.
    https://github.com/Rikorose/DeepFilterNet
-   Audio Separator: vocal/instrumental/stem separation across model
    families. https://github.com/nomadkaraoke/python-audio-separator
-   Rubber Band: pitch-preserving time stretch; check GPL/commercial
    terms. https://github.com/breakfastquay/rubberband
-   Essentia: music/audio analysis. https://github.com/MTG/essentia
-   librosa, soundfile, torchaudio for analysis/I/O where suitable.
-   RNNoise/WebRTC Audio Processing Module as low-latency denoise/AEC
    candidates.

Isolate dependencies where needed; do not pollute the core VoiceStudio
environment.

## Task-specific profiles

**Natural conversation:** minimal processing; preserve natural
dynamics/breath/articulation; optional light gain/peak protection; no
reverb/chorus by default.

**Professional narration:** optional denoise, gentle EQ, phrase-level
levelling, controlled compression, true-peak protection and loudness
verification.

**Dubbing:** dialogue cleanup, speaker processing, timing fit,
pitch-preserving stretch within limits, background bed restoration, mix
and loudness check.

**Meeting:** enhancement only if it improves listening/ASR; retain
original audio and create a separate cleaned version.

**Music:** stem separation, arrangement/editing, per-track processing,
bus processing, stereo management, loudness/true-peak validation and
delivery formats. TTS effects are not music mastering.

DSP requirements: - Float32 internal processing where practical. - Avoid
repeated lossy encoding. - Correct sample-rate metadata. -
Mono/stereo/multichannel support. - Detect clipping, NaN/Inf and
silence. - Preserve phase/stereo compatibility where relevant. - Bypass
and A/B. - Version presets. - Preserve originals. - Record processing
graph and parameters. - Reprocess from original.

------------------------------------------------------------------------

# 13. Music, songs and sound effects

## Primary candidate: ACE-Step 1.5

Repository: https://github.com/ACE-Music/ACE-Step-1.5\
GPU guide:
https://github.com/ACE-Music/ACE-Step-1.5/blob/main/docs/en/GPU_COMPATIBILITY.md

Official compatibility docs describe: - \<=6 GB: 2B Turbo, no LM by
default, INT8 and CPU/DiT offload. - 6--8 GB: optional 0.6B LM. - 8--16
GB: 0.6B/1.7B LM depending on VRAM. - XL 4B requires substantially more
memory (official docs describe \>=12 GB with offload/quantisation or
\>=20 GB without; \>=24 GB for highest full configuration).

**Target laptop:** begin with 2B Turbo, no LM, INT8 and CPU/DiT offload.
Benchmark actual speed, duration and quality. Do not promise instant
generation.

ACE-Step uses an optional 5Hz LM planner and a DiT audio generator. The
LM can infer metadata and expand prompts but is optional. Follow
model-specific Turbo settings from official docs; do not apply generic
diffusion parameters.

Capabilities vary by selected variant: text-to-music, instrumental,
lyrics, continuation, repaint/inpainting, reference/cover and extraction
must only be exposed where supported.

Other candidates to research before adoption: - Stable Audio Open and
derivatives: check license/duration/local memory. - MusicGen/AudioCraft:
baseline/research candidate; check current maintenance and weights
terms. - AudioLDM/AudioLDM2: sound-effect/audio generation candidates. -
MOSS-Audio families: audio understanding/tokenizer/sound task
research. - Current open-source SFX models after fresh review.

## Premium mode

1.  Request exclusive GPU lease.
2.  Wait for active voice sessions or request explicit suspension.
3.  Ask host broker to evict eligible models.
4.  Verify free VRAM/RAM.
5.  Load/generate candidates.
6.  Optional stem separation.
7.  Mix/master and validate.
8.  Save prompt, seed, model revision, settings and graph.
9.  Release lease and restore normal policy.

Never kill Ollama directly. Eviction must go through host broker. A 6 GB
GPU does not become a 24 GB GPU when other models are unloaded. Allow
optional remote GPU worker later behind the same adapter contract.

------------------------------------------------------------------------

# 14. Dubbing and long-form narration

Study: - pyVideoTrans: https://github.com/jianchang512/pyvideotrans -
VideoLingo: https://github.com/Huanshere/VideoLingo - ebook2audiobook:
https://github.com/DrewThomasson/ebook2audiobook

Pipeline:
`media → extract audio → ASR → diarization → transcript correction → translation/glossary → voice casting → segment TTS → timing fit → background mix → subtitles/audio/video export`

Requirements: - Stable speaker-to-voice mapping. - Translation
glossary. - Preserve subtitle/source timing. - Fit speech to segment
duration with maximum stretch limits. - Prefer regeneration/shorter
phrasing over extreme time stretching. - Pitch-preserving stretch where
appropriate. - Review out-of-sync segments. - Keep source/dub assets. -
SRT/VTT and common media formats. - Chaptered audiobook outputs and
metadata.

------------------------------------------------------------------------

# 15. Jobs, cache and artifacts

## Persistent job states

`CREATED → VALIDATING → QUEUED → WAITING_FOR_RESOURCES → PREPARING → RUNNING → POSTPROCESSING → QC → COMPLETED`

Terminal states: `FAILED`, `CANCELLED`, `TIMED_OUT`, `RESOURCE_DENIED`.

Persist metadata and events. Store large audio files in
filesystem/object storage, not SQLite blobs. Jobs survive service
restart. Cancellation is first-class.

## Cache layers

-   Model weights.
-   Tokenizer/codec.
-   Warm worker.
-   Reference preprocessing.
-   Model-specific speaker conditioning.
-   Text normalization.
-   Audio decode/resample.
-   DSP intermediate.
-   Final artifact (only when deterministic/reuse is valid).

Cache keys include model revision, runtime version, reference revision,
preprocessing, generation parameters and graph version. Use LRU/quotas
and clear-cache tools. Do not retain sensitive raw recordings
indefinitely.

## Artifact lineage

Store parent artifact IDs, job ID, task, model/revision, adapter/runtime
version, parameters, processing graph, resource profile, timestamp,
hash, license/provenance, synthetic flag and voice-consent linkage. Keep
original, raw generated and processed versions separately.

------------------------------------------------------------------------

# 16. Observability and diagnostics

Every session/job records: - Queue wait, load time, stage timings, time
to first output, total duration and RTF. - Peak VRAM/RAM, CPU/GPU
utilisation. - Sample rate/channels. - Error stage, retry and worker
restart count. - Cancellation latency. - Model/runtime revisions.

Provide `doctor`, health/readiness, model status, hardware profile, GPU
lease report, rotating structured logs and diagnostic bundles. Redact
secrets and audio by default.

------------------------------------------------------------------------

# 17. Evaluation

Do not call a model "best" based on one sample.

**ASR:** WER/CER, named entity/number accuracy, Indian accent breakdown,
language detection, partial stability, RTF, latency, noise robustness.

**TTS:** blind naturalness ratings, speaker similarity, pronunciation,
prosody, long-form consistency, chunk artifacts, first-audio latency,
RTF, memory and failure rate.

**Diarization:** DER/JER where ground truth exists, speaker confusion,
overlap handling, timestamp error and runtime.

**Music:** prompt adherence, coherence, vocal intelligibility,
artifacts, duration, stereo/phase quality, loudness/true peak, blind
preference, generation time and resource use.

Store consented/licensed recordings, synthetic phrases, Indian English
phrases, technical vocabulary, short/long TTS scripts, emotional
scripts, noisy speech and labelled multi-speaker samples. Do not
benchmark with private calls or third-party voices without permission.

------------------------------------------------------------------------

# 18. Phased implementation and acceptance gates

Antigravity must implement one phase at a time, produce test evidence
and stop at each gate for review.

## Phase 0 --- Fork and audit

-   Fork, upstream remote, pin baseline.
-   Build/run existing Electron and backend on Windows.
-   Record tests, features, dependencies and model licenses.
-   Inspect actual host resource broker API.
-   Do not modify major architecture or download every model.

**Pass:** Electron works; baseline tests recorded; existing feature
inventory; backend startup understood; broker API documented; license
inventory; Phase 1 plan.

## Phase 1 --- Headless and CLI

-   Separate backend startup from Electron.
-   Add headless serve, doctor, hardware and model-list commands.
-   Health/readiness, graceful shutdown, persistent job API.
-   Keep Electron using same services.

**Tests:** start/stop without UI, restart/recover jobs, API health, CLI
JSON, Electron regression.

## Phase 2 --- Resource broker

-   Inspect existing broker and implement adapter.
-   Lease request/renew/release, priorities, exclusive mode, actual
    usage reporting.
-   Coordinate Ollama/Dev Kit.

**Tests:** low VRAM, denied/expired lease, worker crash releases lease,
active conversation blocks music exclusive lease, no unrelated process
termination.

## Phase 3 --- Registry/setup

-   Manifest schema, pinned downloads, resume/checksum, isolated envs,
    state machine, smoke tests, tier recommendations and license gate.

**Tests:** missing/corrupt model, interrupted download, unsupported
runtime, insufficient disk/RAM/VRAM, import failure, crash/restart and
simulated hardware tiers.

## Phase 4 --- ASR

-   Qwen3-ASR 0.6B, Faster-Whisper, optional whisper.cpp.
-   VAD, normalization, batch/streaming.
-   Indian English benchmark and comparison report.

**Tests:** accents, names, technical words, numbers, code-switching,
long files, partial/final consistency, latency and memory.

**Gate:** choose default ASR from measured accuracy/latency.

## Phase 5 --- TTS/voice registry

-   Preserve upstream engines.
-   Benchmark Qwen3-TTS 0.6B, OmniVoice, CosyVoice 3 and lightweight
    options.
-   Optional VoxCPM2/IndexTTS 2.5 where compatible.
-   Voice profile, reference preparation, consent, model-specific
    conditioning, expressive controls.

**Tests:** preset voices, clone, repeated consistency, pronunciation,
long text, chunk boundaries, cold/warm loads, 30-minute soak, consent.

## Phase 6 --- DSP

-   Evaluate VoiceStudio quality chain.
-   Adapt Voicebox effects/chunking/versioning where useful.
-   Pedalboard, FFmpeg, DeepFilterNet evaluation, loudness/true-peak and
    profiles.
-   Non-destructive artifacts.

**Tests:** clipping/silence/NaN, mono/stereo, resampling, effect order,
A/B, loudness, no overwrite, reprocess original and conversational A/B.

## Phase 7 --- Real-time conversation

-   Pipecat or equivalent, streaming ASR/TTS, VAD, endpointing,
    WebSocket, barge-in, cancellation and device selection.

**Tests:** 30-minute session, interruption, long pause, noise, device
reconnect, stale chunks, p50/p95/p99, resource contention.

## Phase 8 --- Meeting intelligence

-   ASR + diarization + alignment + correction + JSON/SRT/VTT.

**Tests:** 2/3/5+ speakers, overlap, quiet speaker, long meeting,
unknown speaker, timestamps, DER/JER and memory.

## Phase 9 --- Telephony

-   Select Patter/Pipecat/provider boundary.
-   Sandbox calls, state machine, bounded brief, AI disclosure, consent,
    notes, transfer, hangup and emergency stop.
-   Compliance review before live outbound.

**Tests:** simulated call, no audio, provider timeout, interruption,
tool denial, escalation, disconnect, consent and no unauthorised
commitments.

## Phase 10 --- Music/SFX

-   ACE-Step 1.5 2B Turbo low-VRAM.
-   Exclusive resource mode, lyrics/prompt schema, seeds, candidates,
    separation and music DSP.
-   High-VRAM profile.

**Tests:** 4050 low-memory generation, eviction/restoration, long job,
cancellation, output integrity, stereo, loudness and no silent
conversation eviction.

## Phase 11 --- Dubbing/narration

-   Translation/glossary interface, voice mapping, segment timing,
    stretch, background mix, subtitles and audiobook chapters.

**Tests:** multi-speaker, timing, long narration, chapter boundaries,
subtitles, voice consistency and mux integrity.

## Phase 12 --- Hardening

-   Electron/headless/CLI/MCP regression.
-   Setup/uninstall/repair.
-   Cache management, backup/restore, documentation and license/security
    review.

**Pass:** all modes work; all required pipelines have end-to-end
evidence; model selection adapts to simulated tiers; no critical
data-loss/crash issue; limitations documented.

------------------------------------------------------------------------

# 19. Mandatory Antigravity discipline

For every phase: 1. Inspect before editing. 2. Provide a short plan and
affected-file list. 3. Reuse working upstream components. 4. Implement
the smallest coherent increment. 5. Add unit/integration tests. 6. Run
relevant upstream tests. 7. Run Windows-specific tests. 8. Run actual
inference when required. 9. Record measured RAM/VRAM/latency. 10. Verify
Electron still works. 11. Update docs/changelog. 12. Produce a pass/fail
report with logs/artifacts. 13. Stop at the phase gate.

Do not rewrite upstream code for style, install every model, merge
incompatible environments, claim success from import-only tests,
overcommit GPU, kill unrelated processes, store audio blobs in the DB,
expose arbitrary worker execution or implement the future master brain.

------------------------------------------------------------------------

# 20. Initial model matrix

Candidate map only; setup script must use measured hardware profiles.

  ---------------------------------------------------------------------------------
  Task              Small/fallback    Target 6 GB tier      Stronger systems
  ----------------- ----------------- --------------------- -----------------------
  ASR               Whisper tiny/base Qwen3-ASR 0.6B,       Qwen3-ASR 1.7B, Whisper
                                      Faster-Whisper        large-v3/turbo
                                      small/medium; test    
                                      turbo                 

  Fast TTS          MOSS-TTS-Nano,    Qwen3-TTS 0.6B,       Qwen3-TTS 1.7B,
                    Kokoro, Piper     tested                VoxCPM2, IndexTTS 2.5
                                      OmniVoice/CosyVoice   
                                      profile               

  Expressive TTS    Chatterbox Turbo  Qwen3-TTS 0.6B,       VoxCPM2, Qwen3-TTS
                    if language fit   OmniVoice/CosyVoice   1.7B, IndexTTS 2.5

  Cloning           lightweight       Qwen3-TTS 0.6B Base / VoxCPM2, Qwen3-TTS
                    reference TTS     OmniVoice / CosyVoice 1.7B, IndexTTS 2.5
                                      tested                

  Diarization       VAD/simple        pyannote/WhisperX     Larger diarization
                    clustering only   with offload tests    models
                    for limited cases                       

  Enhancement       RNNoise/WebRTC    DeepFilterNet         DeepFilterNet/current
                    APM                                     stronger models

  Music             CPU not           ACE-Step 2B Turbo, no ACE-Step XL/4B with
                    recommended       LM, INT8/offload      sufficient VRAM
                    except tiny SFX                         

  Separation        CPU for small     Audio Separator, one  Heavier/high-quality
                    files             job at a time         separation models
  ---------------------------------------------------------------------------------

Critical caveats: - Qwen3-ASR lists Hindi and English; Qwen3-TTS
published language list does not list Hindi. - VoxCPM2 official docs
report about 8 GB inference VRAM, so not a default 6 GB choice. -
Whisper turbo is listed at about 6 GB VRAM, a tight fit once CUDA
context/other allocations are counted. - ACE-Step's \<=6 GB official
profile is 2B Turbo, no LM, INT8 and CPU/DiT offload. - MOSS-TTS-Nano
advertises 100M parameters and CPU inference; verify actual Windows
runtime and target language quality.

------------------------------------------------------------------------

# 21. Reference repositories

**Foundation** - VoiceStudio:
https://github.com/VoiceStudio-Labs/VoiceStudio - Voicebox:
https://github.com/jamiepine/voicebox - Voicebox effects:
https://github.com/jamiepine/voicebox/blob/main/backend/utils/effects.py

**Real-time / telephony** - Pipecat:
https://github.com/pipecat-ai/pipecat - Pipecat docs:
https://docs.pipecat.ai/ - Patter: https://github.com/PatterAI/Patter -
MCP Python SDK: https://py.sdk.modelcontextprotocol.io/

**ASR** - Qwen3-ASR: https://github.com/QwenLM/Qwen3-ASR - Whisper:
https://github.com/openai/whisper - Faster-Whisper:
https://github.com/SYSTRAN/faster-whisper - WhisperX:
https://github.com/m-bain/whisperX - whisper.cpp:
https://github.com/ggml-org/whisper.cpp

**TTS** - Qwen3-TTS: https://github.com/QwenLM/Qwen3-TTS - CosyVoice:
https://github.com/FunAudioLLM/CosyVoice - OmniVoice:
https://github.com/k2-fsa/OmniVoice - VoxCPM2:
https://github.com/OpenBMB/VoxCPM - IndexTTS:
https://github.com/index-tts/index-tts - MOSS-TTS-Nano:
https://github.com/OpenMOSS/MOSS-TTS-Nano - Kokoro:
https://github.com/hexgrad/kokoro - Chatterbox:
https://github.com/resemble-ai/chatterbox

**Diarization** - pyannote.audio:
https://github.com/pyannote/pyannote-audio

**DSP** - Pedalboard: https://github.com/spotify/pedalboard - Pedalboard
docs: https://spotify.github.io/pedalboard/ - FFmpeg:
https://ffmpeg.org/ - DeepFilterNet:
https://github.com/Rikorose/DeepFilterNet - Audio Separator:
https://github.com/nomadkaraoke/python-audio-separator - Rubber Band:
https://github.com/breakfastquay/rubberband - Essentia:
https://github.com/MTG/essentia

**Music** - ACE-Step 1.5: https://github.com/ACE-Music/ACE-Step-1.5 -
GPU compatibility:
https://github.com/ACE-Music/ACE-Step-1.5/blob/main/docs/en/GPU_COMPATIBILITY.md -
Install/model selection:
https://github.com/ACE-Music/ACE-Step-1.5/blob/main/docs/en/INSTALL.md

**Dubbing / long-form** - pyVideoTrans:
https://github.com/jianchang512/pyvideotrans - VideoLingo:
https://github.com/Huanshere/VideoLingo - ebook2audiobook:
https://github.com/DrewThomasson/ebook2audiobook

Verify current maintenance, license, model license, Windows support and
actual relevance before adoption.

------------------------------------------------------------------------

# 22. Immediate Antigravity assignment: Phase 0 only

Give the agent this instruction:

> Read this entire specification. Execute Phase 0 only. Inspect the
> current VoiceStudio upstream repository and pin a baseline commit.
> Fork/clone it into the designated workspace with an upstream remote.
> Build and run the existing Electron application and backend on Windows
> 11. Map backend startup, existing CLI/API/MCP, model catalogue, worker
> lifecycle, DSP/post-processing, voice cloning, diarization, job
> persistence and license inventory. Inspect the existing machine-wide
> resource broker in the workspace and document its real API without
> changing it. Do not begin major feature implementation, do not delete
> or replace upstream functionality, and do not download every model.
> Produce a Phase 0 report with repository structure, baseline tests,
> working feature inventory, dependency/license risks, resource broker
> integration proposal and detailed Phase 1 plan. Stop for review.

Phase 0 is successful only when: - Fork exists and upstream remote is
configured. - Baseline commit recorded. - Electron launches. - Backend
behavior understood. - Existing tests have baseline results. - Headless
gaps documented. - Host broker API understood from source. -
Model/license inventory exists. - No existing feature removed. - Phase 1
plan ready.

------------------------------------------------------------------------

# 23. Final product definition

The deliverable is a local-first, hardware-adaptive AI Audio Studio that
works independently as: 1. A standalone Electron desktop application. 2.
A headless local service. 3. A CLI tool. 4. An MCP/API-connected
capability.

It should use proven open-source inference engines and audio-processing
libraries wherever they are demonstrably better than custom
implementations. Its innovation is the integrated design: model
selection, resource allocation, execution isolation, streaming,
post-production, artifact lineage, evaluation and graceful scaling
across hardware tiers.

Make the 6 GB RTX 4050 a first-class target rather than pretending it is
a workstation. On stronger hardware, unlock better models and
higher-quality pipelines; on weaker hardware, preserve core
functionality through small models and CPU paths.

**Build the platform once. Let detected hardware determine which models,
runtimes and quality/latency profiles are available.**

The future Jarvis master brain will integrate later through stable
MCP/API contracts. It must not be required for the Audio Studio to be
fully tested or useful.
