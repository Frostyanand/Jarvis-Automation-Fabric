# Phase 0 Audio Engine Benchmark Report

## 1. VAD (Silero VAD v5 ONNX CPU)
- Load time: `124.0 ms`
- Avg frame latency (32 ms frame): `0.2318 ms` (p95: `0.4894 ms`)
- Speech detected: `True`, segments(s): `[5.938]`

## 2. TTS Shootout (0 MB VRAM CPU)
| Model | Load (ms) | RAM Delta (MB) | Avg Gen (ms) | Avg RTF |
|---|---:|---:|---:|---:|
| Kokoro-82M INT8 | 651.4 | 0.0 | 948.4 | 0.2161 |
| Indic Tiny TTS English | 340.2 | 0.0 | 182.6 | 0.036 |

## 3. ASR Shootout (0 MB VRAM CPU)
| Model | Load (ms) | RAM Delta (MB) | Avg RTF | Overall WER | Indic-English TTS WER |
|---|---:|---:|---:|---:|---:|
| Qwen3-ASR 0.6B INT8 | 5943.3 | 0.0 | 0.2901 | 0.2436 | 0.2446 |
| Faster-Whisper Small INT8 | 1450.9 | 0.0 | 0.8279 | 0.27 | 0.2641 |

## 4. Co-Residency Test (`qwen3.5:9b` Warm on RTX 4050 + CPU Audio)
- LLM warmup response: `OK` in `17646.2 ms`
- Free VRAM / RAM with `qwen3.5:9b` resident: `1814 MB` VRAM / `451 MB` RAM
- Concurrent ASR latency: `1806.7 ms` (`Run unit tests in portable, agentic DevKit on port eleven thousand four hundred forty.`)
- Concurrent TTS latency: `540.4 ms` (for `1.664 s` audio)
