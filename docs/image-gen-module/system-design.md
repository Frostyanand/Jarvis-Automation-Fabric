
# Jarvis Image Generation Engine
## System Design and Architecture Reference

**Document status:** Architecture proposal  
**Project:** Jarvis-Automation  
**Primary objective:** Best achievable image quality, with modular model selection, adaptive hardware execution, iterative quality assurance, and distributed-worker compatibility.

---

# 1. Vision and design philosophy

The Jarvis Image Generation Engine is an independent visual-generation microservice. It accepts structured visual tasks from a master agent, plans the appropriate generation and post-processing workflow, executes that workflow using one or more registered models, evaluates the result, performs bounded refinement where necessary, and returns the final artifact with metadata and a quality report.

It must support:

- Text-to-image generation, from simple prompts to complex, multi-subject scenes.
- Photorealistic images, portraits, environments, product photography, illustrations, and concept art.
- Logos, icons, stickers, UI assets, and transparent-background images.
- Text-heavy designs, posters, signs, labels, and other typography-dependent compositions.
- Natural-language image editing and region-specific inpainting.
- Multi-reference composition, identity/style guidance, and visual consistency.
- Structural control through pose, depth, edges, sketches, segmentation, and other supported conditions.
- Upscaling, restoration, face/hand refinement, background removal, matting, and other specialist operations.
- Iterative generation, critique, targeted correction, and final quality verification.

The engine must not assume that every task should use the same model or the same post-processing chain.

## 1.1 Core principles

1. **Quality before speed:** Generation time is secondary to achieving the requested result, within the hardware and time limits supplied for a job.
2. **Capability-based routing:** Select models according to the task they perform well, not merely their size or popularity.
3. **Hardware independence:** The module must run on low-end systems, the developer's RTX 4050, and higher-end GPUs without changing the master-facing interface.
4. **Modular execution:** Models, inference backends, evaluators, and post-processors must be replaceable components.
5. **Sequential resource management:** Expensive stages should run in a controlled sequence, with memory released between stages where possible.
6. **Evidence-driven selection:** Model recommendations are starting candidates. Local benchmark results determine the actual recommended configurations.
7. **Bounded autonomous refinement:** The engine should improve outputs intelligently but must not enter endless generation/editing loops.
8. **Reproducibility:** Preserve prompts, model versions, seeds, settings, intermediate artifacts, and measurements.
9. **Distributed readiness:** A job must be executable by a compatible worker on another machine without changing the request contract.
10. **No unnecessary processing:** Post-processing is conditional. A stage must have a reason to run and must not damage already-correct content.

---

# 2. High-level architecture

The system is divided into logical layers. These layers should communicate through stable internal contracts rather than direct dependencies on a particular model or ComfyUI workflow.

```text
                    JARVIS MASTER BRAIN
                            |
                Structured Image Request
                            |
              +-------------v-------------+
              |      API / Job Gateway     |
              | CLI | MCP | HTTP | Events  |
              +-------------+-------------+
                            |
              +-------------v-------------+
              |     Request Orchestrator   |
              | Validation | Task Routing  |
              | Policy | Approval | Queue  |
              +-------------+-------------+
                            |
              +-------------v-------------+
              |    Visual Planning Layer   |
              | Prompt Compiler            |
              | Workflow Planner           |
              | Model/Capability Selector |
              | Quality Planner            |
              +-------------+-------------+
                            |
              +-------------v-------------+
              |       Model Registry       |
              | Models | Quantizations     |
              | Backends | Licenses        |
              | Hardware Requirements      |
              +-------------+-------------+
                            |
              +-------------v-------------+
              |    Runtime Coordination    |
              | Core Allocator Integration |
              | Worker Selection           |
              | Memory / Device Validation |
              +-------------+-------------+
                            |
              +-------------v-------------+
              |     Inference Execution    |
              | ComfyUI | Diffusers        |
              | Other Registered Backends |
              +-------------+-------------+
                            |
              +-------------v-------------+
              |     Image Production       |
              | Candidates | Editing       |
              | Inpainting | Control       |
              | Composition | Refinement   |
              +-------------+-------------+
                            |
              +-------------v-------------+
              |   Quality & Post-Process   |
              | VLM | OCR | Detectors       |
              | Detailers | Upscalers      |
              | Matting | Color / Finishing|
              +-------------+-------------+
                            |
              +-------------v-------------+
              |     Artifact Manager      |
              | Versions | Metadata        |
              | Hashes | Final Output      |
              +-------------+-------------+
                            |
                 Result + QA Report
                            |
                     JARVIS MASTER
```

The architecture has two important boundaries:

- **The master brain decides what it wants.** It may formulate a structured prompt, express constraints, select a quality policy, request particular capabilities, or explicitly nominate models and processing stages.
- **The image engine decides how to execute it.** It resolves compatible models, backends, resource requirements, and processing steps. It reports what it actually did.

The master should not need to understand ComfyUI node IDs, model-specific loader details, or GPU memory management.

---

# 3. Public interfaces and service operation

The engine must be independently usable and callable by other Jarvis components.

## 3.1 Supported entry points

| Interface | Purpose |
|---|---|
| Headless CLI | Local testing, scripting, automation and standalone operation |
| HTTP API | Service-to-service integration and remote workers |
| MCP server | Tool discovery and invocation by agentic systems |
| Internal Python interface | Direct use by compatible local components |
| Future Electron UI | Interactive generation, settings, previews and approvals |

These interfaces should all invoke the same orchestration and job-management layer. They must not implement separate generation logic.

## 3.2 Service modes

**Standalone mode:** The engine runs using its own local configuration and hardware profile. It can generate images without the master brain.

**Master-controlled mode:** The master submits a structured request, receives progress events, and obtains the final result.

**Distributed-worker mode:** The engine's coordinator sends an executable job to a compatible remote worker. The worker performs the requested work and returns artifacts and measurements.

**Interactive mode:** The future Electron UI submits jobs, displays progress, exposes available models and workflows, and allows approval or refinement.

## 3.3 Job lifecycle

Every operation is represented as a job with a unique ID.

Recommended lifecycle states:

- `accepted`
- `validating`
- `planning`
- `waiting_for_resources`
- `loading_model`
- `generating`
- `evaluating`
- `refining`
- `post_processing`
- `awaiting_approval`
- `finalizing`
- `completed`
- `failed`
- `cancelled`

The service must support:

- Submit job.
- Retrieve job status.
- Subscribe to progress events.
- Cancel job.
- Approve or reject a checkpoint.
- Retrieve candidates and intermediate results when permitted.
- Retrieve the final artifact and metadata.
- Resume a recoverable job after a worker interruption, where its state and artifacts permit it.

Progress should report meaningful stages and measured values, not just an arbitrary percentage. For example, `evaluating` can report that OCR verification is underway, while `post_processing` can identify the active upscaler.

---

# 4. Structured request contract

The engine should accept a model-independent request. The following is a conceptual contract, not a final implementation schema.

## 4.1 Request sections

**Task definition**

- Task type: text-to-image, edit, inpaint, multi-reference, control-guided generation, transparent asset, upscale/restore, or variation.
- Natural-language description.
- Explicit requirements and constraints.
- Negative constraints, where supported by the selected model.
- Output dimensions, aspect ratio, format, and transparency requirements.

**Input assets**

- Reference image paths or asset IDs.
- Optional masks.
- Optional control images, sketches, pose maps, depth maps, edge maps, or segmentation maps.
- Reference roles, such as identity reference, product reference, composition reference, or style reference.

**Generation policy**

- Quality profile.
- Candidate count or candidate budget.
- Preferred model, model family, or automatic selection.
- Preferred backend, if any.
- Maximum execution time.
- Resource budget or required worker capabilities.
- Seed, when reproducibility is required.

**Quality policy**

- Critic enabled/disabled.
- Required checks.
- Quality thresholds.
- Maximum targeted edit rounds.
- Maximum full regeneration rounds.
- Preservation policy for edits and restoration.

**Post-processing policy**

- Automatic, explicitly selected, or disabled.
- Required operations.
- Prohibited operations.
- Target output resolution.
- Face/detail refinement policy.
- Background removal or alpha policy.
- Color and finishing preferences.

**Approval policy**

- Autonomous execution.
- Approval after initial candidates.
- Approval before substantial edits.
- Approval before final delivery.

## 4.2 Important distinction: requirements versus suggestions

The contract must distinguish between:

- **Hard requirements:** Must be satisfied or the job must report a failure or limitation.
- **Soft preferences:** Should be optimized when possible.
- **Suggested workflow:** The master recommends a processing route but permits the engine to improve it.
- **Explicit workflow:** The master asks for particular models or stages. The engine should follow them unless they are incompatible, unsafe, unavailable, or outside the granted resource budget.

This prevents the planner from silently sacrificing important requirements.

## 4.3 Response contract

The response should include:

- Job ID and terminal status.
- Final artifact location and format.
- Dimensions and alpha-channel information.
- SHA-256 hash.
- Model and backend actually used.
- Model quantization and version.
- Final compiled prompt and generation settings.
- Seed and reproducibility metadata.
- Candidate count and selected candidate.
- Post-processing stages executed.
- Critic findings and corrections performed.
- Unresolved requirements or known limitations.
- Measured peak VRAM and RAM.
- Stage durations and total execution time.
- Worker identity and hardware profile, for distributed execution.

A successful response must not imply that every requested property was achieved. It should distinguish verified requirements from uncertain or failed ones.

---

# 5. Visual planning and prompt compilation

The master brain will translate vague instructions into a detailed structured prompt. The image engine should still have a prompt compiler because different models may respond best to different prompt structures.

## 5.1 Prompt compilation responsibilities

The compiler should preserve the user's actual intent while making the description more executable.

It should identify:

- Main subject and defining attributes.
- Environment and background.
- Composition and camera framing.
- Subject placement and relative scale.
- Lighting and shadow direction.
- Materials, surfaces, and textures.
- Color palette and contrast.
- Camera/lens characteristics where relevant.
- Style and realism requirements.
- Text content and exact spelling.
- Object count and spatial relationships.
- Reference-image roles.
- Things that must not change during editing.

It should not add arbitrary visual details merely to make the prompt longer.

## 5.2 Model-specific prompt adapters

The internal prompt representation should be model-independent. A model adapter converts it into the format expected by the chosen model.

For example:

- Long descriptive prose for models that respond well to natural-language captions.
- Structured JSON-like layouts for models trained around structured design descriptions.
- Explicit text-region and layout descriptions for typography-heavy work.
- Separate edit instructions and preservation constraints for image-editing models.

The compiled prompt, original prompt, and model-specific prompt must all be retained.

## 5.3 Prompt validation

Before generation, check:

- Contradictory instructions.
- Missing required text.
- Ambiguous object counts.
- Conflicting reference roles.
- Impossible dimensions or unsupported capabilities.
- Important constraints that the selected model cannot reliably enforce.

If a hard requirement cannot be guaranteed by the selected model, the planner should choose another workflow or report the limitation.

---

# 6. Task taxonomy and routing

The engine should expose capabilities rather than tie tasks to a single model.

| Task | Expected capabilities |
|---|---|
| Text-to-image | Natural-language generation, composition and style |
| Photorealistic generation | Realistic subjects, lighting, materials and environments |
| Text-heavy design | Exact text, layout, spacing and typography verification |
| Logo and icon design | Shape, geometry, transparency and vector finishing |
| Image editing | Instruction following and preservation of unchanged regions |
| Inpainting | Masked-region modification |
| Multi-reference composition | Combining subject, style, product and identity references |
| Structural conditioning | Pose, depth, edge, sketch and layout guidance |
| Transparent assets | Native alpha generation or reliable matting |
| Upscale and restoration | Resolution enhancement and detail recovery |
| Variation | Alternative interpretations while preserving selected properties |

The router should be able to chain multiple capabilities. A poster request, for example, may require image generation, typography placement, OCR verification, and final compositing. It should not be forced through a single text-to-image model if a hybrid workflow is more reliable.

## 6.1 Logos and exact typography need a special rule

Image models have improved substantially at text rendering, but generated text is not a deterministic typesetting system.

For exact brand names, slogans, labels, UI text, or legal copy, the preferred workflow should be:

1. Generate the visual background, symbol, or composition.
2. Generate or refine the text-bearing region if the model handles it well.
3. Verify the actual text with OCR.
4. Where exact spelling and layout are mandatory, render the text through a deterministic vector or typography layer.
5. Composite the text into the design.
6. Inspect alignment, spacing, contrast, and legibility.

For logos, the engine should support a vector-output path. A raster image can be a concept or preview, but a production-ready logo often needs SVG or another editable vector representation. Do not promise that a diffusion model alone will produce a geometrically clean, editable logo.

---

# 7. Model registry and model selection

The engine must support multiple model families, variants, quantizations, and specialized models.

## 7.1 Registry responsibilities

Every registered model should have a machine-readable model card containing:

- Model ID and display name.
- Version and source.
- Model architecture and component list.
- Supported task capabilities.
- Input requirements and supported reference count.
- Supported resolutions and aspect ratios.
- Text encoder, transformer/denoiser, and VAE requirements.
- Supported precision and quantization variants.
- Measured and estimated VRAM/RAM requirements by execution stage.
- Supported inference backends.
- Supported operating systems and hardware.
- Default generation settings.
- Prompt format and model-specific adapter.
- License identifier, restrictions, and source URL.
- Known limitations.
- Benchmark results by hardware profile.
- Installation and verification instructions.

The registry must distinguish between **estimated**, **tested**, and **verified** hardware compatibility.

## 7.2 Initial candidate models

These are candidates for evaluation, not hard-coded winners.

| Model | Initial role | Important considerations |
|---|---|---|
| FLUX 3 Image Klein | Primary general-purpose candidate | Strong generation/editing and reference capabilities; quantization and staged memory execution must be tested |
| Qwen-Image-2.1 Turbo | Quality and editing challenger | Strong text/design and editing potential; encoder memory pressure and non-commercial license restrictions |
| Z-Image Turbo | Efficient general-generation candidate | Apache 2.0 according to supplied research; benchmark photorealism, prompt adherence and diversity |
| FLUX.2 Klein 4B | Compact alternative | Useful candidate for lower-memory systems |
| Ideogram 4 | Typography/design specialist | High-end hardware and license restrictions need consideration |
| Ming-Image-0.2-Design | Design-specialist candidate | Evaluate for graphics and transparent assets; hardware demands are high |
| H3-Image | High-end editing candidate | Hardware and territorial licensing restrictions require verification |

The supplied research places Qwen-Image-2.1 and FLUX 3 Image Klein close together on some independent leaderboards, with overlapping confidence intervals among several leading open models. The correct conclusion is not that one universally wins. It is that they deserve direct, task-specific benchmarking. <FileCite ref_id="turn4file1" />

The older model survey contains recommendations for earlier model generations. Those are useful as historical fallback candidates, but the newer December 2026 research should guide the initial modern-model shortlist. <FileCite ref_id="turn4file5" />

## 7.3 Licensing must be a first-class registry field

Do not infer commercial permission from the words "open weights" or "open source".

The supplied research identifies different restrictions across the candidate families, including non-commercial restrictions for Qwen-Image-2.1 and different terms for FLUX and specialist models. The registry must store the actual license and link to its current terms. The installer should warn or block a configuration when the intended use conflicts with the license.

Personal experimentation does not automatically grant permission for client or commercial deployment.

---

# 8. Inference backend architecture

The engine should have a backend abstraction. A backend executes a planned model workflow, but it must not own task routing, quality policy, or artifact management.

## 8.1 Recommended initial backend strategy

**Primary: ComfyUI headless**

Use ComfyUI as the initial execution harness because it has a mature node ecosystem, model support, reusable workflows, an HTTP submission interface, and WebSocket progress reporting.

The orchestration layer should submit API-format workflow graphs, track job IDs, receive progress, retrieve outputs, and handle failures.

ComfyUI workflows must be versioned and tested. Custom nodes and model loaders must be treated as dependencies with their own compatibility and license checks.

**Secondary: Hugging Face Diffusers**

Use Diffusers for model families or execution paths where it offers better support, memory control, or a more reliable implementation. Initially, this should be an experimental or specialist backend rather than a second production implementation of every workflow.

**Future: stable-diffusion.cpp**

Evaluate this as a lean backend for GGUF-oriented and lower-resource deployments, especially where Python/ComfyUI overhead is undesirable. It should be integrated only for models and features it actually supports.

## 8.2 Backend interface

All backends should expose equivalent conceptual operations:

- Validate model/workflow compatibility.
- Load model components.
- Execute generation or editing.
- Report progress.
- Cancel execution where supported.
- Return output artifacts.
- Report errors and resource measurements.
- Unload model components and clean up.

The orchestrator should not care whether the job ran through ComfyUI, Diffusers, or a future backend.

## 8.3 Do not assume every backend supports every model

The model registry must explicitly record compatibility between model, quantization, backend, operating system, and task. A model should not appear as installable merely because its checkpoint can be downloaded.

---

# 9. Hardware profiling and resource coordination

The core runtime allocator remains the single authority for system-level resource allocation. The image engine must request resources from it rather than implement a competing allocator.

## 9.1 Hardware profiler

At setup and job execution, collect:

- GPU vendor, model, VRAM capacity and available VRAM.
- Driver and CUDA/runtime compatibility.
- System RAM and available RAM.
- CPU model, core count and relevant instruction support.
- Storage capacity and available model/artifact space.
- OS and architecture.
- Installed inference backends and their versions.
- Existing model installations and quantizations.
- Measured performance from previous local benchmark runs.

Hardware classification should be descriptive, not restrictive. A system should not be forced into a weak tier simply because it has a certain VRAM number.

## 9.2 Target development machine

Initial target:

- NVIDIA RTX 4050 Laptop GPU, 6 GB VRAM.
- Intel i7-13700HX.
- 16 GB system RAM.
- Approximately 7–8 GB RAM expected to be available for the image engine after other processes are suspended.
- Windows 11.

The actual free memory must be measured at runtime. The expected 7–8 GB is a planning assumption, not a guaranteed allocation.

## 9.3 Staged model execution

The supplied research proposes sequential stage eviction to reduce peak memory:

1. Load the text/VLM encoder.
2. Encode the prompt and reference inputs.
3. Release the encoder where the resulting conditioning data permits it.
4. Load the image transformer/denoiser.
5. Perform latent generation.
6. Release the transformer.
7. Load the VAE decoder.
8. Decode, using tiled decoding where supported and beneficial.
9. Release model resources.

This is a promising approach for the 4050, but it must be validated for each model and backend. Some pipelines retain tensors or model components that make a clean stage boundary impossible. The implementation must measure real peak memory and prove that eviction occurred.

The research's estimated peak figures of approximately 4.65–4.88 GB VRAM and 5.30–5.45 GB RAM are hypotheses to test, not deployment guarantees. <FileCite ref_id="turn4file1" /> <FileCite ref_id="turn4file0" />

## 9.4 Allocator interaction

The image engine should request a resource lease containing the requirements for the planned stage or job.

Conceptually, the lease must identify:

- Job ID.
- Required GPU and VRAM budget.
- Required RAM budget.
- Worker/process identity.
- Lease expiry and heartbeat.
- Cancellation signal.
- Recovery and cleanup state.

The exact schema must be taken from the existing Jarvis core allocator. It has not yet been finalized here, so this document does not prescribe an invented allocator API.

The image engine must:

1. Request resources.
2. Wait until the allocator grants the lease.
3. Confirm the granted budget is compatible with the plan.
4. Execute the stage.
5. Release loaded models and temporary tensors.
6. Verify the worker is no longer holding the resources.
7. Release the lease.

If a worker crashes, the engine must not report successful cleanup until the process is terminated and the allocator's resource state is reconciled.

## 9.5 Sequential execution and concurrency

Initial policy: one active GPU-heavy image job per GPU.

Candidates, critic evaluation, detailers, and upscalers should generally execute sequentially on a 6 GB GPU. Running a VLM critic alongside a generation transformer is likely to create unnecessary memory pressure.

CPU-only tasks such as metadata processing and some image operations may run independently if they do not interfere with the resource budget.

---

# 10. Quality profiles and candidate generation

Quality profiles should define policies, not fixed model choices.

| Profile | Behaviour |
|---|---|
| Draft | One candidate, minimal processing, quick feedback |
| Standard | One or two candidates, basic evaluation and conditional enhancement |
| Studio | Multiple candidates, detailed evaluation, targeted refinement and final QA |

The default for quality-oriented autonomous jobs should be Studio, subject to the granted resource budget and user-configured limits.

## 10.1 Candidate strategy

A quality-first job should not blindly generate dozens of images.

Recommended process:

1. Generate a small initial candidate set sequentially.
2. Evaluate each candidate against the request.
3. Select the best candidate using task-specific criteria.
4. Refine only the selected candidate when a targeted correction is appropriate.
5. Regenerate only when the candidate has a fundamental failure.
6. Run final verification after all edits and post-processing.

On the 4050, the candidate count should be configurable. A practical initial Studio policy is two or three candidates, not simultaneous batches.

The planner should be allowed to skip candidate generation when the task is a precise edit or restoration operation where one controlled result is preferable.

---

# 11. Quality evaluation and autonomous refinement

This is one of the most important parts of the engine. The quality loop should be a structured decision process, not an LLM repeatedly saying whether it likes an image.

## 11.1 Evaluation components

**Vision-language critic**

Checks semantic alignment, composition, visible attributes, style, and whether the output appears to satisfy the instruction.

**OCR**

Checks exact text, spelling, legibility, and text-region presence.

**Object detection**

Checks required object presence, count, and approximate location. Do not rely on a VLM alone to count objects.

**Face and hand analysis**

Detects faces and hands and identifies areas that may need refinement. A detector should not automatically trigger a generative face replacement.

**Image similarity**

For edits, compares protected regions against the original image. LPIPS, SSIM, or other appropriate measures can help identify unwanted changes, but the selected metric must match the task.

**Preference and aesthetic scorers**

HPS, ImageReward, PickScore, or similar systems can be benchmarked as ranking signals. They should not be treated as universal truth or as replacements for requirement verification.

## 11.2 Structured critic output

The critic should return machine-readable findings, for example:

- Requirement ID.
- Pass, fail, or uncertain.
- Evidence or image region.
- Severity.
- Suggested correction.
- Whether correction is possible through local editing.
- Whether full regeneration is preferable.

The critic must not silently rewrite the user's requirements.

## 11.3 Decision engine

The quality controller chooses among:

- `accept`: all mandatory requirements are satisfied to the configured threshold.
- `targeted_refine`: one or more local defects can be corrected.
- `regenerate`: fundamental composition or semantic failure.
- `request_approval`: a configured checkpoint requires human input.
- `report_limitation`: the model cannot reliably satisfy a hard requirement.

The controller should cap correction rounds. Initial defaults:

- Maximum two targeted correction rounds.
- Maximum one full regeneration after the initial candidate set.
- Configurable per-job limits.
- Stop early when the acceptance criteria are met.

These are starting policies for testing, not immutable limits.

## 11.4 Preservation-aware editing

For image edits, define a preservation policy:

- **Strict:** Preserve all areas outside the intended edit region as closely as possible. Appropriate for product images, logos, and existing designs.
- **Balanced:** Allow small surrounding changes where needed to make the edit coherent.
- **Creative:** Permit broader reinterpretation and generative reconstruction.

The engine should preserve the original image and every intermediate revision. A successful edit must not overwrite the source.

---

# 12. Post-processing subsystem

Post-processing must be a capability-driven pipeline. The planner chooses stages based on the request, model output, and measured quality issues.

Each post-processing operation should declare:

- What it does.
- Supported inputs and output formats.
- Required model or dependency.
- VRAM/RAM requirements.
- Whether it is generative or deterministic.
- Whether it can alter identity, geometry, text, or fine detail.
- Whether it supports masks or tiled execution.
- Supported hardware and backends.
- Quality/performance benchmark results.

## 12.1 Initial post-processing capabilities

| Capability | Candidate technology | When to use |
|---|---|---|
| Conventional upscaling | Real-ESRGAN | Lightweight enlargement and enhancement |
| High-quality restoration | SeedVR2 | When the image needs substantial restoration and resources permit |
| Face refinement | Impact Pack FaceDetailer or compatible face inpainting | Only when detected face quality is deficient |
| Background removal | BiRefNet, RMBG, SAM-based workflows | Transparent assets and cutouts |
| Segmentation | SAM-family or compatible segmentation models | Object isolation and region-specific operations |
| Detail refinement | Masked inpainting or specialist detailers | Specific defective regions |
| Color correction | Deterministic image-processing operators | When color or exposure requires correction |
| Film grain and finishing | Configurable finishing operators | Only when the requested style benefits from them |
| Typography compositing | SVG/vector and raster compositing | Exact text and clean design layouts |

The supplied research identifies Real-ESRGAN as a lightweight fallback, SeedVR2 as a more advanced restoration candidate, FaceDetailer for local face refinement, and BiRefNet/RMBG/SAM-family tools for cutouts and segmentation. These should be integrated as optional capabilities and benchmarked on the target hardware. <FileCite ref_id="turn4file1" />

## 12.2 Important quality safeguards

- Do not apply face restoration to every image.
- Do not add film grain to every image to disguise synthetic appearance.
- Do not use generative upscaling when exact product details or text must be preserved.
- Do not let face refinement alter identity without detection and review.
- Do not upscale an image if the result becomes less faithful to the original.
- Do not run every available enhancement model simply because it is installed.

Every stage must be evaluated for whether it improved the result.

## 12.3 Post-processing planner

The planner should be able to expose its proposed chain to the master brain.

For example, a request for a realistic portrait may produce:

1. Generate candidate portraits.
2. Evaluate face structure, composition, and lighting.
3. Refine a defective face region only if necessary.
4. Upscale if the requested output resolution requires it.
5. Run final visual inspection.

A transparent logo may instead produce:

1. Generate the symbol or design.
2. Extract or construct the vector form.
3. Generate a clean alpha mask.
4. Verify transparent edges and geometry.
5. Export SVG and PNG where appropriate.

The engine must be able to explain why a stage was selected or skipped.

---

# 13. Hardware-adaptive setup and model installation

The first-run setup process should discover the machine and present the user with compatible options.

## 13.1 Setup sequence

1. Detect OS, CPU, RAM, GPU, VRAM, drivers, CUDA/runtime, and available storage.
2. Detect installed inference backends.
3. Run basic hardware and dependency checks.
4. Determine which model/backend/quantization combinations are compatible.
5. Display recommended configurations, grouped by capability and resource requirements.
6. Show estimated storage, memory requirements, license terms, and known limitations.
7. Let the user select one or more models.
8. Download the required checkpoints and dependencies.
9. Verify checksums where available.
10. Run a smoke test for each selected configuration.
11. Run a small benchmark and save the resulting hardware profile.

The installer must not force the user into a single weak or powerful model.

## 13.2 Model installation states

Each model should have an explicit state:

- Available for download.
- Downloading.
- Installed.
- Dependencies missing.
- Compatibility unverified.
- Smoke test passed.
- Benchmark completed.
- Disabled.
- Failed installation.

The user should be able to install multiple models and switch between them without changing the master-facing API.

## 13.3 Hardware compatibility is measured, not guessed

The engine should maintain separate fields for:

- Theoretical minimum requirements.
- Vendor-reported requirements.
- Community-reported requirements.
- Locally measured requirements.
- Verified stable configuration.

The local benchmark should override generic estimates for the same hardware and software configuration.

---

# 14. Distributed worker architecture

Distributed execution should be designed into the contracts now, even if the first implementation is local-only.

## 14.1 Coordinator and worker model

**Coordinator:** Accepts jobs, plans workflows, selects workers, tracks state, aggregates results, and returns the final response.

**Worker:** Advertises capabilities, accepts compatible jobs, executes the assigned stages, and returns artifacts and measurements.

A worker should not need the full master brain. It needs the job specification, required assets, compatible models, and execution instructions.

## 14.2 Worker capability advertisement

A worker should report:

- Worker ID and software version.
- OS and architecture.
- GPU model, VRAM, driver and runtime.
- CPU and RAM.
- Available disk space.
- Installed models and quantizations.
- Supported backends and operations.
- Measured benchmark profile.
- Current availability and resource load.
- License/usage constraints where relevant.

The coordinator should select a worker based on compatibility, expected quality, available resources, and policy.

## 14.3 Distributed job execution

1. Coordinator validates the request.
2. Planner identifies the required model and workflow stages.
3. Worker selector finds compatible workers.
4. Coordinator dispatches the job and required assets.
5. Worker validates its local environment.
6. Worker requests its local runtime resources.
7. Worker executes the task and reports progress.
8. Worker returns artifacts, metadata, and measurements.
9. Coordinator verifies the result and stores it.
10. Coordinator continues remaining stages or returns the completed result.

Initially, a complete image job can run on one worker. Later, stages may be distributed across workers if the transfer and coordination overhead is justified.

For example, a high-memory machine could generate the image, while another worker performs OCR or background removal. This should be an optimization, not a requirement.

## 14.4 Distributed reliability

Support:

- Heartbeats.
- Worker timeouts.
- Job cancellation.
- Retry policies.
- Idempotent job identifiers.
- Artifact checksums.
- Version compatibility checks.
- Recovery after worker disconnection.
- Explicit handling of partial outputs.

Large reference images and final artifacts should be transferred through an artifact mechanism, not embedded in ordinary progress messages.

---

# 15. Artifact management and reproducibility

Every job should have a persistent record.

Suggested conceptual layout:

```text
image-generation/
├── models/
│   ├── registry/
│   ├── checkpoints/
│   ├── encoders/
│   ├── vae/
│   └── postprocessors/
├── backends/
│   ├── comfyui/
│   ├── diffusers/
│   └── stable-diffusion-cpp/
├── workflows/
│   ├── generation/
│   ├── editing/
│   ├── inpainting/
│   ├── typography/
│   ├── control/
│   └── restoration/
├── jobs/
│   └── job_id/
│       ├── request/
│       ├── candidates/
│       ├── intermediate/
│       ├── evaluations/
│       ├── final/
│       └── metadata/
├── benchmarks/
├── profiles/
├── logs/
└── configuration/
```

This is a logical layout, not a final filesystem commitment. It must be reconciled with the existing Jarvis repository conventions.

Each job should preserve:

- Original request.
- Compiled prompt.
- Model/backend/quantization.
- Model and workflow versions.
- Seed and generation settings.
- Candidate outputs.
- Evaluation reports.
- Refinement history.
- Post-processing history.
- Final artifact and hash.
- Resource measurements.
- Worker identity.

Retention should be configurable. Temporary tensors and caches should be cleaned up after execution; final outputs and required provenance should be retained according to policy.

---

# 16. Benchmark and evaluation programme

The benchmark suite is the mechanism by which we decide what is actually good. Online leaderboards help identify candidates, but local results determine which configurations we recommend.

## 16.1 Benchmark categories

Create a controlled prompt suite covering:

1. Photorealistic people and portraits.
2. Complex multi-subject scenes.
3. Environments, architecture, and landscapes.
4. Product photography and materials.
5. Logos, icons, and graphic design.
6. Exact typography and text-heavy layouts.
7. Transparent assets and cutouts.
8. Multi-reference composition.
9. Natural-language image editing.
10. Inpainting and region preservation.
11. Pose, depth, and structural control.
12. Upscaling and restoration.

Start with approximately 60 carefully designed prompts, then expand toward 100 or more. Each task should include explicit expected properties and failure conditions.

## 16.2 Evaluation dimensions

| Dimension | Evaluation method |
|---|---|
| Prompt adherence | Requirement checklist and VLM evaluation |
| Photorealism | Human comparison and suitable image-quality scorers |
| Composition | Structured visual review and human preference |
| Typography | OCR exact-match and layout inspection |
| Object presence/count | Object detector and targeted checks |
| Editing preservation | Region similarity and protected-area comparison |
| Reference consistency | Visual comparison against reference assets |
| Aesthetic preference | HPS/ImageReward/PickScore candidates and human ratings |
| Robustness | Failure rate, malformed outputs, OOMs and repeatability |
| Performance | Stage time, total time, peak VRAM and peak RAM |
| Pipeline contribution | Before/after comparison for each processing stage |

No single score should determine the winner. CLIP similarity, preference scorers, OCR, and human evaluation measure different things.

## 16.3 Benchmark discipline

For every comparison:

- Use the same prompt and reference inputs.
- Record exact model and checkpoint versions.
- Record quantization and backend versions.
- Record generation settings and seeds.
- Save every output.
- Measure resource use at each stage.
- Compare raw generation against the finished pipeline.
- Repeat selected tests to measure variance.
- Record failures and limitations, not just successful outputs.

The benchmark system should produce a report by task category and hardware profile. It should be possible for a model to rank first for typography and second for photorealism rather than being assigned one misleading universal rank.

## 16.4 Benchmark outputs

The benchmark database should answer:

- Which model is best for a given task?
- Which quantization offers the best quality/resource trade-off?
- Which backend is most reliable?
- Which post-processing stage actually improves quality?
- What is the measured peak memory?
- How long does each stage take?
- Which models fail on specific requirements?
- Which configurations are stable on the RTX 4050?
- Which configurations are suitable for weaker or stronger workers?

---

# 17. Reliability, safety and failure handling

The engine must be robust enough to operate unattended.

## 17.1 Failure categories

- Invalid request.
- Unsupported task or model capability.
- Missing input asset.
- Missing model or dependency.
- License/configuration conflict.
- Worker unavailable.
- Allocator lease denied or expired.
- Model load failure.
- CUDA out-of-memory.
- Inference failure.
- Post-processing failure.
- Critic/evaluator unavailable.
- Artifact corruption.
- Cancellation or timeout.

## 17.2 Recovery rules

- Do not retry deterministic validation failures.
- On OOM, clean up and retry only with an explicitly compatible lower-memory configuration.
- Do not silently switch to a model that cannot satisfy the required capabilities.
- If a post-processing stage fails, preserve the last valid artifact and report the failed stage.
- If evaluation is unavailable, mark the output as unverified rather than pretending QA passed.
- If a worker disconnects, reconcile its job state and artifacts before retrying.
- Preserve intermediate outputs so recovery does not always require starting from scratch.

## 17.3 Resource cleanup

Every stage must have a cleanup path. A job must not finish while retaining an active GPU lease or orphaned model process.

A worker process should be isolated sufficiently that a CUDA failure, memory leak, or incompatible custom node cannot crash the master brain.

---

# 18. Security and dependency management

The engine will download and execute third-party model weights, Python packages, custom nodes, and workflows. This needs explicit controls.

- Pin backend versions and custom-node revisions.
- Track model and dependency sources.
- Verify hashes when publishers provide them.
- Keep model licenses and notices.
- Avoid automatic installation of arbitrary custom nodes from untrusted sources.
- Validate workflow files before execution.
- Keep worker processes isolated from unrelated system resources.
- Restrict remote-worker access to the assets and operations needed for the job.
- Authenticate remote coordinator/worker communication.
- Avoid exposing unrestricted filesystem paths or shell execution through MCP.
- Keep API credentials and network secrets outside job metadata and logs.

ComfyUI and its custom nodes must be audited separately. The license of a model does not determine the license of the inference framework or its extensions.

---

# 19. Initial implementation phases

The architecture should be implemented incrementally. Each phase must leave behind a working, testable system.

## Phase 1: Service foundation

Build the job gateway, CLI, job lifecycle, event reporting, artifact handling, model registry interface, and a placeholder backend.

**Exit criteria:** A job can be submitted, validated, tracked, cancelled, and returned through the CLI and service API without needing a real image model.

## Phase 2: Hardware and allocator integration

Implement hardware discovery, resource requests, lease lifecycle, worker isolation, cleanup, and measurements.

**Exit criteria:** The engine can request resources from the real core allocator, execute a controlled test workload, and prove that resources are released correctly.

## Phase 3: First inference backend and model

Integrate headless ComfyUI and the first selected general-purpose model configuration.

**Exit criteria:** Text-to-image works through the public request contract, progress is reported, artifacts are saved, and the worker survives repeated jobs.

## Phase 4: Model registry and multi-model routing

Add the initial model candidates and model-specific adapters. Run the benchmark suite and record measured compatibility.

**Exit criteria:** The engine can select between installed models based on task capability and hardware compatibility, with the selection visible in the job report.

## Phase 5: Editing and reference workflows

Add natural-language editing, multi-reference composition, inpainting, and structural conditioning where supported.

**Exit criteria:** Each supported task has a validated workflow, test inputs, and known limitations.

## Phase 6: Quality evaluation loop

Integrate the VLM critic, OCR, object detection, candidate ranking, acceptance policy, and bounded refinement.

**Exit criteria:** The engine can detect a failed requirement, choose a sensible correction path, and stop when acceptance criteria are met or the retry budget is exhausted.

## Phase 7: Post-processing subsystem

Add conditional upscaling, restoration, face refinement, segmentation, matting, typography compositing, and finishing capabilities.

**Exit criteria:** Each stage has before/after benchmark evidence, a capability declaration, and safeguards against unwanted image changes.

## Phase 8: Setup and model management

Build hardware probing, model selection, downloads, dependency checks, license notices, smoke tests, and model switching.

**Exit criteria:** A new user can install the engine, select compatible models, and run a verified sample without manually reconstructing the environment.

## Phase 9: MCP and distributed workers

Add MCP tool definitions, worker registration, capability discovery, job dispatch, remote artifact transfer, and recovery.

**Exit criteria:** The master can discover the engine's capabilities and execute a job on a compatible remote worker using the same request contract.

## Phase 10: Electron UI

Build the Windows interface over the existing service API.

**Exit criteria:** The UI can configure models, submit jobs, view progress, inspect candidates, approve checkpoints, and retrieve final outputs without implementing its own inference logic.

---

# 20. Initial recommended engineering decisions

| Area | Decision |
|---|---|
| Product shape | Independent image-generation microservice |
| Public contract | Model-independent structured request/response |
| Interfaces | CLI, HTTP, MCP; future Electron UI |
| Execution | Isolated worker process |
| Primary initial backend | Headless ComfyUI |
| Secondary backend | Diffusers for validated specialist paths |
| Low-resource backend | Evaluate stable-diffusion.cpp |
| Model strategy | Multiple models selected by capability |
| Model installation | User-selectable after hardware profiling |
| Hardware authority | Existing Jarvis core runtime allocator |
| GPU concurrency | One GPU-heavy job at a time initially |
| Memory strategy | Stage-based execution and measured eviction |
| Prompting | Master LLM plus model-specific prompt adapters |
| Quality loop | Candidate evaluation, targeted correction, bounded regeneration |
| QA | VLM plus OCR, detectors and task-specific metrics |
| Post-processing | Conditional capability registry |
| Distributed support | Coordinator/worker contracts from the beginning |
| Evaluation | Local benchmark suite and measured hardware profiles |
| Artifact handling | Versioned candidates, intermediates, metadata and final outputs |

---

# 21. Important architectural constraints and unresolved decisions

These are deliberate open items, not omissions to be filled with guesses.

1. **Core allocator contract:** We need the actual allocator API, lease schema, and lifecycle before implementing resource coordination. The image engine must integrate with it rather than invent a parallel authority.
2. **VLM evaluator:** Determine whether the master brain already has a suitable image-capable VLM. If not, select a dedicated evaluator based on quality, memory, license, and backend compatibility.
3. **Stage eviction feasibility:** Verify which candidate models and backends support the proposed encoder/transformer/VAE separation. Some may require a custom staged execution adapter.
4. **Initial model selection:** Benchmark FLUX 3 Image Klein, Qwen-Image-2.1 Turbo, Z-Image Turbo, and FLUX.2 Klein 4B on the actual target machine.
5. **Typography path:** Select OCR and vector-compositing tools and define when generated text is acceptable versus when deterministic text rendering is mandatory.
6. **Post-processing selection:** Benchmark Real-ESRGAN, SeedVR2, FaceDetailer, and segmentation/matting candidates independently before making them default stages.
7. **Acceptance thresholds:** Define task-specific quality thresholds from benchmark results rather than inventing one universal score.
8. **Artifact retention:** Decide how long candidates and intermediate files should remain available.
9. **Distributed transport:** Select the asset-transfer and worker-authentication approach when the wider Jarvis networking architecture is ready.
10. **Licensing policy:** Confirm whether the engine is strictly for personal experimentation or may eventually be used for client/commercial work. This affects model availability and redistribution rules.

---

# 22. Definition of done

The engine should not be considered complete merely because it can generate an image.

A mature release should satisfy all of the following:

- The master brain can discover its capabilities and submit a structured job.
- The same job contract works through CLI, MCP, and HTTP.
- The engine selects among installed models based on capability and hardware.
- The user can install and switch between model configurations.
- The engine runs within the resource lease granted by the core allocator.
- Jobs report meaningful progress and can be cancelled.
- Generation, editing, references, inpainting, typography, and restoration are supported through validated workflows.
- The quality controller can evaluate outputs and perform bounded corrections.
- Post-processing is conditional and evidence-based.
- Final artifacts include reproducibility metadata and an honest QA report.
- The engine recovers safely from OOMs, backend errors, and worker failures.
- A compatible remote worker can execute a job without changing the master-facing interface.
- Benchmark results document quality, memory, latency, and failure rates for each supported configuration.

**Final architectural position:** Build a stable orchestration and capability layer first, then add models and processing stages as independently testable components. The system's long-term value should come from its ability to choose, combine, evaluate, and improve visual-generation tools, not from being permanently attached to whichever model happens to lead a leaderboard today.