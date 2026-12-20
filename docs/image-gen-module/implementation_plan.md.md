# Jarvis Image Generation Engine
# Implementation Master Plan for Antigravity

**Project:** Jarvis-Automation  
**Module:** Image Generation Engine  
**Document type:** Implementation specification and phase-gated execution plan  
**Implementation target:** Windows x64 initially, with hardware-adaptive support for other compatible systems  
**Primary development hardware:** Intel i7-13700HX, NVIDIA RTX 4050 Laptop GPU (6 GB VRAM), 16 GB RAM, approximately 7–8 GB expected available RAM during dedicated image-engine execution  
**Primary objective:** Best achievable image quality through modular model selection, intelligent workflow planning, iterative quality improvement, and conditional post-processing.

**Current implementation scope:**
- Standalone image-generation service.
- Headless CLI.
- HTTP service interface.
- MCP server.
- Multiple model families and quantizations.
- Multiple inference backends where justified.
- Hardware profiling and integration with the existing Jarvis core runtime allocator.
- Automated setup and model installation.
- Full quality evaluation and refinement pipeline.
- Comprehensive real functional tests and model benchmarks.
- No Electron UI in this implementation.
- No intra-module distributed execution, remote worker registry, or image-stage distribution.

---

# PART A: MANDATORY EXECUTION INSTRUCTIONS FOR ANTIGRAVITY

## A1. Your role

Act as the lead software architect, senior Python/ML engineer, inference engineer, QA engineer, and integration engineer responsible for implementing the complete Jarvis Image Generation Engine.

You are expected to inspect the existing Jarvis-Automation repository, understand its architecture and conventions, implement this module, execute it, test it against real models, evaluate actual generated images, identify defects, fix them, and produce a verified final implementation.

This is not a prototype, proof of concept, or demonstration-only implementation.

The expected deliverable is a functional, modular, thoroughly tested image-generation service that can be independently invoked and later integrated into the Jarvis master brain.

## A2. Non-negotiable engineering rules

### Rule 1: Do not advance through phases without passing their gates

The project is divided into sequential implementation phases.

For every phase:

1. Inspect the existing repository and relevant dependencies.
2. Understand the phase objectives.
3. Prepare an implementation checklist.
4. Implement the phase.
5. Run formatting, linting, static analysis, and type/interface checks appropriate to the chosen language.
6. Run unit tests.
7. Run integration tests using actual installed dependencies.
8. Run functional tests against real services and real model execution wherever the phase requires them.
9. Run regression tests for previously completed functionality.
10. Inspect the generated reports and artifacts.
11. Fix failures.
12. Repeat the relevant test suite.
13. Produce a phase completion report.
14. Only advance when every mandatory gate passes.

Do not interpret code completion as phase completion.

### Rule 2: No fake success

The following are prohibited:

- Mocking the image-generation backend and reporting generation tests as passed.
- Returning placeholder images from a fake inference implementation.
- Fabricating VRAM or RAM measurements.
- Fabricating model benchmark scores.
- Marking a model as tested because its checkpoint downloaded successfully.
- Treating a workflow JSON validation as proof that the workflow executes.
- Treating an HTTP 200 response as proof that the generated image is correct.
- Using pre-existing sample images as newly generated outputs.
- Reporting skipped tests as passed.
- Silently substituting another model after a failure.
- Generating synthetic benchmark results to fill missing entries.

Mocks may be used for isolated unit tests of deterministic business logic, but every major service boundary must additionally have real integration and end-to-end tests.

All actual model-generation tests must execute real model inference using the selected checkpoint and backend.

If a model cannot be tested because of hardware limitations, report it as `NOT_TESTED_HARDWARE_LIMITATION`, not `PASSED`.

### Rule 3: Preserve phase boundaries

Do not begin a later phase merely because its code would make the current phase easier.

Small forward-compatible interfaces may be created when needed, but implementation of later-phase functionality must wait until the relevant gate is passed.

Do not weaken an acceptance criterion merely because implementation is difficult.

If a requirement is genuinely impossible with the available hardware or a model's documented capabilities, record the limitation and provide evidence.

### Rule 4: Do not make architectural assumptions about existing Jarvis systems

Before implementation, inspect:

- Existing core runtime allocator.
- Its resource-request mechanism.
- Lease or reservation lifecycle.
- Resource monitoring.
- Model/process eviction behaviour.
- Existing project structure.
- Existing logging and configuration conventions.
- Existing service communication conventions.
- Existing Python environments and dependency management.
- Existing MCP implementation conventions, if present.

Do not create a second GPU allocator.

The core runtime allocator remains the authority over GPU and system resource allocation.

Do not invent its API. Integrate against the real interface after inspecting it.

If the allocator interface is unavailable or incomplete, isolate the integration behind a clearly documented adapter and report the missing contract. Do not fabricate an implementation and claim production integration is complete.

### Rule 5: Preserve the local-service boundary

This image engine is a local independent service.

Do not implement:

- An image-engine cluster coordinator.
- Remote image-engine worker discovery.
- Intra-module worker scheduling.
- Remote distribution of generation stages.
- Inter-worker image pipelines.
- Remote GPU allocation between image-engine instances.

These responsibilities belong to the future Jarvis master/core architecture.

The image engine may use its local machine's GPU and CPU resources through the existing core allocator.

### Rule 6: Quality is the priority

Do not optimise the entire engine around the fastest model.

A slower model that generates substantially better images is acceptable.

Model selection must consider:

- Task-specific output quality.
- Prompt adherence.
- Realism.
- Text rendering.
- Editing accuracy.
- Reference preservation.
- Visual consistency.
- Post-processing contribution.
- Resource consumption.
- Reliability.

The engine should support configurable quality and execution limits, but the default quality-oriented configuration should not unnecessarily sacrifice output quality for speed.

### Rule 7: Keep the architecture modular

Model implementations, backends, evaluators, post-processors, prompt adapters, and hardware profiles must remain independently replaceable.

Do not allow ComfyUI node IDs or model-specific parameters to leak into the master-facing public contract.

### Rule 8: Do not build Electron yet

CLI, HTTP, and MCP must work first.

The future Electron UI will consume the service's existing public interfaces. It should not require a separate generation implementation.

### Rule 9: Maintain documentation continuously

Every phase must update relevant documentation.

Required documentation includes:

- Architecture.
- Installation and setup.
- Model registry.
- Model licensing.
- Backend compatibility.
- CLI usage.
- HTTP API.
- MCP tools.
- Workflow descriptions.
- Hardware compatibility.
- Benchmark results.
- Troubleshooting.
- Test results.
- Known limitations.

### Rule 10: Never claim complete if mandatory tests remain

At the end of the project, distinguish:

- Fully implemented and verified.
- Implemented but not verified.
- Tested successfully on the current machine.
- Supported but not locally benchmarked.
- Unsupported.
- Blocked by missing dependencies or hardware.
- Deferred intentionally.

The final report must be honest.

---

# PART B: PROJECT OBJECTIVES AND FINAL DELIVERABLES

## B1. Functional requirements

The final system must support the following.

### Generation

- Text-to-image.
- Photorealistic image generation.
- Complex scene generation.
- Portraits and people.
- Architecture and environments.
- Product photography.
- Illustrations and stylised art.
- Posters and graphic designs.
- Logos and icons.
- UI assets and other visual assets.
- Transparent-background assets.

### Editing

- Natural-language editing.
- Image-to-image.
- Multi-reference composition.
- Region-specific inpainting.
- Mask-based editing.
- Object replacement.
- Background replacement.
- Style changes.
- Variation generation.
- Preservation-aware editing.

### Structural guidance

- Pose conditioning.
- Depth conditioning.
- Edge conditioning.
- Sketch conditioning.
- Segmentation conditioning.
- Layout and bounding-box guidance.
- Other compatible structural conditioning methods.

### Quality improvement

- Candidate generation.
- Candidate ranking.
- VLM-based visual critique.
- OCR verification.
- Object detection.
- Face and hand detection.
- Local detail refinement.
- Upscaling.
- Restoration.
- Background removal.
- Alpha extraction.
- Color correction.
- Conditional finishing.
- Final quality verification.

### Interfaces

- CLI.
- HTTP API.
- MCP server.

### Operations

- Hardware discovery.
- Model installation.
- Model switching.
- Model registry.
- Backend registry.
- Resource allocation.
- Progress reporting.
- Cancellation.
- Artifact management.
- Reproducibility.
- Benchmarking.
- Recovery and error handling.

## B2. Final expected deliverables

At completion, the repository should contain:

1. A working image-generation service.
2. A working headless CLI.
3. A working HTTP API.
4. A working MCP server.
5. A model registry with documented model capabilities.
6. Multiple tested model configurations.
7. Multiple backend adapters where validated.
8. A hardware profiler.
9. Core allocator integration.
10. A workflow planner.
11. A model-selection engine.
12. A prompt compiler and model-specific prompt adapters.
13. A generation and editing pipeline.
14. A quality evaluation system.
15. A bounded refinement controller.
16. A post-processing capability system.
17. An artifact manager.
18. A model installer and setup wizard.
19. An automated benchmark suite.
20. An automated functional and regression test suite.
21. A final test report.
22. A final benchmark report.
23. Installation and operation documentation.
24. A master-brain integration guide.
25. A module capability description that a future master agent can read.

---

# PART C: IMPLEMENTATION PHASES

# PHASE 0: REPOSITORY DISCOVERY AND IMPLEMENTATION BASELINE

## Objective

Understand the existing Jarvis project before writing implementation code.

This phase prevents architectural conflicts and duplicated infrastructure.

## 0.1 Repository inspection

Inspect the complete relevant repository structure.

Identify:

- Existing modules.
- Shared libraries.
- Runtime allocator.
- Configuration management.
- Logging.
- Process management.
- Service conventions.
- Existing CLI conventions.
- Existing MCP implementation.
- Existing API conventions.
- Dependency management.
- Testing frameworks.
- Existing model storage conventions.
- Existing artifact storage.
- Existing hardware detection utilities.

Do not read unrelated files indiscriminately. Follow dependencies and inspect relevant implementation files.

## 0.2 Runtime allocator investigation

Document:

- How a module requests resources.
- How available VRAM is calculated.
- How system RAM is budgeted.
- How another module is suspended.
- How model eviction works.
- How resource reservations are represented.
- How long a reservation remains valid.
- How cancellation is propagated.
- How resources are released.
- How process failure is handled.
- Whether the allocator supports staged reservations or only complete-job reservations.

Create a clear integration note identifying the actual allocator contract.

## 0.3 Environment discovery

Record:

- Python version.
- Operating system.
- GPU.
- VRAM.
- RAM.
- CPU.
- CUDA availability.
- NVIDIA driver.
- Installed development tools.
- Available disk space.
- Existing Python environments.
- Existing PyTorch installation, if any.

## 0.4 Architecture baseline

Prepare:

- Proposed repository layout.
- Dependency plan.
- Public service boundaries.
- Model registry design.
- Backend interface design.
- Testing strategy.
- Phase dependency graph.

Do not implement the image-generation system yet.

## Phase 0 tests and gates

| Test | Required result |
|---|---|
| Repository inspection | Relevant existing modules identified |
| Allocator inspection | Actual integration contract documented |
| Environment discovery | Hardware and software details captured |
| Dependency inspection | Existing dependencies and conflicts documented |
| Architecture review | No duplicate allocator or conflicting infrastructure |
| Scope validation | No intra-module distributed execution included |
| Plan review | All subsequent phases have clear dependencies |

**Exit criteria:** A documented implementation baseline that accurately reflects the existing repository and runtime allocator.

Do not advance if the allocator integration remains based on assumptions.

Deliverable: `docs/implementation/PHASE_0_BASELINE.md`.

---

# PHASE 1: SERVICE FOUNDATION AND CORE DOMAIN

## Objective

Build the independent image-generation service foundation without introducing actual model inference yet.

The service must be executable, structured, testable, and ready to receive real inference backends.

## 1.1 Core components

Implement:

- Application bootstrap.
- Configuration loader.
- Logging.
- Job manager.
- Job state machine.
- Request validator.
- Response models.
- Event publisher.
- Cancellation handling.
- Error handling.
- Artifact metadata model.
- Service health endpoint.

Keep domain logic separate from API transport.

## 1.2 Job manager

Implement a proper job lifecycle.

Required operations:

- Submit.
- Validate.
- Start.
- Update state.
- Emit progress.
- Cancel.
- Fail.
- Complete.
- Retrieve status.
- Retrieve result.
- Recover or mark interrupted jobs.

Every job must have:

- Unique ID.
- Creation timestamp.
- Request record.
- Current state.
- Progress history.
- Cancellation state.
- Execution metadata.
- Final result or error.

Use a persistent job record. Do not make the entire job state dependent on an in-memory dictionary.

## 1.3 Request contract

Implement the initial model-independent request schema.

Required fields:

- `task_type`
- `prompt`
- `requirements`
- `references`
- `quality_profile`
- `generation_preferences`
- `postprocessing_policy`
- `approval_policy`
- `output_specification`
- `execution_limits`

Optional fields should have safe defaults.

Validate input files, image dimensions, supported formats, and request limits.

## 1.4 Event system

Implement meaningful job events:

- `job_accepted`
- `job_validating`
- `job_planning`
- `waiting_for_resources`
- `model_loading`
- `generation_started`
- `generation_progress`
- `evaluation_started`
- `refinement_started`
- `postprocessing_started`
- `awaiting_approval`
- `job_completed`
- `job_failed`
- `job_cancelled`

Events must include job ID, timestamp, state, and relevant stage metadata.

## 1.5 Artifact manager foundation

Implement:

- Job-specific directories.
- Input asset registration.
- Candidate asset registration.
- Intermediate asset registration.
- Final asset registration.
- Metadata persistence.
- File integrity checks.
- Hash calculation.
- Retention configuration.

## Phase 1 test suite

### Unit tests

- Request validation.
- Missing fields.
- Invalid task type.
- Invalid quality profile.
- Invalid image format.
- Invalid dimensions.
- Invalid paths.
- Duplicate job IDs.
- State transitions.
- Invalid state transitions.
- Cancellation transitions.
- Completion transitions.
- Error serialization.
- Event serialization.
- Metadata persistence.
- Hash generation.

### Integration tests

Use a real local database or persistent storage implementation, not an in-memory mock.

Test:

- Submit a job.
- Retrieve the job.
- Update state.
- Persist events.
- Restart the service.
- Recover persisted job records.
- Retrieve artifact metadata.
- Cancel a running test job.
- Handle a process interruption.

### API tests

Test:

- Health endpoint.
- Job submission.
- Job retrieval.
- Invalid request response.
- Unknown job ID.
- Cancellation.
- Progress event retrieval.
- Error response structure.

### Failure tests

- Storage unavailable.
- Disk full or write failure where safely reproducible.
- Malformed request body.
- Invalid image input.
- Interrupted persistence operation.
- Duplicate request handling.

## Phase 1 gate

- All unit tests pass.
- All integration tests pass.
- API tests pass.
- Persistence survives restart.
- Job lifecycle behaves correctly.
- No fake inference success path exists.
- Logging and errors are usable.
- Static analysis and lint pass.

Deliverable: Functional service foundation.

---

# PHASE 2: HARDWARE PROFILER AND CORE ALLOCATOR INTEGRATION

## Objective

Implement hardware discovery and genuine resource coordination.

This phase must prove that the image engine can acquire, use, and release resources correctly.

## 2.1 Hardware profiler

Implement hardware detection for:

- NVIDIA GPUs.
- AMD GPUs where supported by the selected backend.
- CPU-only environments.
- VRAM.
- Available VRAM.
- System RAM.
- Available RAM.
- CPU details.
- OS.
- Runtime compatibility.
- CUDA/driver compatibility.
- Storage capacity.

Hardware detection must degrade gracefully when a particular vendor's tooling is unavailable.

Do not hard-code the RTX 4050.

## 2.2 Hardware capability profiles

Create hardware profiles based on actual detected capabilities.

Avoid arbitrary rigid labels such as low, medium, and high if they hide important details.

The system should be able to answer:

- What models can run?
- Which quantizations are available?
- Which backend can execute them?
- Which tasks can be performed?
- What is estimated resource consumption?
- What has been measured locally?
- Which configurations are verified stable?

## 2.3 Resource manager adapter

Implement the image engine's adapter to the existing core allocator.

It must support:

- Resource request.
- Waiting for approval.
- Resource lease acquisition.
- Lease renewal or heartbeat, if supported.
- Cancellation.
- Resource release.
- Failure recovery.
- Resource-state reconciliation.

The adapter must use the actual allocator contract.

Do not create a fake local allocator and call it core integration.

If the real allocator does not support a needed capability, document the limitation and request an architectural decision.

## 2.4 Process isolation

The inference worker must run separately from the API/MCP host.

Implement:

- Worker startup.
- Worker health check.
- Job assignment.
- Cancellation.
- Process termination.
- Error propagation.
- Cleanup.
- Orphan process detection.

The API process must remain responsive when a GPU inference operation fails.

## 2.5 Resource monitoring

Collect measurements at:

- Before resource acquisition.
- After acquisition.
- Model loading.
- Generation.
- Evaluation.
- Post-processing.
- Cleanup.
- Final release.

Record:

- Peak VRAM.
- Peak RAM.
- GPU utilization where available.
- CPU utilization where available.
- Stage duration.
- Model loading time.
- Cleanup time.

## Phase 2 test suite

### Hardware tests

- Detect RTX 4050.
- Detect 6 GB VRAM capacity.
- Detect available VRAM.
- Detect system RAM.
- Detect CPU.
- Detect OS.
- Detect missing CUDA runtime.
- Detect incompatible driver.
- Handle GPU unavailable.
- Handle CPU-only system.

### Allocator integration tests

Use the actual allocator.

Test:

- Request resource lease.
- Successful grant.
- Denied grant.
- Wait for resources.
- Cancellation while waiting.
- Successful lease renewal if supported.
- Resource release.
- Release after success.
- Release after inference failure.
- Release after cancellation.
- Worker crash during lease.
- Stale lease recovery.
- Duplicate release.
- Allocator unavailable.

### Process tests

- Start worker.
- Send job.
- Receive progress.
- Cancel worker job.
- Kill worker unexpectedly.
- Restart worker.
- Recover job state.
- Confirm API process remains alive.

### Resource measurement tests

Use an actual GPU workload.

Compare measured values with system telemetry.

Never fabricate resource figures.

## Phase 2 gate

- Hardware profiler correctly identifies the target machine.
- Actual allocator integration works.
- Resource leases are acquired and released correctly.
- Worker failures do not leave uncontrolled processes.
- Measurements are real.
- API process survives worker failure.
- All regression tests pass.

Deliverable: Resource-aware image execution foundation.

---

# PHASE 3: MODEL REGISTRY, BACKEND ABSTRACTION AND INSTALLER

## Objective

Build the modular model ecosystem before integrating every model.

## 3.1 Model registry

Implement a machine-readable registry.

Each model entry must include:

- Model identifier.
- Name.
- Version.
- Source.
- Architecture.
- Task capabilities.
- Supported resolution.
- Reference-image capabilities.
- Text encoder.
- Transformer/denoiser.
- VAE.
- Quantization variants.
- Backend compatibility.
- Precision.
- Memory estimates.
- Measured memory.
- License.
- Download requirements.
- Prompt adapter.
- Known limitations.
- Benchmark status.

The registry must distinguish:

- `estimated`
- `downloaded`
- `installed`
- `dependencies_ready`
- `smoke_test_passed`
- `benchmark_tested`
- `verified_compatible`

## 3.2 Backend registry

Implement a backend interface.

Conceptual methods:

- `validate_configuration`
- `load_model`
- `execute_generation`
- `execute_edit`
- `execute_inpaint`
- `execute_controlled_generation`
- `get_progress`
- `cancel`
- `unload_model`
- `collect_metrics`

Not every backend must implement every operation.

Capability discovery must expose exactly what is supported.

## 3.3 Backend compatibility

Initial candidates:

**ComfyUI headless**
- Primary initial backend.
- HTTP job submission.
- WebSocket progress.
- Workflow execution.
- Output retrieval.
- Model loading/unloading.
- Version-pinned workflow support.

**Diffusers**
- Secondary backend.
- Use where validated support and memory control are better.
- Do not duplicate every ComfyUI workflow automatically.

**stable-diffusion.cpp**
- Future low-resource backend.
- Add only after confirming support for selected models and tasks.

## 3.4 Model installer

Implement:

- Model download.
- Download resume.
- Integrity verification.
- Storage estimation.
- License display.
- Dependency installation.
- Installation verification.
- Model removal.
- Model enable/disable.
- Model version management.

Never download a model without recording its source and license information.

## 3.5 Initial model catalogue

Prepare registry definitions and setup options for:

1. FLUX 3 Image Klein.
2. Qwen-Image-2.1 Turbo.
3. Z-Image Turbo.
4. FLUX.2 Klein 4B.
5. Ideogram 4.
6. Ming-Image-0.2-Design.
7. H3-Image.

Also identify any additional candidates from the supplied research that remain relevant.

Do not force-install every model on the 4050.

The installer should display hardware compatibility and license constraints before download.

## 3.6 High-end compatibility

The architecture must allow high-memory models to be installed on more capable machines.

Do not exclude a model from the registry simply because it cannot run on the development laptop.

A model can be registered as supported by the architecture but locally unavailable.

## Phase 3 test suite

### Registry tests

- Load valid model cards.
- Reject malformed model cards.
- Detect duplicate IDs.
- Validate capability declarations.
- Validate quantization declarations.
- Validate backend compatibility.
- Validate license metadata.
- Handle missing optional components.

### Installer tests

- Download an actual small model or dependency.
- Verify checksum where available.
- Resume interrupted download.
- Handle unavailable source.
- Handle insufficient storage.
- Handle corrupted download.
- Detect existing installation.
- Verify installed files.
- Remove model.
- Reinstall model.

### Backend tests

- Start actual ComfyUI process.
- Check readiness.
- Check version.
- Submit a simple real workflow.
- Receive progress.
- Retrieve output.
- Stop process.
- Restart process.
- Detect process failure.

### Compatibility tests

- Unknown backend.
- Unsupported model/backend pair.
- Unsupported quantization.
- Missing dependency.
- Unsupported operating system.
- Model installed but smoke test not passed.

## Phase 3 gate

- Registry is functional.
- Installer is functional.
- Backend abstraction works.
- Actual ComfyUI process is controlled by the service.
- No model is falsely marked compatible.
- All model cards include license and capability metadata.
- All tests pass.

Deliverable: Extensible model and backend platform.

---

# PHASE 4: FIRST REAL MODEL INFERENCE AND BENCHMARK HARNESS

## Objective

Integrate the first real image-generation model and prove the entire execution path.

Do not integrate all models simultaneously.

Choose the first model based on current hardware compatibility, licensing, backend support, and evidence from the supplied research.

FLUX 3 Image Klein is a strong initial candidate. It is not automatically the final winner.

## 4.1 Real generation workflow

Implement:

1. Receive job.
2. Validate request.
3. Select model.
4. Validate hardware requirements.
5. Request allocator resources.
6. Start worker.
7. Start or connect to backend.
8. Load model.
9. Compile prompt.
10. Generate image.
11. Retrieve output.
12. Validate output.
13. Save artifact.
14. Collect measurements.
15. Unload model.
16. Release resources.
17. Return result.

## 4.2 Staged memory execution

Test whether the chosen model supports:

- Encoder loading.
- Prompt encoding.
- Encoder eviction.
- Transformer loading.
- Sampling.
- Transformer eviction.
- VAE loading.
- Decoding.
- VAE eviction.

Do not assume this works simply because the architecture proposes it.

If ComfyUI cannot guarantee the necessary stage separation, investigate custom nodes or a dedicated Diffusers execution adapter.

Record the actual memory profile.

## 4.3 Image validation

Every generated output must pass:

- File exists.
- File decodes.
- Correct image format.
- Correct dimensions.
- Non-empty pixel content.
- No blank image.
- No corrupted output.
- Correct artifact metadata.
- Correct job association.

## 4.4 Benchmark harness

Implement a reusable benchmark runner.

It must:

- Load benchmark cases.
- Run actual model inference.
- Record model/version/quantization.
- Record prompts and settings.
- Save outputs.
- Record runtime.
- Record resource usage.
- Record failures.
- Generate machine-readable reports.

## 4.5 First benchmark suite

Create an initial set of at least 60 prompts, covering:

- Photorealistic portraits.
- Complex scenes.
- Landscapes.
- Architecture.
- Product photography.
- Materials and textures.
- Logos and symbols.
- Typography.
- Posters.
- Transparent assets.
- Illustrations.
- Multi-object compositions.

Each case should have expected properties and evaluation criteria.

## Phase 4 test suite

### Real inference tests

- Simple text-to-image.
- Detailed text-to-image.
- Portrait.
- Landscape.
- Product.
- Complex scene.
- Multiple objects.
- Exact aspect ratio.
- High-resolution request within supported limits.
- Different seeds.
- Fixed-seed reproducibility where supported.

### Negative tests

- Empty prompt.
- Unsupported dimensions.
- Missing model.
- Invalid model configuration.
- Insufficient VRAM.
- Backend unavailable.
- Worker crash.
- Cancellation during loading.
- Cancellation during generation.
- Output write failure.

### Quality checks

- Prompt subject appears.
- Required attributes are visible.
- Requested object count is checked using appropriate detectors.
- Composition is inspected.
- Realism is evaluated.
- No blank/corrupt outputs.
- Human review of benchmark outputs.

### Resource tests

- Measure peak VRAM.
- Measure peak RAM.
- Measure model load time.
- Measure generation time.
- Measure cleanup time.
- Repeat selected jobs.
- Check memory after repeated jobs for leaks.

## Phase 4 gate

- At least one real model works through the complete service.
- The full lifecycle is functional.
- Real images are generated and inspected.
- Measurements are captured.
- Cancellation and cleanup work.
- The benchmark harness produces real reports.
- No simulated inference is used.

Deliverable: First fully functional generation pipeline.

---

# PHASE 5: MULTI-MODEL SUPPORT AND AUTOMATED MODEL BENCHMARKING

## Objective

Integrate and compare all models that can reasonably be tested on the available machine.

This phase is essential. The final model selection must be evidence-based.

## 5.1 Model integration order

Evaluate the following in order of expected usefulness and practical compatibility.

### Candidate A: FLUX 3 Image Klein

Evaluate:

- Q4.
- Q5/Q6 where available and compatible.
- Alternative supported quantization formats.
- Prompt adherence.
- Photorealism.
- Editing.
- Reference composition.
- Typography.
- Memory usage.
- Stability.

### Candidate B: Z-Image Turbo

Evaluate:

- Available quantizations.
- Photorealism.
- Prompt adherence.
- Complex scenes.
- Diversity across seeds.
- Text rendering.
- Memory consumption.
- Backend support.

### Candidate C: FLUX.2 Klein 4B

Evaluate:

- Low-memory compatibility.
- General generation.
- Editing.
- Reference workflows.
- Output quality.
- Memory and performance.

### Candidate D: Qwen-Image-2.1 Turbo

Evaluate:

- Text-heavy images.
- Editing.
- Multi-reference composition.
- RGBA generation.
- Prompt adherence.
- Encoder memory.
- Quantization compatibility.
- Licensing restrictions.

### Candidate E: specialist/high-end models

Register and test compatibility for:

- Ideogram 4.
- Ming-Image-0.2-Design.
- H3-Image.

If these cannot run on the 4050, do not force them to run through unsafe configurations.

Instead:

- Verify installation metadata.
- Verify model card.
- Verify backend adapter.
- Verify compatibility requirements.
- Verify setup detection.
- Verify that the installer offers them on appropriate hardware profiles.

Actual generation tests must be deferred until suitable hardware is available.

## 5.2 Model comparison suite

Every model that can run locally must be tested using the same benchmark prompts.

Use identical conditions wherever technically meaningful.

Do not compare different output sizes or settings without documenting the difference.

Test:

- Standard prompts.
- Long detailed prompts.
- Complex composition.
- Exact object counts.
- Multiple subjects.
- Realistic human faces.
- Hands.
- Reflections.
- Transparent materials.
- Small objects.
- Fine text.
- Multiple lines of text.
- Product labels.
- Logos.
- Complex lighting.
- Difficult camera angles.
- Background details.

## 5.3 Quality evaluation

Use several independent signals.

**VLM evaluation**
- Semantic correctness.
- Requirement satisfaction.
- Composition.
- Style.
- Visual coherence.

**OCR**
- Exact text recognition.
- Spelling.
- Character omissions.
- Text-region legibility.

**Object detector**
- Object presence.
- Object count.
- Approximate positioning.

**Human evaluation**
- Side-by-side comparison.
- Realism.
- Aesthetic quality.
- Prompt adherence.
- Visual defects.

**Preference scorers**
- HPS.
- ImageReward.
- PickScore.
- Other compatible evaluators.

Do not treat any single metric as a universal quality score.

## 5.4 Model scorecards

Generate a separate scorecard per model and task category.

Example categories:

- Photorealism.
- Portraits.
- Product images.
- Typography.
- Logos and graphics.
- Complex scenes.
- Editing.
- Multi-reference.
- Transparent assets.
- Structural control.

Each scorecard must include:

- Number of test cases.
- Number of successful runs.
- Number of failed runs.
- Human rating.
- Automated metrics.
- Average generation time.
- Peak VRAM.
- Peak RAM.
- Known defects.
- Recommended quantization.
- Recommended backend.
- Compatibility status.

## 5.5 Model selection recommendations

Produce:

- Best general-purpose model.
- Best photorealism model.
- Best typography model.
- Best editing model.
- Best multi-reference model.
- Best transparent-asset model.
- Best low-memory model.
- Best high-memory model.

These recommendations must be based on evidence.

If the benchmark set is insufficient to distinguish two models, report them as close or inconclusive.

## Phase 5 test suite

- Every locally runnable candidate model has a real inference test.
- Every supported quantization has a compatibility test.
- Every supported backend/model pair is tested.
- Every benchmark category has actual outputs.
- Failed model configurations are recorded.
- Model switching works.
- Switching does not leak VRAM.
- Switching does not leave stale worker processes.
- Model registry status updates correctly.
- Model scorecards are reproducible.
- Benchmark reports are generated from actual run data.

## Phase 5 gate

No locally runnable candidate may be omitted without a documented reason.

High-end models that cannot run locally must still have registry and compatibility coverage.

Deliverable: Multi-model platform and evidence-based benchmark report.

---

# PHASE 6: ADVANCED TASK ROUTING AND GENERATION WORKFLOWS

## Objective

Expand beyond basic text-to-image generation.

Implement the canonical task types through model-specific workflow adapters.

## 6.1 Text-to-image

Support:

- Photorealism.
- Illustration.
- Product photography.
- Architecture.
- Complex scenes.
- Posters.
- Assets.
- Multiple aspect ratios.
- Prompt constraints.
- Negative constraints where supported.

## 6.2 Natural-language image editing

Support:

- Replace an object.
- Change colour.
- Change clothing/material.
- Modify background.
- Modify lighting.
- Change weather/time.
- Add/remove objects.
- Preserve unrelated content.

Test both simple and difficult edits.

## 6.3 Multi-reference composition

Support reference roles:

- Identity.
- Product.
- Style.
- Composition.
- Environment.
- Character appearance.
- Colour palette.

The engine must pass reference roles to the model adapter appropriately.

Test whether the resulting image preserves the intended reference attributes.

## 6.4 Inpainting

Support:

- User-provided masks.
- Generated masks.
- Region selection.
- Object removal.
- Object replacement.
- Face correction.
- Local detail refinement.

## 6.5 Structural conditioning

Add compatible workflows for:

- Canny.
- Depth.
- Pose.
- Scribble.
- HED.
- Segmentation.
- Other validated controls.

Do not advertise unsupported control modes.

## 6.6 RGBA and transparent assets

Support:

- Native alpha models.
- Background removal.
- Matting.
- Edge cleanup.
- Transparent PNG.
- Alpha-channel verification.

Test for halos, missing edges, and transparent-region contamination.

## 6.7 Variation

Allow a user to request a variation while preserving specified attributes.

Test:

- Composition preservation.
- Identity preservation.
- Style preservation.
- Controlled variation.
- Diversity.

## Phase 6 test suite

For each task:

1. Valid input.
2. Missing input.
3. Invalid input.
4. Unsupported model.
5. Unsupported backend.
6. Normal execution.
7. Cancellation.
8. Worker failure.
9. Output validation.
10. Quality evaluation.
11. Artifact metadata.
12. Resource cleanup.

### Difficult functional scenarios

- Change one object in a complex image without altering the rest.
- Replace a background while retaining the subject.
- Combine a product reference and a style reference.
- Preserve a face across a scene edit.
- Generate a scene with a specified number of visible objects.
- Generate a poster containing exact supplied text.
- Generate a logo on a transparent background.
- Extract a subject with clean hair/fine boundaries.
- Correct a specific defective region.
- Preserve product geometry during restoration.

## Phase 6 gate

Every advertised task must have at least one validated real workflow and a complete task-specific test suite.

Deliverable: Full core image-generation capability.

---

# PHASE 7: PROMPT COMPILER AND VISUAL WORKFLOW PLANNER

## Objective

Allow the engine to transform a structured request into an executable visual plan.

The master brain will already translate vague user instructions into detailed prompts. The engine must still be able to normalise, validate, and adapt those prompts for its selected model.

## 7.1 Prompt compiler

Implement structured prompt fields:

- Subject.
- Environment.
- Composition.
- Lighting.
- Camera.
- Materials.
- Textures.
- Style.
- Colour.
- Spatial relationships.
- Exact text.
- Negative constraints.
- Reference roles.
- Preservation requirements.

## 7.2 Model-specific prompt adapters

Implement adapters for each model family.

Do not assume one prompt format works equally well across all models.

The adapters must preserve the semantic meaning of the original request.

## 7.3 Workflow planner

The planner selects:

- Task type.
- Model.
- Backend.
- Candidate budget.
- Generation resolution.
- Reference handling.
- Editing method.
- Quality checks.
- Post-processing stages.
- Final verification.

## 7.4 Planning modes

**Automatic mode:** Engine selects the complete workflow.

**Guided mode:** Master supplies preferences and suggested stages.

**Explicit mode:** Master selects specific models and stages.

If the explicit plan is impossible, return a compatibility explanation rather than silently changing the workflow.

## Phase 7 test suite

- Prompt normalisation.
- Conflicting requirements.
- Missing requirements.
- Exact text preservation.
- Reference role validation.
- Model-specific prompt compilation.
- Unsupported capability detection.
- Workflow selection.
- Resource compatibility selection.
- Explicit model selection.
- Fallback selection.
- Planner determinism where expected.

Use real model execution to evaluate whether prompt adapters improve output quality.

Do not accept prompt compilation tests based solely on the resulting string looking detailed.

## Phase 7 gate

The planner must produce valid workflows for all supported task categories and must not silently discard hard requirements.

Deliverable: Intelligent workflow planning and model-specific prompting.

---

# PHASE 8: QUALITY EVALUATION AND AUTONOMOUS REFINEMENT

## Objective

Build the advanced quality loop that evaluates actual images and improves them.

This phase should transform the engine from a generation service into a visual production system.

## 8.1 Evaluator subsystem

Implement independent evaluator adapters.

### VLM critic

Checks:

- Semantic alignment.
- Subject attributes.
- Composition.
- Lighting.
- Visual coherence.
- Style.
- Requirement satisfaction.

### OCR evaluator

Checks:

- Exact text.
- Spelling.
- Character omissions.
- Line ordering.
- Legibility.

### Object detector

Checks:

- Required object presence.
- Object count.
- Object placement.

### Face evaluator

Checks:

- Face presence.
- Face region quality.
- Obvious defects.
- Face preservation where applicable.

### Reference preservation evaluator

Checks:

- Protected-region similarity.
- Unwanted image changes.
- Identity and product preservation where applicable.

### Preference evaluator

Benchmarks suitable aesthetic/preference models.

## 8.2 Quality requirement engine

Each job should contain a checklist of requirements.

Each requirement should be classified as:

- Mandatory.
- Preferred.
- Optional.
- Unverifiable.

Each check returns:

- Pass.
- Fail.
- Uncertain.
- Not applicable.

Do not convert uncertainty into a pass.

## 8.3 Refinement controller

Implement:

- Candidate evaluation.
- Candidate ranking.
- Defect classification.
- Targeted edit selection.
- Regeneration decision.
- Retry limits.
- Approval checkpoints.
- Acceptance decision.

Initial limits:

- Two targeted refinement rounds.
- One full regeneration after the initial candidate set.
- Configurable candidate count.
- Configurable quality threshold.

## 8.4 Refinement logic

Examples:

- Incorrect text: OCR failure, then text-region correction or deterministic text compositing.
- Bad face detail: face-region refinement only if required.
- Wrong object count: detector failure, then targeted correction or regeneration.
- Poor composition: full regeneration may be preferable.
- Unwanted changes outside an edit mask: reject or retry with stricter preservation.
- Poor resolution: upscale only if the source image is suitable.

## 8.5 Approval support

Support checkpoints:

- After initial candidates.
- Before major editing.
- Before final delivery.

Autonomous mode should run without manual intervention unless a mandatory approval policy is configured.

## Phase 8 test suite

- Critic detects known semantic failures.
- OCR detects wrong text.
- Detector identifies missing/count errors on selected test cases.
- Candidate ranking works.
- Correct candidate is selected on known comparison cases.
- Refinement is triggered when appropriate.
- Refinement stops when acceptance criteria are met.
- Maximum retry limits are respected.
- Failed refinement does not overwrite previous output.
- Human approval pauses and resumes the job correctly.
- Autonomous mode completes without unnecessary approval.
- Evaluator failure is reported honestly.
- GPU resources are released between generator and critic where required.

### End-to-end quality scenarios

Create deliberately difficult prompts and images containing known defects.

Test:

1. A poster with multiple exact text strings.
2. A product with exact colour and geometry requirements.
3. A portrait with a local face defect.
4. A scene with a specific object count.
5. A complex scene with multiple spatial relationships.
6. A reference edit where only one region should change.
7. A transparent logo with thin details.
8. An image where the initial candidate is acceptable but post-processing damages it.
9. A candidate set where one result has better composition and another better realism.
10. A request containing contradictory constraints.

For every scenario, preserve the initial output, evaluator report, refinement output, and final output.

## Phase 8 gate

The system must demonstrate that it can identify defects, select suitable corrections, and improve or reject outputs rather than simply generating again.

Deliverable: Functional autonomous quality controller.

---

# PHASE 9: POST-PROCESSING AND FINAL IMAGE PRODUCTION

## Objective

Implement a modular post-processing ecosystem and prove that each operation improves the output when used appropriately.

## 9.1 Post-processing capability registry

Each operation must declare:

- Capability.
- Input/output types.
- Model or dependency.
- Hardware requirements.
- Backend compatibility.
- Quality impact.
- Resource cost.
- Known risks.
- Applicable task types.
- Whether it is generative or deterministic.

## 9.2 Initial post-processing integrations

Evaluate and integrate where appropriate:

- Real-ESRGAN.
- SeedVR2.
- FaceDetailer.
- BiRefNet.
- RMBG.
- SAM-compatible segmentation.
- OCR and typography compositing.
- Classical image-processing operators.
- Color correction.
- Film grain.
- LUT-based finishing.

Do not integrate every available extension blindly.

Pin and audit dependencies and custom nodes.

## 9.3 Post-processing planner

The planner should select stages based on:

- Task type.
- Output defects.
- Required dimensions.
- Face detection.
- Alpha requirements.
- Typography requirements.
- Preservation policy.
- Available hardware.

## 9.4 Quality preservation

Every stage must retain the previous valid artifact.

For every operation, compare:

- Before image.
- After image.
- Quality evaluation.
- Changes to protected regions.
- Whether the stage was beneficial.

If the post-processed output is worse, retain the earlier version.

## Phase 9 test suite

### Upscaling

- Portrait.
- Landscape.
- Product image.
- Text-heavy image.
- Low-resolution image.
- High-resolution input.
- Tiled execution.
- Memory pressure.
- Artifact inspection.

### Face refinement

- Single face.
- Multiple faces.
- Small distant face.
- Side profile.
- Occluded face.
- No-face image.
- Face identity preservation.
- No unnecessary face modification.

### Segmentation and matting

- Simple foreground.
- Hair.
- Transparent objects.
- Fine boundaries.
- Complex background.
- Multiple objects.
- Halo detection.
- Alpha correctness.

### Finishing

- Colour correction.
- Grain.
- LUT.
- No-op when unnecessary.
- No destructive processing of protected assets.

### End-to-end post-processing tests

- Generate portrait, detect face, selectively refine, upscale, inspect.
- Generate product image, preserve geometry, upscale conservatively.
- Generate logo, remove background, clean alpha, export.
- Generate poster, verify text, composite exact typography, export.
- Generate image with no defects, ensure unnecessary processing is skipped.

## Phase 9 gate

Every integrated operation must have real functional tests and before/after evidence.

No post-processing stage should be enabled by default without demonstrated benefit.

Deliverable: Conditional post-processing and final-production pipeline.

---

# PHASE 10: MODEL INSTALLATION, SETUP EXPERIENCE AND HARDWARE ADAPTATION

## Objective

Make the engine usable on different machines without forcing a fixed model or configuration.

## 10.1 Setup wizard

Implement a setup workflow:

1. Hardware discovery.
2. Runtime compatibility checks.
3. Backend discovery.
4. Available model catalogue.
5. Hardware compatibility estimates.
6. Model/license descriptions.
7. User model selection.
8. Dependency installation.
9. Checkpoint download.
10. Integrity verification.
11. Smoke test.
12. Optional benchmark.
13. Saved configuration.

## 10.2 Hardware-adaptive recommendations

Offer compatible choices rather than silently selecting the weakest model.

For each model, show:

- Supported tasks.
- Estimated VRAM.
- Estimated RAM.
- Storage requirement.
- Backend.
- Quantization.
- License.
- Local test status.
- Known limitations.

## 10.3 Model management

Support:

- Install.
- Uninstall.
- Enable.
- Disable.
- Switch default.
- Update.
- Verify.
- Benchmark.
- Inspect compatibility.

Do not automatically update a working model/backend configuration without user approval.

## Phase 10 test suite

Test setup on:

- RTX 4050 target profile.
- A constrained GPU profile where available.
- CPU-only profile where supported.
- A higher-memory GPU if available.

Test:

- First-run setup.
- Model selection.
- Model installation.
- Interrupted installation.
- Insufficient disk.
- Missing runtime.
- Unsupported model.
- License warning.
- Model switching.
- Configuration persistence.
- Re-run setup.
- Recovery after failure.

For hardware profiles that are not physically available, validate metadata and compatibility logic, but do not claim physical execution was tested.

## Phase 10 gate

The setup process must correctly distinguish between installed, tested, compatible, and untested models.

Deliverable: Reusable hardware-adaptive installation system.

---

# PHASE 11: CLI AND HTTP PRODUCTION INTERFACE

## Objective

Make the engine fully operable without an Electron UI.

## 11.1 CLI

Provide commands conceptually equivalent to:

- `image-engine setup`
- `image-engine hardware`
- `image-engine models list`
- `image-engine models install`
- `image-engine models remove`
- `image-engine models verify`
- `image-engine models benchmark`
- `image-engine generate`
- `image-engine edit`
- `image-engine inpaint`
- `image-engine upscale`
- `image-engine job status`
- `image-engine job cancel`
- `image-engine job result`
- `image-engine doctor`

Final syntax should be consistent and documented.

The CLI must support structured input from files and command arguments.

## 11.2 HTTP API

Implement:

- Health.
- Capabilities.
- Model list.
- Model details.
- Job submission.
- Job status.
- Job cancellation.
- Job approval.
- Progress subscription.
- Artifact retrieval.
- Benchmark execution.
- Hardware profile.

Use proper validation and error responses.

## 11.3 Progress reporting

The service must expose actual stage progress.

The CLI should display useful progress.

The HTTP interface should allow the future Electron UI and master brain to subscribe to the same events.

## Phase 11 test suite

- CLI help.
- CLI invalid commands.
- CLI model listing.
- CLI hardware report.
- CLI generation.
- CLI editing.
- CLI cancellation.
- CLI job status.
- CLI artifact retrieval.
- HTTP health.
- HTTP capabilities.
- HTTP model listing.
- HTTP generation.
- HTTP editing.
- HTTP progress.
- HTTP cancellation.
- HTTP approval.
- HTTP error cases.
- Large input validation.
- Concurrent API requests.
- API process survives worker failure.

All generation commands must run actual inference.

## Phase 11 gate

CLI and HTTP must operate independently of development IDE tooling.

Deliverable: Complete headless service interface.

---

# PHASE 12: MCP SERVER AND MASTER-BRAIN CAPABILITY CONTRACT

## Objective

Allow an agentic master brain to discover and operate the image engine.

## 12.1 MCP server

Expose a clean tool set.

Recommended tools:

**Discovery**
- `image_engine_get_capabilities`
- `image_engine_get_hardware`
- `image_engine_list_models`
- `image_engine_get_model_details`
- `image_engine_list_postprocessors`

**Generation**
- `image_engine_generate`
- `image_engine_edit`
- `image_engine_inpaint`
- `image_engine_create_variation`
- `image_engine_upscale`
- `image_engine_remove_background`

**Job management**
- `image_engine_get_job_status`
- `image_engine_cancel_job`
- `image_engine_approve_job`
- `image_engine_get_job_result`

**Evaluation**
- `image_engine_evaluate_image`
- `image_engine_benchmark_model`

Tool names and arguments should be finalised consistently with the actual MCP framework.

## 12.2 Capability description

Create a machine-readable capability document.

It should describe:

- Supported tasks.
- Installed models.
- Model capabilities.
- Available post-processing.
- Quality profiles.
- Approval modes.
- Input formats.
- Output formats.
- Current hardware.
- Resource limitations.
- Known model limitations.
- Available operations.
- Required arguments.

The master brain should be able to read this and determine what the engine can actually do.

## 12.3 Master instruction guide

Provide a concise guide explaining:

- How to request an image.
- How to specify exact text.
- How to request photorealism.
- How to supply references.
- How to request editing.
- How to request transparent assets.
- How to request strict preservation.
- How to select quality.
- How to request particular models.
- How to request specific post-processing.
- How to inspect progress.
- How to retrieve outputs.

## Phase 12 test suite

Use a real MCP client.

Test:

- Server startup.
- Tool discovery.
- Tool schemas.
- Capability discovery.
- Model listing.
- Generation.
- Editing.
- Job status.
- Progress.
- Cancellation.
- Approval.
- Result retrieval.
- Invalid arguments.
- Missing files.
- Worker failure.
- MCP server recovery.

The MCP client must execute actual image-generation jobs.

## Phase 12 gate

A real MCP client must be able to discover and use the complete service without direct access to internal implementation details.

Deliverable: Functional MCP integration and master-brain documentation.

---

# PHASE 13: END-TO-END SYSTEM VALIDATION AND STRESS TESTING

## Objective

Validate the entire service as a production system.

This phase is not a formality. It is where integration defects, resource leaks, quality problems, and failure-handling weaknesses must be discovered.

## 13.1 Full end-to-end tests

Test the same generation workflows through:

1. CLI.
2. HTTP API.
3. MCP client.

All three must reach the same orchestration and execution pipeline.

## 13.2 Core scenarios

Execute complete jobs:

- Basic photorealistic generation.
- Complex scene generation.
- Portrait generation.
- Product photography.
- Exact text poster.
- Logo generation.
- Transparent icon.
- Image editing.
- Multi-reference composition.
- Inpainting.
- Structural conditioning.
- Upscaling.
- Restoration.
- Background removal.
- Autonomous refinement.
- Approval-based refinement.

## 13.3 Difficult prompt suite

Create deliberately challenging requests.

Examples:

**Scene complexity**

Generate a realistic indoor café scene containing several people, a specific number of tables, defined lighting, visible window reflections, and a precise composition.

**Typography**

Generate a professional poster containing multiple exact text strings, with specified hierarchy, alignment, and spacing.

**Product realism**

Generate a product image with precise material, colour, geometry, and lighting requirements.

**Reference editing**

Change one specified object in an existing image while preserving the rest of the scene.

**Multi-reference**

Combine a product reference, style reference, and composition reference while preserving the identity of the product.

**Portrait quality**

Generate realistic portraits under different lighting conditions, angles, and facial expressions.

**Transparent asset**

Create a clean icon with fine edges and a valid alpha channel.

**Restoration**

Upscale a low-resolution image without inventing important product or text details.

## 13.4 Long-running reliability

Run repeated workloads.

Test:

- 10 sequential jobs.
- 25 sequential jobs.
- 50 sequential jobs where practical.
- Repeated model switching.
- Repeated loading and unloading.
- Repeated cancellation.
- Repeated failure and recovery.
- Repeated large image generation.

Monitor:

- Memory growth.
- VRAM leakage.
- Orphan processes.
- Temporary files.
- Worker responsiveness.
- API responsiveness.
- Job-state correctness.

## 13.5 Resource pressure

Test:

- Low available VRAM.
- Low available RAM.
- Insufficient disk.
- GPU unavailable.
- Backend unavailable.
- Allocator denial.
- Worker termination.
- Long generation.
- Cancellation during every major stage.

The engine should fail safely and preserve valid intermediate artifacts.

## 13.6 Regression suite

Every previous phase's tests must run again.

No phase is exempt from regression testing.

## Phase 13 gate

- All supported end-to-end workflows pass.
- CLI, HTTP and MCP work.
- Real inference is used.
- Quality reports are generated.
- Stress tests complete within defined limits.
- No critical memory leaks.
- No uncontrolled worker processes.
- No resource lease leaks.
- No corrupted artifacts.
- All failures are reported honestly.

Deliverable: Full end-to-end validation report.

---

# PHASE 14: FINAL BENCHMARK, OPTIMISATION AND RELEASE READINESS

## Objective

Determine the best available configurations and prepare the engine for integration into the wider Jarvis system.

## 14.1 Final benchmark

Run all locally testable models again using the final pipeline.

Compare:

- Raw model output.
- Prompt compiler output.
- Candidate selection.
- Critic-guided refinement.
- Post-processing.
- Final output.

This allows us to measure the contribution of the complete pipeline rather than attributing all improvements to the base model.

## 14.2 Ablation testing

Run comparisons with selected components disabled:

- No prompt compiler.
- No candidate ranking.
- No VLM critic.
- No OCR.
- No face refinement.
- No upscaling.
- No restoration.
- No finishing.

Determine which components actually improve quality for each task.

Do not retain expensive processing stages without evidence of benefit.

## 14.3 Final performance tuning

Optimise:

- Model loading.
- Memory eviction.
- Quantization.
- Tiled decoding.
- Backend configuration.
- Worker lifecycle.
- Temporary file handling.
- Artifact processing.
- Repeated-job reliability.

Do not trade away meaningful quality merely to improve speed.

## 14.4 Release documentation

Prepare:

- Installation guide.
- Setup guide.
- CLI guide.
- HTTP API guide.
- MCP guide.
- Model catalogue.
- License catalogue.
- Hardware compatibility matrix.
- Benchmark report.
- Known limitations.
- Troubleshooting guide.
- Master integration guide.

## 14.5 Final acceptance gate

The engine is complete only when:

- All mandatory phase gates have passed.
- No critical or high-severity unresolved defects remain.
- All supported task categories have real functional tests.
- All locally runnable registered models have benchmark records.
- Models unavailable on current hardware have documented compatibility status.
- CLI works.
- HTTP works.
- MCP works.
- The actual core allocator integration works.
- Resource cleanup is verified.
- Quality evaluation works.
- Post-processing works.
- Final benchmark report exists.
- Documentation is complete.

Deliverable: Release-ready Jarvis Image Generation Engine.

---

# PART D: COMPREHENSIVE TESTING FRAMEWORK

# D1. Test classification

The test system must distinguish the following categories.

| Test class | Purpose | Real inference required? |
|---|---|---|
| Unit | Test isolated deterministic logic | No |
| Integration | Test actual component interactions | Where applicable |
| Backend integration | Test actual inference backend | Yes for inference |
| Model functional | Verify actual model execution | Yes |
| End-to-end | Test complete user workflow | Yes |
| Quality evaluation | Verify output properties | Yes |
| Performance | Measure actual resource/time | Yes |
| Stress | Repeated real workloads | Yes |
| Recovery | Failure and cleanup behaviour | Real processes |
| Compatibility | Validate model/backend/hardware combinations | Actual execution where hardware permits |

Mocks are acceptable only for isolated unit testing of deterministic logic. They must not replace actual execution in model, backend, quality, or end-to-end test suites.

# D2. Golden test dataset

Create a version-controlled benchmark definition containing:

- Test ID.
- Task category.
- Prompt.
- Reference files.
- Masks and control inputs.
- Expected properties.
- Hard constraints.
- Soft preferences.
- Output dimensions.
- Evaluation methods.
- Human-review requirement.

Keep reference assets immutable and record their hashes.

Store generated outputs separately from test definitions.

# D3. Quality evaluation methodology

Use multiple independent measurements.

### Semantic alignment

Check whether the required subject, attributes, and scene elements appear.

### OCR accuracy

Compare recognised text against exact expected strings.

### Object presence and count

Use suitable object detectors and manual review for difficult cases.

### Visual quality

Use VLM-based evaluation and human side-by-side assessment.

### Realism

Evaluate material appearance, lighting, anatomy, shadows, textures, and scene coherence.

### Editing preservation

Compare protected regions against the original.

### Transparency

Verify alpha channel, edges, and background contamination.

### Restoration fidelity

Check whether the enhancement improves detail without altering protected content.

Do not use a single universal metric to declare an image successful.

# D4. Human evaluation

Automated scores are not sufficient for visual quality.

Create an evaluation workflow that presents anonymous model outputs side by side.

Reviewers should score:

- Prompt adherence.
- Realism.
- Composition.
- Detail.
- Typography.
- Artifact severity.
- Overall preference.

Preserve evaluation results in the benchmark database.

# D5. Test execution modes

Provide:

**Quick test:** Small smoke suite for development.

**Phase test:** Tests relevant to the active phase.

**Full regression:** All tests for completed phases.

**Model benchmark:** Actual benchmark for a selected model.

**Full benchmark:** All locally runnable model configurations.

**End-to-end acceptance:** All supported workflows through public interfaces.

**Stress test:** Repeated real workloads and recovery scenarios.

The full benchmark may take a long time. It should be resumable and should preserve completed results if interrupted.

# D6. Test report requirements

Every test report must contain:

- Test ID.
- Date/time.
- Machine profile.
- OS.
- GPU and driver.
- Python/runtime versions.
- Model version.
- Quantization.
- Backend version.
- Prompt and parameters.
- Actual output artifact.
- Execution status.
- Runtime.
- Peak VRAM.
- Peak RAM.
- Evaluation results.
- Error details.
- Whether the result was manually reviewed.

The report must make it impossible to confuse a simulated test with a real one.

---

# PART E: MODEL COMPATIBILITY AND BENCHMARK POLICY

## E1. Three model support levels

**Level 1: Architecture-compatible**

The registry and backend adapter support the model, but it has not been run on the current machine.

**Level 2: Installation-verified**

The model has been downloaded, dependencies resolved, and installation verified.

**Level 3: Execution-verified**

The model has completed actual inference on the specified hardware and backend, with measured resource consumption.

A fourth status should be used for models that have also completed the task-specific benchmark suite:

**Level 4: Benchmark-verified**

The model has passed the defined functional and benchmark tests for its advertised capabilities.

Do not label a model fully supported merely because it appears in the registry.

## E2. Model benchmarking policy

For every locally runnable model:

- Test all supported quantizations that are practical.
- Test every supported backend/model pairing.
- Test each advertised task category.
- Measure actual resource use.
- Generate actual images.
- Evaluate output quality.
- Record known defects.
- Produce a scorecard.

For high-end models:

- Preserve registry compatibility.
- Preserve installer support.
- Preserve backend adapters.
- Verify model metadata and dependencies.
- Mark actual generation as deferred until compatible hardware is available.

## E3. Benchmark comparison rules

A comparison is only meaningful when:

- Inputs are identical.
- Output dimensions are comparable.
- Settings are recorded.
- Model versions are recorded.
- Quantizations are recorded.
- Backend differences are disclosed.
- Failures are included.

Never discard poor outputs from a benchmark simply because they reduce a model's score.

---

# PART F: DEVELOPMENT AND QUALITY TOOLING

## F1. Code quality

Use an appropriate Python quality toolchain.

Recommended:

- Ruff for linting and formatting.
- Pytest for tests.
- Coverage reporting.
- Static type checking where practical.
- Dependency vulnerability scanning.
- Dependency/license auditing.
- Pre-commit checks.

If the existing repository already standardises tools, follow those conventions unless there is a concrete reason not to.

## F2. Continuous validation

Create commands or scripts that can run:

- Lint.
- Format check.
- Static analysis.
- Unit tests.
- Integration tests.
- Regression tests.
- Backend tests.
- Real model smoke tests.
- Quality benchmark.
- Full benchmark.

The CI pipeline must not claim real GPU inference tests passed on a machine that does not have the required GPU or model.

Use explicit test markers to distinguish hardware-dependent tests.

## F3. Coverage

Measure code coverage, but do not treat coverage percentage as proof of correctness.

Target:

- High coverage for domain logic and request validation.
- Coverage for state transitions and failure paths.
- Coverage for resource cleanup.
- Integration coverage for every public interface.
- Real functional coverage for every advertised model capability.

## F4. Dependency control

- Pin tested versions.
- Record CUDA/runtime compatibility.
- Record custom-node revisions.
- Maintain dependency lock files.
- Audit model licenses.
- Avoid unnecessary dependencies.
- Do not automatically install untrusted extensions.
- Document upgrades and regression results.

---

# PART G: FINAL REPOSITORY DOCUMENTATION

Required documentation at completion:

```text
docs/
├── architecture/
│   ├── SYSTEM_ARCHITECTURE.md
│   ├── COMPONENT_DESIGN.md
│   ├── JOB_LIFECYCLE.md
│   ├── RESOURCE_MANAGEMENT.md
│   ├── MODEL_REGISTRY.md
│   ├── BACKEND_ARCHITECTURE.md
│   ├── QUALITY_ENGINE.md
│   └── POST_PROCESSING.md
│
├── implementation/
│   ├── PHASE_0_BASELINE.md
│   ├── PHASE_COMPLETION_REPORTS/
│   └── IMPLEMENTATION_STATUS.md
│
├── models/
│   ├── MODEL_CATALOGUE.md
│   ├── MODEL_COMPATIBILITY.md
│   ├── MODEL_LICENSES.md
│   └── MODEL_BENCHMARKS.md
│
├── testing/
│   ├── TEST_STRATEGY.md
│   ├── TEST_CASES.md
│   ├── QUALITY_EVALUATION.md
│   ├── STRESS_TESTS.md
│   └── FINAL_TEST_REPORT.md
│
├── interfaces/
│   ├── CLI.md
│   ├── HTTP_API.md
│   ├── MCP_TOOLS.md
│   ├── REQUEST_SCHEMA.md
│   ├── RESPONSE_SCHEMA.md
│   └── MASTER_BRAIN_INTEGRATION.md
│
├── setup/
│   ├── INSTALLATION.md
│   ├── HARDWARE_REQUIREMENTS.md
│   ├── MODEL_SETUP.md
│   └── TROUBLESHOOTING.md
│
└── release/
    ├── RELEASE_CHECKLIST.md
    ├── KNOWN_LIMITATIONS.md
    └── FINAL_ACCEPTANCE.md
```

Adapt this to the actual repository layout rather than blindly creating duplicate documentation structures.

---

# PART H: ANTIGRAVITY EXECUTION PROTOCOL

## H1. How to work

Work phase by phase.

At the start of each phase:

1. Read its objectives.
2. Read the previous phase completion report.
3. Inspect the existing implementation.
4. Prepare a detailed task checklist.
5. Identify dependencies.
6. Implement the work.
7. Run the complete phase test suite.
8. Run regression tests.
9. Fix failures.
10. Generate the phase report.

Do not stop after writing code.

## H2. Phase completion report format

Every phase must produce a report containing:

### Phase summary

- Phase number.
- Objective.
- Implemented components.
- Files created/modified.
- Important architectural decisions.

### Test results

- Total tests.
- Passed.
- Failed.
- Skipped.
- Blocked.
- Real inference tests.
- Hardware-dependent tests.

### Resource results

- Hardware profile.
- Peak VRAM.
- Peak RAM.
- Execution time.
- Cleanup result.

### Defects

- Defects found.
- Fixes applied.
- Remaining limitations.

### Gate decision

One of:

- `PASS`
- `FAIL`
- `BLOCKED`

Only `PASS` permits the next phase to start.

## H3. Blocked phase handling

If a phase is blocked:

1. Identify the exact blocker.
2. Determine whether it is a code defect, dependency issue, hardware limitation, missing API, or architectural decision.
3. Try legitimate fixes.
4. Re-run affected tests.
5. Document anything that cannot be resolved.

Do not silently skip the phase.

Do not mark a phase passed because the remaining work is inconvenient.

## H4. Long-running benchmark handling

Benchmarks may take hours.

The benchmark runner must:

- Save results incrementally.
- Save outputs immediately.
- Support resume.
- Record failed runs.
- Avoid duplicate completed tests.
- Record environment changes.
- Avoid exhausting storage.
- Allow cancellation without corrupting reports.

Do not run all models simultaneously on the 4050.

Run GPU-heavy workloads sequentially.

## H5. Agent self-monitoring

Maintain:

- `IMPLEMENTATION_STATUS.md`
- `CURRENT_PHASE.md`
- `PHASE_CHECKLIST.md`
- `BLOCKERS.md`
- `TEST_RESULTS.md`

Update these as work progresses.

If the coding environment or session is interrupted, the next run must be able to resume from the last verified phase without repeating completed work unnecessarily.

## H6. Final handover report

At the end, provide:

1. Final architecture.
2. Final repository structure.
3. Implemented features.
4. Supported task types.
5. Available models.
6. Models tested locally.
7. Models not tested locally and why.
8. Best model per task category.
9. Best configuration for the RTX 4050.
10. Best inference backend per tested model.
11. Actual VRAM and RAM measurements.
12. Benchmark results.
13. Quality evaluation results.
14. CLI commands.
15. HTTP API details.
16. MCP tool list.
17. Allocator integration details.
18. Known limitations.
19. Remaining blockers.
20. Exact instructions to launch and use the service.

Do not provide a generic "implementation complete" message without this evidence.

---

# FINAL ACCEPTANCE PRINCIPLE

The Jarvis Image Generation Engine is complete only when it is a functioning, independently operable visual production service.

It must not merely generate images. It must understand the requested task, choose an appropriate model, execute within the available resources, evaluate actual output quality, improve defects when possible, apply appropriate post-processing, verify the final result, and return the artifact with accurate metadata and progress history.

**The implementation is complete when the system demonstrates these behaviours through real end-to-end tests, real model inference, actual benchmark results, and verified resource cleanup.**

A feature that exists in code but has not passed its required tests is not complete.

A model that exists in the registry but has not run is not execution-verified.

A generated image that has not been evaluated is not quality-verified.

A phase that has not passed its gate cannot be skipped.

Build the complete system to this standard.