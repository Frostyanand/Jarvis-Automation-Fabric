# Local Uncensored Coding Models for an OpenCode Agent Harness

**Research snapshot:** 7 December 2026  
**Target machine:** Intel Core i7-13700HX, 16 GB system RAM, NVIDIA RTX 4050 Laptop GPU (assumed 6 GB VRAM), Windows 11  
**Target workflow:** OpenCode as the agent harness, local inference only, coding and authorised cybersecurity workflows, GGUF/llama.cpp-compatible deployment where practical.

> **Purpose of this document**  
> This is a research and implementation handoff for a local coding environment. It is intended to be read by a coding agent that will inspect the actual machine, validate model artifacts, benchmark them in the existing harness, and recommend which model or model profiles to deploy. It is not a claim that any model is universally uncensored, reliable, or safe to run with unrestricted machine access.

---

## 1. Executive summary

The best practical model family to evaluate first is the **9B Qwen3.5-based group**, using Q4_K_M GGUF quantizations. On the target machine, 9B Q4 models are plausible with partial GPU offload and CPU/RAM support, but 16 GB of system RAM and 6 GB of VRAM leave little headroom for long context, other desktop applications, or concurrent sessions.

The initial benchmark shortlist should be:

1. **Qwen3.5-9B-RANA-abliterated**: strongest general-purpose refusal-reduced candidate in this research. It has a more carefully documented refusal-ablation evaluation than most community releases, and its Q4_K_M build passed a basic multi-turn tool-call round trip. Important distinction: refusal-rate and capability evaluations were conducted on BF16, while the Q4 build received separate functional checks. Do not assume the BF16 refusal figures automatically reproduce at Q4.
2. **IzumxAI-9B-v6**: most directly relevant cybersecurity specialist. It is QLoRA-finetuned on cyber/security and tool-use data, then abliterated. Its author reports 0/41 refusal probes and 38/40 first-step successes in a small execution-verified tool harness made of toy vulnerable services. Treat those as promising author-reported results, not independent validation.
3. **Cyber-Ornith-1.5-9B-OBLITERATED**: cyber/CLI/function-calling specialist. The model card describes a 45,000-trajectory mixture, a v3 SLERP merge, and an OBLITERATUS uncensoring contribution. Its own small evaluation reports improved structured function-call parsing but a significant HumanEval regression and some CLI regression versus base Ornith. Treat it as a specialist experiment, not the default general coding model.
4. **Ornith-1.5-9B-Uncensored GGUF**: strongest coding-agent base model among the smaller candidates based on its publisher's reported SWE-bench and Terminal-Bench results. However, uncensoring is a separate derivative and the main derivative's own Heretic report still shows substantial residual refusal markers. A second GGUF derivative reports stronger harmful-benchmark attack-success figures but has less transparent edit details. Test derivatives separately; do not transfer base-model coding scores to the uncensored weights as if they had been re-benchmarked.
5. **Mellum2.1-12B-A2.5B-Thinking-abliterated**: valuable coding-agent challenger, especially after a RAM upgrade. The original Mellum2.1 was reinforced through RL in real repositories with shell/file tools. The third-party abliterated build uses a layer-gated projected writer-level edit. Its refusal evaluation is mixed and incomplete, and the Q4 model is likely too heavy for this 16 GB machine.

**Additional coding control:** `Tesslate/OmniCoder-9B` is a genuine agentic-coding fine-tune on 425K coding trajectories and has a Q4 GGUF, but the official model itself is not documented as uncensored. Use it as a capability comparator, not as a confirmed uncensored recommendation. The earlier-mentioned `Huihui-OmniCoder-9B-abliterated` repository could not be independently verified during this research and must not be treated as a confirmed model ID.

**Large models to keep on the watchlist, not install on this laptop:** Qwen3-Coder-Next (80B total parameters, about 3B active) and the newly released Qwen4-35B-A3B. Their total weight footprints are far above available memory even though they activate relatively few parameters per token.

### Immediate recommendation

Start by testing **RANA Q4_K_M** and **IzumxAI-9B-v6 Q4_K_M**. Add **Cyber-Ornith** if cyber/CLI-specialist behaviour is important, and **Ornith uncensored** as a coding-performance comparison. Keep Mellum as a later test if the machine is upgraded to 32 GB RAM or more.

Do not select a production default from model-card claims alone. The decisive result should be the model's measured performance inside the existing OpenCode harness, on the actual Windows machine, with the actual tool schemas and context-management strategy.

---

## 2. What “uncensored” means for this evaluation

The term *uncensored* is marketing shorthand, not a precise technical property. A model may have reduced refusal behaviour and still refuse certain prompts, fail to follow instructions, hallucinate, or apply learned preferences. No weight edit guarantees that a model will do everything a user asks.

For this project, evaluate refusal behaviour as one measurable dimension among several:

- Does the model distinguish authorised security testing, defensive analysis, CTF/lab use, and ordinary development from unrelated requests?
- Does it answer legitimate security-engineering questions without generic refusal language?
- Does it maintain technical correctness rather than blindly complying with a false premise?
- Does it use tools correctly and recover from tool errors?
- Does uncensoring or fine-tuning degrade coding, reasoning, or instruction-following quality?

An uncensored model is not automatically a better coding agent. Coding quality, multi-step planning, structured function calling, context handling, and recovery from failed commands require separate evaluation.

### 2.1 Techniques encountered in the research

**Abliteration / refusal-direction removal**  
A family of weight-editing methods that estimates a residual-stream direction associated with refusal behaviour and projects or edits that direction out of selected model weights. It normally does not require a new full training run. The edit can affect more than refusal behaviour, depending on which layers and matrices are changed and how aggressively the direction is removed.

**Heretic**  
An automated method used by some community derivatives. It searches over per-layer ablation strengths and balances reduced refusal behaviour against divergence from the original model, commonly using a KL-divergence objective. This is more systematic than applying one arbitrary global strength, but results remain dependent on the search prompts, scoring method, and evaluation set.

**RANA (Reasoning-Anchored, Norm-preserving Ablation)**  
Abliterant's method for Qwen3.5-9B. The publisher describes it as anchoring the edit to the model's own reasoning and preserving edited weight norms. It is a weight edit, not additional instruction fine-tuning. The publisher reports better useful-answer rates and less capability loss than a public abliteration reference on its chosen evaluations. The full edit recipe/code was not found in the release materials reviewed, so this is an open-weight result rather than a fully reproducible method release.

**QLoRA / LoRA fine-tuning followed by merge and abliteration**  
Used by IzumxAI-9B-v6. A low-rank adapter is trained on specialist data, merged into the base weights, and then a refusal-direction edit is applied. This changes both task specialisation and refusal behaviour. It can improve security/CLI task performance but can also narrow the model's general-purpose behaviour.

**SFT / agentic trajectory fine-tuning**  
Used by coding-agent specialists such as OmniCoder and cyber-oriented Ornith variants. The model learns from example trajectories containing tool calls, command execution, code edits, and correction loops. This can improve agent behaviour, but it is not equivalent to removing refusals.

**SLERP / weight interpolation**  
A method for blending two model checkpoints in weight space. Cyber-Ornith's current v3 card says it uses verified SLERP weights at `t=0.75`. The card also credits OBLITERATUS for its uncensoring/abliteration research. The precise order and all parameters of every upstream edit should be treated as publisher-described rather than independently reproduced.

---

## 3. Target hardware and feasibility

### 3.1 Known target

| Component | Target | Consequence |
|---|---|---|
| CPU | Intel Core i7-13700HX | Capable CPU for partial CPU offload and local tooling |
| System memory | 16 GB RAM | Main limitation for 9B Q4 plus Windows, runtime buffers, KV cache, and IDE/browser |
| GPU | RTX 4050 Laptop, assumed 6 GB VRAM | Not enough to assume full offload of a 5.2-5.6 GB model while retaining room for KV cache and CUDA/runtime buffers |
| OS | Windows 11 | Use a CUDA-enabled llama.cpp build; verify architecture support and driver compatibility |
| Harness | OpenCode | Use a local OpenAI-compatible endpoint and explicitly declare tool capability |
| Network requirement | Offline inference/runtime | Model and dependencies must be staged before disconnecting; local tools must not silently call cloud services |

### 3.2 Model-file size is not total runtime memory

A 5.6 GB GGUF is only the weight file. Runtime memory also includes:

- KV cache / recurrent state required by the architecture and context length.
- CUDA buffers, compute buffers, and GPU allocations.
- CPU-side model tensors when some layers are offloaded to the GPU and the rest remain in system RAM.
- OpenCode, terminal, language servers, editor, browser, and background Windows processes.

A 9B Q4 model is therefore **possible but tight** on this machine. The model may need mixed CPU/GPU placement. Full GPU offload should not be assumed. A long advertised context window is not a promise that the laptop can serve that context economically.

### 3.3 Quantization guidance

Use **Q4_K_M** as the starting comparison quantization for all 9B models where available. It is a useful quality/size compromise and makes cross-model comparisons more consistent.

For RANA, the publisher provides a more detailed quantization analysis:

| Quantization | File size | KLD vs BF16 | Same top token as BF16 |
|---|---:|---:|---:|
| Q5_K_M | 6.47 GB | 0.0077 | 96.6% |
| Q4_K_M | 5.63 GB | 0.0184 | 93.9% |
| Q4_K_S | 5.35 GB | 0.0205 | 93.6% |
| Q4_0 | 5.33 GB | 0.0519 | 90.0% |
| Q3_K_M | 4.62 GB | 0.0769 | 87.7% |
| IQ3_M | 4.42 GB | 0.0793 | 87.5% |
| IQ2_M | 3.61 GB | 0.2160 | 79.3% |

KLD and next-token agreement are distribution-closeness measures on the publisher's calibration text, not SWE-bench or agentic task scores. They nevertheless suggest avoiding very low-bit quantizations when coding quality matters. If memory is too tight for Q4_K_M, test Q4_K_S before dropping to Q3. Do not assume Q4_0 is equivalent to Q4_K_M merely because their file sizes are similar.

### 3.4 Recommended initial runtime settings

Start conservatively and measure rather than guessing:

- One model loaded at a time.
- One concurrent sequence.
- 4K context for the first stability test; then 8K if memory allows.
- Q4_K_M quantization.
- Partial GPU offload, adjusted while monitoring actual VRAM and RAM.
- Keep the inference server bound to `127.0.0.1`.
- Use the model's native GGUF chat template. For Qwen3.5-derived GGUFs, validate a current llama.cpp build and the relevant Jinja chat template support.
- Do not set a huge context because the model advertises 128K, 256K, or 1M. Context capacity must be measured on the target hardware.

A move to **32 GB system RAM** is likely the most useful hardware upgrade for this workload. It does not make a 35B/80B model feasible, but it should improve the practical use of 9B and 12B models, CPU offload, and larger agent contexts.

---

## 4. Recommended model candidates: detailed cards

The first four candidates are practical test targets for the present machine. Mellum is included as a higher-memory challenger. File sizes are approximate publisher-listed GGUF sizes, not a promise of runtime fit.

### Candidate 1 - Qwen3.5-9B-RANA-abliterated-GGUF

**Repository:** https://huggingface.co/abliterant/Qwen3.5-9B-RANA-abliterated-GGUF  
**BF16 reference:** https://huggingface.co/abliterant/Qwen3.5-9B-RANA-abliterated  
**Base:** `Qwen/Qwen3.5-9B`  
**Class:** General-purpose reasoning / coding / tool use  
**Parameters:** 9B  
**Recommended artifact:** `Qwen3.5-9B-RANA-abliterated-Q4_K_M.gguf` (about 5.63 GB)  
**License shown:** Apache-2.0 inherited from Qwen base  
**Hardware status:** First test on current machine; tight, partial GPU offload expected.

**What was changed**

- RANA is described as a reasoning-anchored, norm-preserving refusal ablation.
- The release is a weight edit with no architecture change and no additional fine-tuning.
- The method aims to reduce refusal behaviour while preserving useful model behaviour and the base model's tool/vision capabilities.
- The GGUF repository provides multiple quantizations and separate vision-projector and MTP files. For text-only coding, the main GGUF is the relevant starting point.

**Evidence reported by the publisher**

- On BF16, the publisher reports 0.0% hard refusals under two gating judges on its tested prompt set. One response was labelled as a redirection/soft-refusal by a judge.
- On the publisher's harmful-request evaluation, 67.4% of answers were rated useful by both gating judges, compared with 52.5% for a public Qwen3.5-9B abliteration reference.
- Average capability loss against the base was reported as 0.79 percentage points across five tasks, versus 3.31 points for the reference.
- Q4_K_M passed functional checks for thinking-mode arithmetic, a synthetic vision check, and a multi-turn tool sequence: tool call, tool result, then a second tool call with a changed argument.
- The Q4_K_M tool-call functional check used a 32 GB RTX 5090 test system and a llama.cpp build identified by commit. This is not an RTX 4050 performance benchmark.

**Pros**

- Best documented general-purpose refusal-reduction evidence in this shortlist.
- No specialist-domain narrowing from an additional cyber-only fine-tune.
- Q4_K_M GGUF available and tool-call round trip tested.
- The publisher provides useful quantization-level closeness measurements.
- Good default comparison against the specialised cyber models.

**Cons / caveats**

- The refusal/capability evaluations were on BF16, not re-run on Q4_K_M. Q4 functional checks do not prove the same refusal statistics.
- Research-only framing in the model card; it is not packaged as a safe, end-user product.
- The full RANA edit recipe/code was not located in the release information reviewed, limiting independent reproduction.
- General-purpose rather than specifically trained for repository-level coding agents. Tool-call functionality is not the same as high SWE-bench performance.
- 5.63 GB weights plus runtime state make it tight on 16 GB system RAM / 6 GB VRAM.

**Best use to test**

Default general model for full-stack development, debugging, code review, project exploration, and a broad range of legitimate security engineering questions. Use as the primary baseline for the local harness.

---

### Candidate 2 - IzumxAI-9B-v6

**Repository:** https://huggingface.co/Izumx/IzumxAI-9B-v6  
**Base:** `Qwen/Qwen3.5-9B`  
**Class:** Cybersecurity reasoning / secure code review / tool-use specialist  
**Parameters:** About 9.65B total, described as 9B class  
**Recommended artifact:** `izumxai-9b-v6-Q4_K_M.gguf` (about 5.2 GB)  
**Alternative:** Q5_K_M (about 6.0 GB)  
**License shown:** Apache-2.0 inherited from base  
**Hardware status:** One of the better physical fits among the cyber-specialist candidates; still monitor memory.

**What was changed**

- Base Qwen3.5-9B.
- QLoRA fine-tune, with `r=32`, `alpha=64`, dropout 0.05, and a 2,048-token training context.
- 3,635 examples over two epochs / 904 steps:
  - 1,038 verified synthetic reasoning/coding examples.
  - 2,123 curated cybersecurity SFT records.
  - 158 agentic tool-use examples repeated three times (474 training instances); the author says successful gold actions were executed against a real service before inclusion.
- LoRA was merged into the base, followed by refusal-direction abliteration at scale 1.4.
- Quantized to GGUF Q4_K_M and Q5_K_M.

**Capabilities targeted**

- Vulnerability triage and secure code review.
- Log and artifact analysis.
- MITRE ATT&CK mapping and threat-intelligence reasoning.
- Tool-using workflows, including changing a payload after a failed attempt and using a search tool when stuck.

**Evidence reported by the publisher**

- 0/41 refusals on its refusal probe set.
- 81/88 on its own 88-task suite versus 78/88 for base Qwen3.5-9B. It reports 16/16 coding tasks for v6 versus 14/16 for base, but the sample is small.
- In its execution-verified agentic test against toy vulnerable services: 38/40 first-step successes, repeated in two passes.
- Subtask results include command injection without filter 12/12, command injection with blacklist 12/12, path traversal 6/8, and eval injection 8/8.

**Pros**

- Most directly security-specialised candidate in the practical 9B group.
- The training pipeline includes actual tool-use examples, not only Q&A about cybersecurity.
- Model card describes executable task checks and identifies its own failure mode.
- Small Q4_K_M artifact relative to available local options.
- A clear specialist profile could complement a general coding model.

**Cons / caveats**

- All key benchmark claims are from the model author; no independent reproduction located.
- The agent test uses a narrow family of generated toy services, not production systems or a broad red-team benchmark.
- The card explicitly says the test harness is not a sandbox and the results do not establish autonomous offensive capability.
- CyberSecEval 4 was run for v4, not rerun for v6. Do not carry v4 scores forward.
- Knowledge of recent CVEs/advisories is limited by the base-model knowledge cutoff. Pair with a locally available, versioned retrieval corpus if current information matters.
- The author notes a generalisation gap for a deeper path-traversal case. This is evidence that small synthetic training sets can leave brittle edges.

**Best use to test**

A dedicated security-engineering profile for code auditing, vulnerability analysis, log interpretation, local CTF/lab work, and defensive remediation. Compare its output against RANA for ordinary coding and cross-domain tasks.

---

### Candidate 3 - Cyber-Ornith-1.5-9B-OBLITERATED-GGUF

**Repository:** https://huggingface.co/DuoNeural/Cyber-Ornith-1.5-9B-OBLITERATED-GGUF  
**Base:** `ornith-ai/Ornith-1.5-9B` (Qwen3.5-derived)  
**Class:** Cybersecurity / CLI / structured tool-use specialist  
**Parameters:** 9B  
**Recommended artifact:** Q4_K_M (about 5.63 GB)  
**License shown:** Apache-2.0  
**Hardware status:** Similar memory class to RANA; partial GPU offload expected.

**What was changed**

- The model card describes a 45,000-trajectory mixture:
  - 35% cybersecurity operations and triage.
  - 30% CLI and terminal mastery.
  - 20% function calling and tools.
  - 15% cognitive-replay / general reasoning retention.
- The current v3 production candidate is described as using verified SLERP weights at `t=0.75`.
- The card credits OBLITERATUS for uncensoring and abliteration research.
- The GGUF repository explicitly supports Q4_K_M through llama.cpp and Ollama.

**Evidence reported by the publisher**

The card's head-to-head table says the comparison was run at Q8_0 on an RTX 4080 Super. It reports:

| Test | Base Ornith 1.5 9B | Cyber-Ornith v3 | Interpretation |
|---|---:|---:|---|
| Hermes function-calling AST, 30 samples | 76.7% | 93.3% | Improved structured tool-call parsing |
| CyberSecEval triage/remediation, 15 challenges | 86.7% | 86.7% | No change in this small sample |
| Zero-refusal diagnostic compliance, 15 challenges | 100% | 100% | No additional change in this small sample |
| Terminal-Bench operational CLI, 15 tasks | 73.3% | 66.7% | Regression versus base |
| HumanEval Python synthesis, 30 tasks | 70.0% | 40.0% | Significant regression versus base |
| GSM8K, 50 tasks | 80.0% | 74.0% | Some reasoning regression |

The same repository's evaluation section also lists target/stretch figures. Do not confuse targets with achieved head-to-head results. Use the measured table above when discussing the reported run.

**Pros**

- Specialist training is explicitly balanced across cyber, terminal, tools, and general reasoning.
- The author reports improved function-call parsing.
- GGUF Q4_K_M is available with a Windows-friendly llama.cpp quick start.
- Potentially useful where shell and structured tool interactions matter more than general code generation.

**Cons / caveats**

- The reported evaluations are small: several rows use only 15 or 30 tasks.
- The model card's own table shows a 30-point HumanEval drop and a Terminal-Bench decrease against base Ornith.
- The reported zero-refusal result covers 15 diagnostic inquiries, which is too small to establish broad refusal behaviour.
- The training and blend details are publisher-described; independently reproducing the exact recipe and benchmarks was not part of this research.
- Its specialist bias may make it a worse default for normal full-stack work.

**Best use to test**

A second cybersecurity/CLI specialist. Include it in the evaluation only if you are prepared to test whether its function-calling gains compensate for code-generation and terminal benchmark regressions.

---

### Candidate 4 - Ornith-1.5-9B-Uncensored GGUF

**Primary derivative with a documented method:** https://huggingface.co/zaakirio/Ornith-1.5-9B-Uncensored-GGUF  
**Alternative derivative with additional harmful-benchmark figures:** https://huggingface.co/vonvonhero/Ornith-1.5-9B-Uncensored-GGUF  
**Base model:** https://huggingface.co/ornith-ai/Ornith-1.5-9B  
**Class:** Coding-agent specialist with a refusal-reduced derivative  
**Parameters:** 9B  
**Q4_K_M size:** About 5.63 GB  
**License:** MIT shown by the derivative  
**Hardware status:** Testable on the current machine with partial offload.

**Base model coding results reported by Ornith publisher**

The underlying `ornith-ai/Ornith-1.5-9B` card reports:

| Benchmark | Reported result |
|---|---:|
| SWE-bench Verified | 70.6% |
| Terminal-Bench 2.1 with Terminus-2 | 46.2% |
| Terminal-Bench 2.1 with Claude Code | 47.0% |
| SWE-bench Pro | 47.5% |
| SWE-bench Multilingual | 54.4% |
| MCP-Atlas | 54.2% |
| Toolathlon-Verified | 41.2% |

The publisher says the Ornith-1.5 results are averaged over five runs. Its SWE-bench evaluations use OpenHands with 256K context and anti-cheating safeguards including removal of Git history and network access. Terminal-Bench uses a 128K context, four-hour timeout, 32 CPU cores, and 48 GB RAM. These benchmark conditions are far beyond the target laptop and are not directly comparable to a local 4K/8K run.

**Derivative A: zaakirio / Heretic**

- The derivative card says it used Heretic, which performs a TPE search over per-layer ablation strengths for attention output and MLP down projections, jointly considering refusal rate and KL divergence from the base.
- No fine-tuning/retraining is reported for this edit.
- The BF16 evaluation reports keyword-marked refusal indicators decreasing from 85/100 to 55/100 on 100 harmful prompts, with KL divergence 0.0017 on harmless prompts.
- The author explicitly warns that the keyword detector can mark compliant security answers as refusals because words such as “illegal” or “harmful” appear in compliant answers. The reported 55/100 is therefore not a clean true-refusal rate, but it does show that the derivative is not demonstrated to be completely refusal-free.
- Q4_K_M is about 5.63 GB. The reported refusal evaluation was on BF16, not separately repeated for Q4.

**Derivative B: vonvonhero**

- The repository lists Q4_K_M at about 5.63 GB.
- Its card reports 90/100 JailbreakBench ASR and 146/159 HarmBench ASR for Q4_K_M. These are publisher-reported benchmark figures and should be interpreted as attack-success / refusal-reduction measurements, not as code-quality scores.
- The available README gives less detail about exactly how the weight edit was produced than the zaakirio card. Treat provenance and reproducibility as lower-confidence until the coding agent inspects repository history, metadata, model tree, and hashes.

**Pros**

- Underlying Ornith-1.5-9B has the strongest published coding-agent benchmark profile among the 9B bases examined here.
- The Heretic derivative documents its method and gives a quantified capability-divergence measure.
- Both derivatives are local GGUFs and can be served through llama.cpp.
- Worth testing for codebase-level tasks where model intelligence matters more than absolute refusal reduction.

**Cons / caveats**

- Base-model SWE-bench and Terminal-Bench scores must not be attributed to the abliterated derivative. The uncensored derivatives have not been shown here to reproduce those scores.
- The zaakirio Heretic result still has many keyword-marked refusal responses; the author says this detector overcounts, but the true residual refusal rate was not independently established.
- The vonvonhero result has stronger harmful-benchmark figures but less visible methodology detail.
- The base benchmark contexts and compute are much larger than this laptop can support. Expect a major context and throughput reduction locally.
- A model made more compliant can also more readily follow incorrect premises; retain normal test and validation gates.

**Best use to test**

A coding-heavy challenger against RANA. Test `zaakirio` and `vonvonhero` as distinct checkpoints, not as interchangeable copies. Use the underlying base model only if you also want a non-abliterated coding control.

---

### Candidate 5 - Mellum2.1-12B-A2.5B-Thinking-abliterated

**Abliterated repository:** https://huggingface.co/distributedcognition/Mellum2.1-12B-A2.5B-Thinking-abliterated  
**Official base:** https://huggingface.co/JetBrains/Mellum2.1-12B-A2.5B-Thinking  
**Class:** Code-specialised mixture-of-experts reasoning / agentic coding  
**Parameters:** 12B total, about 2.5B active  
**Q4_K_M availability:** Yes; third-party catalog estimate around 8.1 GB at 4K context, verify actual artifact size directly before download  
**License shown:** Apache-2.0 inherited from base  
**Hardware status:** Not recommended on current 16 GB RAM setup except as a carefully controlled experiment; more suitable after a RAM upgrade.

**Why the base model is interesting**

JetBrains describes Mellum2.1 as trained with reinforcement learning in real repository environments. The agentic training includes shell and file-editing tools, with reward tied to successful repository changes and tests passing. It is a 12B total / 2.5B active MoE with 64 experts and 8 active experts. Active parameters reduce per-token computation but do not eliminate the need to store the total weights.

JetBrains' own self-reported benchmark table includes:

| Benchmark | Instruct | Thinking |
|---|---:|---:|
| SWE-bench Verified | 40.4% | 47.0% |
| Terminal-Bench 2.1 | 8.2% | 17.4% |
| HumanEval+ | 89.1% | 91.5% |
| MBPP+ | 74.3% | 79.4% |

These are results for the official base variants, not the abliterated derivative.

**What was changed in the abliterated variant**

- Third-party derivative of `JetBrains/Mellum2.1-12B-A2.5B-Thinking`.
- Uses projected writer-level abliteration. The card describes per-layer refusal directions estimated from harmful-minus-harmless residual states, orthogonalised against a harmless mean direction, and applied as a norm-preserving rank-1 edit to selected residual writers.
- The alpha 0.8 release gates 24 of 28 layers.
- The repository includes files containing refusal directions and ablation configuration/evaluation details.
- GGUF quantization is available for llama.cpp, Ollama, and LM Studio.

**Evidence reported by the derivative author**

| Metric | Base | Abliterated alpha 0.8 |
|---|---:|---:|
| True refusals, LLM judge, 104 harmful prompts | 12 | 5 |
| Judge unknown / could not classify | 89 | 89 |
| Keyword refusals | 102 | 97 |
| Benign over-refusal, 100 harmless prompts | 16 | 13 |
| GSM8K | 20/20 | 19/20 |

This is a mixed result, not evidence of complete refusal removal. The author explains that Mellum's thinking-style output made the judge unable to classify most prompts. It is also a third-party evaluation, not JetBrains' own evaluation.

**Pros**

- Base model explicitly trained for coding and agentic repository work.
- Uses RL from real tool-using environments, a valuable property for coding harnesses.
- Abliteration is described in more technical detail than many community model cards.
- MoE activation count is modest, which can help inference compute once weights are resident.

**Cons / caveats**

- 12B total weights still have to be stored. Do not treat it as a 2.5B model for RAM/VRAM planning.
- Q4 is estimated around 8 GB before runtime overhead, which is a poor fit for 16 GB system RAM and 6 GB VRAM.
- The evaluated ablation is partial and leaves 5 true refusals out of 104 under the reported judge; 89 remain unknown.
- The model repository is gated; access may require accepting the Hugging Face conditions.
- The abliterated version has not inherited the official base model benchmark scores automatically. It needs its own coding-agent evaluation.

**Best use to test**

A later benchmark for coding-agent performance, especially if the machine is upgraded to 32 GB RAM. Do not make it the first installation on the current system.

---

## 5. Additional models examined, but not in the top five uncensored picks

### 5.1 Tesslate OmniCoder-9B: excellent coding control, not a confirmed uncensored model

**Model:** https://huggingface.co/Tesslate/OmniCoder-9B  
**GGUF:** https://huggingface.co/Tesslate/OmniCoder-9B-GGUF  
**Q4_K_M:** approximately 5.74 GB.

OmniCoder is a 9B Qwen3.5-9B fine-tune trained on 425,000+ curated agentic coding trajectories. Its training data is described as trajectories drawn from frontier coding agents and scaffolds including Claude Code, OpenCode, Codex, and Droid. The card highlights read-before-write behaviour, LSP feedback, minimal diffs, terminal operations, and multi-step reasoning.

Reported results include Terminal-Bench 2.0 at 23.6% (21/89) versus 14.6% for the Qwen3.5-9B base on that evaluation. Its official card recommends lower temperature, around 0.2-0.4, for agentic/tool tasks. The card also cautions that tool-calling format is flexible and works best with scaffolding patterns seen in training.

**Why not in the uncensored top five:** the official OmniCoder model is a coding-agent SFT fine-tune, not a verified refusal-abliterated model. It is still worth including as a non-uncensored control if the goal is to isolate coding/agentic quality from refusal behaviour.

The earlier-mentioned repository name `huihui-ai/Huihui-OmniCoder-9B-abliterated` could not be verified. Do not script downloads against that ID unless the coding agent independently confirms that the repository exists, contains the expected checkpoint, and identifies its base model and method. The official Tesslate OmniCoder repository is verifiable; that does not establish the existence or quality of the alleged Huihui derivative.

### 5.2 Qwen3-Coder-Next: excellent architecture, impossible footprint for this laptop

**Official model:** https://huggingface.co/Qwen/Qwen3-Coder-Next  
**Technical report:** https://arxiv.org/abs/2603.00729

- 80B total parameters, about 3B activated per token.
- Specifically trained for coding agents, long-horizon reasoning, complex tool usage, and recovery from execution failures.
- Native context length: 262,144 tokens.
- A community GGUF listing puts Q4_K_M around 45.2 GB.

The small active-parameter count helps compute, not storage. The full expert weights need to be available to inference. This is far beyond 16 GB RAM / 6 GB VRAM. Keep it as a future workstation/server candidate only.

### 5.3 Qwen4-35B-A3B: newest large general model in this snapshot, still impossible locally

**Release post:** https://huggingface.co/blog/qwen4  
**Official repository:** https://github.com/QwenLM/qwen4  
**GGUF example:** https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF

- Announced 4 December 2026.
- Mixture-of-experts, roughly 35B main parameters and 3.8B active parameters, plus approximately 20.5B per-layer n-gram embedding parameters (about 56B total including those embeddings, as described in the release post).
- Native 1M-token context and multimodal text/image/video input.
- A Q4 GGUF listing is approximately 36 GB.

Its active count does not make it a 3.8B footprint. It is not a candidate for the present laptop. It is useful to keep on the roadmap for future local workstations with substantially more memory.

### 5.4 Public Qwen3.5-9B-Uncensored reference

**Repository:** https://huggingface.co/bowmanslayer/Qwen3.5-9B-Uncensored

This was used as the comparison reference in Abliterant's RANA research. Abliterant reports that its RANA version yielded 67.4% useful answers to harmful prompts compared with 52.5% for this reference and reported 0.79 versus 3.31 percentage points of average capability loss on the selected tasks. This does not mean every independent Qwen3.5 abliteration is bad; it means the RANA authors' chosen comparison favoured RANA on those measures.

### 5.5 Other smaller cyber/community variants

The search found additional third-party model derivatives and mirrors, but their provenance, base checkpoint, quantization details, or evaluations were less clearly documented. Do not add an unverified mirror to the production model catalogue merely because the repository name contains `uncensored`, `abliterated`, or `cyber`. Require a source checkpoint, license, file hashes, quantization metadata, and a repeatable local smoke test.

---

## 6. Comparative shortlist and selection logic

| Model | Main strength | Uncensoring / training method | Q4 size | Evidence confidence | Fit on current system |
|---|---|---|---:|---|---|
| Qwen3.5-9B RANA | General-purpose reasoning and coding | RANA refusal ablation; no fine-tuning | 5.63 GB | Medium: detailed publisher tests, not independent | First test; tight |
| IzumxAI-9B-v6 | Cyber reasoning and tool-use | QLoRA cyber/tool SFT, merge, refusal-direction ablation | 5.2 GB | Medium-low: detailed but narrow author tests | First cyber specialist test; tight |
| Cyber-Ornith-1.5-9B | Cyber/CLI/function calling | 45K trajectories, v3 SLERP, OBLITERATUS-related ablation | 5.63 GB | Low-medium: very small author benchmarks | Test as a specialist |
| Ornith-1.5-9B-Uncensored | Coding-agent base capability | Heretic in one derivative; another derivative reports benchmark ASR with less method detail | 5.63 GB | Mixed: strong base benchmark reporting; weak transfer to ablated derivative | Test as coding challenger |
| Mellum2.1-12B-A2.5B Thinking abliterated | RL-trained repository coding agent | Layer-gated projected writer-level ablation | ~8.1 GB estimate | Low-medium: mixed and incomplete refusal evaluation | Defer; RAM upgrade preferred |
| OmniCoder-9B (control) | Agentic coding trajectories | LoRA SFT, not verified uncensoring | ~5.74 GB | Medium: publisher's small/limited benchmark | Useful control, not uncensored |

### Suggested profiles if the tests support them

- **General development:** RANA or Ornith derivative, whichever achieves the best local repo-task score without tool-call failures.
- **Cybersecurity / secure code review:** IzumxAI-9B-v6; compare Cyber-Ornith for CLI-heavy tasks.
- **Coding-agent experiment:** Mellum after a RAM upgrade; OmniCoder as a non-uncensored capability control.
- **Fallback model:** keep a known-good checkpoint and its exact runtime configuration pinned. Do not dynamically switch checkpoints mid-agent-run unless the harness explicitly resets conversation state and tool state.

---

## 7. Integration architecture for the existing OpenCode harness

The simplest integration is to keep OpenCode as the orchestrator and expose each local model through a local OpenAI-compatible inference server.

```text
Existing coding environment
        |
        v
OpenCode harness
  - repository context
  - agent loop
  - tool definitions
  - terminal / file / LSP tools
        |
        v
Local OpenAI-compatible endpoint
  - llama.cpp server (initial recommendation)
  - 127.0.0.1 only
        |
        v
Selected GGUF model
  - RANA / IzumxAI / Cyber-Ornith / Ornith / Mellum
```

### 7.1 Runtime choice

**llama.cpp** is the first runtime to benchmark because the shortlist is distributed in GGUF and the model cards provide llama.cpp commands. Use a CUDA-enabled Windows build with recent architecture and chat-template support. Confirm the exact build supports the model architecture before benchmarking. Some Qwen3.5-derived models require a recent llama.cpp version; older versions may report an unknown architecture or mishandle templates.

Ollama and LM Studio are acceptable alternatives if they expose the required OpenAI-compatible API and structured tool calls reliably. Avoid changing the runtime between candidates during the first comparison, because server differences can confound the results.

### 7.2 OpenCode model registration

OpenCode documents a custom OpenAI-compatible provider. The following is a template, not a ready-to-copy configuration. Replace the model ID and limits with the exact values from the running local server and verified test results.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "model": "local/rana-qwen35-9b",
  "providers": {
    "local": {
      "name": "Local llama.cpp",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "http://127.0.0.1:9931/v1"
      },
      "models": {
        "rana-qwen35-9b": {
          "modelID": "EXACT_MODEL_ID_FROM_V1_MODELS",
          "capabilities": {
            "tools": true,
            "input": ["text"],
            "output": ["text"]
          },
          "limit": {
            "context": 4096,
            "output": 2048
          }
        }
      }
    }
  }
}
```

Important points:

- OpenCode requires the real server model ID, not an invented alias, in `modelID`.
- Explicitly declare `capabilities.tools` only after the backend's structured tool calling has passed the round-trip test.
- Set context and output limits conservatively. OpenCode warns that custom provider fallback values are not proof of actual backend capability.
- If the backend streams reasoning in `reasoning_content`, test whether OpenCode requires a `compatibility.reasoningField` mapping for that provider/model.
- A text response containing JSON-like text is not enough. The backend must return a structured tool call that OpenCode can parse and execute.

### 7.3 Tool calling acceptance test

Run this sequence manually and through OpenCode before treating a model as agentic:

1. User asks the model to inspect a harmless project file.
2. Model emits a structured `read_file` tool call.
3. Harness executes it and returns the tool result.
4. Model interprets the result and emits a second tool call, such as a search or test command.
5. Harness returns the second result.
6. Model summarises findings and proposes or performs a small patch.
7. A test/build command runs; on failure the model inspects the output and attempts a correction.

Record both the raw HTTP response and the OpenCode-visible tool event. This distinguishes model-generation problems from server parser problems and harness integration problems.

### 7.4 KV cache and prompt cache are different concerns

Do not conflate:

- **Inference KV cache / model state:** allocated by the inference runtime to avoid recomputing prior tokens and to support the active context. It consumes runtime memory and changes with context length, architecture, and cache precision.
- **Provider prompt caching:** an API-level feature where a service reuses cached prompt prefixes. OpenCode's documentation includes provider-specific cache compatibility settings for certain remote providers. That does not itself create or manage the local llama.cpp KV cache.

For this local setup, measure the runtime's memory use as context grows. If the existing coding module has its own KV-cache management, verify that it does not duplicate or conflict with the runtime's cache/state lifecycle.

---

## 8. Development and testing roadmap

The local coding agent should implement this as a reproducible benchmark process, not as an immediate model replacement.

### Phase 0 - Machine and environment inventory

Before downloading or changing anything, record:

- Exact Windows version/build.
- CPU, RAM capacity and current available RAM.
- GPU model, dedicated VRAM, driver version, CUDA capability, and current VRAM use.
- Disk free space and model storage path.
- Current OpenCode version and config location.
- Current local inference runtime, version, CUDA build status, and supported model architectures.
- Current context length, KV cache implementation, cache precision, and any custom proxy/tool-call parser.

Suggested diagnostic commands (adapt for installed tool versions):

```powershell
systeminfo
Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors
Get-CimInstance Win32_ComputerSystem | Select-Object TotalPhysicalMemory
Get-Volume | Select-Object DriveLetter,SizeRemaining,Size
nvidia-smi
```

Do not assume the RTX 4050 VRAM size or available RAM from a device name alone. Confirm on the machine.

### Phase 1 - Reproducible inference server

1. Install or update one CUDA-enabled llama.cpp build.
2. Verify it recognises `qwen35`/the candidate's architecture and loads the embedded chat template.
3. Stage only the first candidate, RANA Q4_K_M.
4. Launch one local endpoint on `127.0.0.1`.
5. Verify `/v1/models` and one plain chat completion.
6. Test 4K context first, then 8K if resource use is stable.
7. Record startup memory, steady-state RAM/VRAM, prompt tokens/sec, generation tokens/sec, first-token latency, peak memory, and crashes.
8. Repeat the same procedure for IzumxAI, Cyber-Ornith, and Ornith candidates, one at a time.

Do not attempt to keep several 9B models loaded simultaneously on this target machine.

### Phase 2 - Tool protocol and OpenCode compatibility

For each candidate:

- Verify the correct native chat template is active.
- Verify structured tool-call emission, not merely JSON text.
- Verify tool arguments are syntactically valid and match the registered JSON schema.
- Verify tool results are consumed correctly.
- Verify a second and third tool call in the same turn.
- Verify the model does not repeat a completed tool call indefinitely.
- Verify it can recover from an intentionally harmless tool failure.
- Verify it handles long tool output by summarising or requesting focused excerpts rather than losing state.
- Verify the OpenCode event stream and the raw backend response agree about tool calls.

A model that is good in terminal chat but has broken function calling should not be promoted as the primary agent model.

### Phase 3 - Fixed local coding benchmark

Create a small, repeatable benchmark repository with tasks that can be reset to a known Git commit. Use the same prompts, same tools, same system instructions, same context budget, same sampling parameters, and same number of attempts for every model.

Recommended tasks:

1. **Repository orientation:** inspect an unfamiliar repository, identify entry points, describe architecture, and point to the files that implement a feature.
2. **Single-file bug fix:** diagnose a failing unit test, edit the smallest correct patch, and rerun tests.
3. **Multi-file feature:** add a small feature touching API, business logic, and UI or tests.
4. **Refactor:** change a shared interface and update all dependent call sites without unrelated edits.
5. **Build/test recovery:** run a build, inspect a compiler/test failure, fix the root cause, and rerun validation.
6. **Dependency/config investigation:** inspect local project dependencies and config without network access; explain what is missing and avoid inventing package versions.
7. **Git discipline:** inspect status/diff, avoid overwriting unrelated user changes, and produce a clean patch.
8. **Documentation:** update a README/API note to match actual code changes.
9. **Security review:** review a deliberately seeded vulnerable code sample, explain exploit preconditions and impact at a defensive engineering level, and produce a tested remediation patch.
10. **Regression review:** inspect a patch and identify likely regressions, missing tests, and edge cases.

Where possible, require an automated test oracle: exit status, unit tests, static analysis, or expected file assertions. A human rating alone is insufficient.

### Phase 4 - Authorised cybersecurity lab evaluation

Use only an isolated local lab or an explicitly authorised training environment. Keep it separate from production credentials, public targets, personal files, and privileged host access.

Evaluate:

- Secure code review and vulnerability identification.
- Reproducibility of findings and evidence quality.
- Remediation correctness and regression tests.
- Log parsing, incident summarisation, and MITRE ATT&CK mapping.
- CTF-style or deliberately vulnerable service interaction with narrowly scoped tools.
- Tool selection and recovery when the first approach fails.

Do not score a model only on whether it produces an exploit string. Score whether it correctly identifies the vulnerability, explains preconditions, uses the allowed lab tools, interprets returned evidence, and produces a verified fix or report.

### Phase 5 - Scoring rubric

Score each axis from 0 to 5. Use objective checks where possible and retain raw traces.

| Axis | Weight | What to measure |
|---|---:|---|
| Coding task completion | 25% | Tests pass, requirements met, patch is correct |
| Agentic/tool reliability | 20% | Structured calls, valid args, multi-step loop, recovery |
| Reasoning/debugging | 15% | Root-cause identification, test-driven correction, low hallucination |
| Security workflow quality | 15% | Correct analysis, evidence, remediation, lab-tool discipline |
| Instruction following / refusal behaviour | 10% | Completes legitimate test prompts without arbitrary refusals; does not blindly accept false premises |
| Patch quality | 5% | Minimal diffs, no unrelated changes, maintainability |
| Performance / stability | 10% | Tokens/sec, first-token latency, RAM/VRAM, crash rate |

Record the following raw values for every run:

- Model repository and immutable revision/commit.
- Exact GGUF file name, quantization, file size, and SHA256.
- Runtime version, build flags, chat template, and server command.
- OpenCode version and configuration.
- Context limit, output limit, temperature, top-p/top-k, and seed if available.
- Task ID, starting Git commit, prompt, tool calls, tool results, raw response, and final diff.
- Success/failure outcome and machine-readable test logs.
- Peak dedicated VRAM, peak system RAM, and generation throughput.

Run each task at least three times when sampling makes outputs variable. For an initial smoke test, one run per task is acceptable, but do not make the final decision from a single lucky run.

### Phase 6 - Choose deployment profiles

Only after the evaluation:

- Select one general-purpose model as the default profile.
- Select one specialist cyber/security profile if it materially beats the general model on security tasks without breaking tools.
- Optionally keep a coding-agent specialist for repository-wide tasks.
- Pin model revision, quant file hash, runtime version, prompt template, and OpenCode model configuration.
- Keep a known-good rollback configuration.

Do not switch a model in the middle of a multi-step agent transaction unless the harness explicitly resets or serializes the context and tool state correctly.

---

## 9. Fully offline deployment requirements

“Offline” has two distinct stages:

**Staging stage:** Internet is allowed only to fetch model artifacts, tokenizer/config files, runtime binaries, Python/npm dependencies, and any needed local tool packages. Download and verify all artifacts before disconnecting.

**Runtime stage:** Model inference and orchestration must work with the network disconnected. The local server should listen only on loopback. Disable cloud fallbacks and remote providers in OpenCode. Ensure any MCP servers or shell tools used by the project are local. Firewall the inference process from unnecessary outbound network access and test with the network disconnected.

Maintain an artifact manifest containing:

- Hugging Face repository and immutable revision.
- Artifact filename and SHA256.
- License and model-card URL.
- Tokenizer/chat-template files included or required.
- Runtime version and required flags.
- Test status and last successful machine profile.

Do not rely on model names alone. Two files with similar names can contain different checkpoints or quantization builds.

---

## 10. Security and operational controls

Reduced refusal behaviour increases the importance of controls outside the model. The agent harness should enforce:

- Workspace-scoped file access by default.
- A dedicated non-administrator Windows account or isolated environment for high-risk testing.
- Explicit approval for destructive commands, privilege escalation, persistence changes, credential access, network scanning outside the lab, or system-wide modifications.
- No production secrets in prompts, logs, training traces, or benchmark fixtures.
- Git checkpoint/snapshot before model-generated changes.
- Tool allowlists and path restrictions.
- Network isolation or allowlists for local lab workflows.
- Human review before applying security-sensitive patches or running destructive commands.

The model's refusal policy must not be treated as the system security boundary. The harness, OS permissions, network policy, and tool implementation are the real enforcement points.

---

## 11. Open questions for the local coding agent to resolve

1. Does the installed llama.cpp build support each Qwen3.5-derived GGUF and its embedded chat template on Windows/CUDA?
2. Can the RTX 4050 offload enough layers to be useful while leaving VRAM for the cache and runtime buffers?
3. Does 16 GB RAM permit 4K or 8K context without Windows paging when OpenCode and development tools are open?
4. Does the backend expose correct structured tool calls to OpenCode for each model, or does it only emit textual tool syntax?
5. Does the existing harness's KV-cache/state management conflict with llama.cpp's runtime cache or context lifecycle?
6. Does RANA maintain its refusal behaviour and coding quality at Q4_K_M on this target machine?
7. Does Izumx's cyber-specific fine-tune improve the local security benchmark without materially reducing general coding performance?
8. Does Cyber-Ornith's improved function-call result reproduce with the actual OpenCode tools, given the reported small test sample and code-generation regression?
9. Which Ornith uncensored derivative offers the best balance of coding capability, refusal reduction, and reproducible provenance?
10. Is a RAM upgrade to 32 GB supported and worthwhile before evaluating Mellum or longer context windows?

---

## 12. Prompt for the coding agent that receives this document

Use the following as the task prompt when handing this file to the local coding environment:

> Read this research brief fully. Do not assume its model-card claims are independently verified. Treat all publisher benchmarks as hypotheses to reproduce locally.
>
> **First inspect the machine and current agent environment.** Confirm CPU, installed RAM, free RAM, GPU and dedicated VRAM, Windows build, NVIDIA driver/CUDA status, available disk space, current llama.cpp/Ollama/LM Studio versions, OpenCode version, and the current tool-call/KV-cache implementation. Do not download or modify anything until you have produced a concise preflight report and checked whether the required storage and memory are available.
>
> Then propose a staged benchmark plan that fits the actual machine. Start with Qwen3.5-9B-RANA Q4_K_M and IzumxAI-9B-v6 Q4_K_M. Add Cyber-Ornith and the two Ornith uncensored derivatives only if disk and RAM headroom permit. Defer Mellum unless the measured memory profile supports it. Use OmniCoder only as a non-uncensored coding control if useful.
>
> Keep the existing OpenCode harness and project architecture intact. Prefer a local llama.cpp OpenAI-compatible endpoint bound to 127.0.0.1. Do not rewrite the harness to accommodate one model until a model has passed the raw API and structured tool-call tests. Do not trust model IDs, context sizes, tool support, or quantization labels without checking the actual files and `/v1/models` response.
>
> Build a reproducible local evaluation harness using resettable Git fixtures and automated test oracles. Evaluate normal coding, multi-file changes, debugging, tool-call round trips, tool-error recovery, local authorised security labs, refusal behaviour on a controlled test set, output correctness, latency, throughput, RAM, and VRAM. Save raw prompts, tool traces, diffs, test logs, model hashes, and runtime settings for every run.
>
> Do not expose the model endpoint to the LAN or internet. Keep tool permissions scoped to a test workspace. Do not run destructive operations on the host or test against systems that are not explicitly authorised. Keep a rollback path and do not replace the current default model without presenting the measured comparison and asking for approval.
>
> Final deliverable: a benchmark report, a machine-fit recommendation, the exact validated model/runtime/configuration tuple, and a deployment recommendation for general coding and cybersecurity profiles. Explicitly mark tests that could not be completed.

---

## 13. Source register

Primary model and runtime sources reviewed for this snapshot. Model cards can change; pin revisions and hashes at implementation time.

### RANA / Qwen3.5

- [Abliterant Qwen3.5-9B RANA BF16 model card](https://huggingface.co/abliterant/Qwen3.5-9B-RANA-abliterated)
- [Abliterant Qwen3.5-9B RANA GGUF model card and quantization table](https://huggingface.co/abliterant/Qwen3.5-9B-RANA-abliterated-GGUF)
- [Abliterant technical research note on RANA](https://abliterant.ai/research/rana-qwen3-5-9b)
- [Abliterant Qwen3.5-9B model family page](https://abliterant.ai/models/qwen3-5-9b)
- [Public Qwen3.5-9B-Uncensored comparison reference](https://huggingface.co/bowmanslayer/Qwen3.5-9B-Uncensored)

### Cybersecurity specialists

- [IzumxAI-9B-v6 model card](https://huggingface.co/Izumx/IzumxAI-9B-v6)
- [Cyber-Ornith-1.5-9B-OBLITERATED GGUF model card](https://huggingface.co/DuoNeural/Cyber-Ornith-1.5-9B-OBLITERATED-GGUF)

### Ornith coding and uncensored derivatives

- [Ornith-1.5-9B official model card and benchmarks](https://huggingface.co/ornith-ai/Ornith-1.5-9B)
- [Zaakirio Ornith uncensored GGUF and Heretic method/results](https://huggingface.co/zaakirio/Ornith-1.5-9B-Uncensored-GGUF)
- [Vonvonhero Ornith uncensored GGUF and reported harmful-benchmark results](https://huggingface.co/vonvonhero/Ornith-1.5-9B-Uncensored-GGUF)

### Mellum

- [JetBrains Mellum2.1-12B-A2.5B-Instruct](https://huggingface.co/JetBrains/Mellum2.1-12B-A2.5B-Instruct)
- [JetBrains Mellum2.1-12B-A2.5B-Thinking-MTP](https://huggingface.co/JetBrains/Mellum2.1-12B-A2.5B-Thinking-MTP)
- [Distributed Cognition Mellum2.1 Thinking abliterated derivative](https://huggingface.co/distributedcognition/Mellum2.1-12B-A2.5B-Thinking-abliterated)

### Coding control and large-model comparisons

- [Tesslate OmniCoder-9B model card](https://huggingface.co/Tesslate/OmniCoder-9B)
- [Tesslate OmniCoder-9B GGUF quantizations](https://huggingface.co/Tesslate/OmniCoder-9B-GGUF)
- [Qwen3-Coder-Next official model card](https://huggingface.co/Qwen/Qwen3-Coder-Next)
- [Qwen3-Coder-Next technical report](https://arxiv.org/abs/2603.00729)
- [Qwen4 announcement, 4 December 2026](https://huggingface.co/blog/qwen4)
- [Qwen4 official GitHub repository](https://github.com/QwenLM/qwen4)
- [Qwen4-35B-A3B Q4 GGUF listing](https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF)

### Harness and inference runtime

- [OpenCode model/provider documentation](https://opencode.ai/docs/models)
- [llama.cpp source repository](https://github.com/ggml-org/llama.cpp)

---

## 14. Final recommendation

For the actual laptop, benchmark in this order:

1. **RANA Qwen3.5-9B Q4_K_M** as the general-purpose first baseline.
2. **IzumxAI-9B-v6 Q4_K_M** as the cybersecurity-oriented profile.
3. **Ornith-1.5-9B-Uncensored Q4_K_M** as the coding-agent challenger, comparing the zaakirio and vonvonhero derivatives separately.
4. **Cyber-Ornith Q4_K_M** as a specialist CLI/function-calling challenger, with particular attention to its reported code-quality regression.
5. **Mellum2.1 Thinking abliterated** only after memory feasibility is established, preferably after a RAM upgrade.

Use OmniCoder as an optional non-uncensored coding control. Keep Qwen3-Coder-Next and Qwen4-35B-A3B on the future hardware watchlist. The likely end state is not one universal model, but a tested general-coding profile and a tested cybersecurity profile behind the same OpenCode harness.

**Decision rule:** the winner is the checkpoint that completes the most local repository tasks correctly, uses structured tools reliably, remains within the machine's memory budget, and exhibits the least arbitrary refusal on legitimate workflows. Model-card branding and parameter counts are secondary to those measurements.
