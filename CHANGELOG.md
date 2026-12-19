# Changelog

All notable changes to the offline **EEG Research Workstation** Windows desktop application are documented here.

## [0.9.3] - 2026-12-19

### Light/Dark Design Token Parity, WCAG 2.2 AA Polish & Refreshed Documentation

- **Semantic Theme Token Migration & Light/Dark Parity (`apps/desktop/src/`, `design/tokens.json`, `apps/desktop/src/index.css`)**:
  - Replaced `1,894` hardcoded dark-mode hex colors across `24` TS/TSX files with CSS theme variables (`--bg-*`, `--text-*`, `--border-*`, `--status-*`, `--accent-*`) so Dark and Light laboratory modes render cleanly without dark surface leaks while preserving scientific colormaps and channel trace hues.
  - Darkened Light Mode `--status-warning` (`#9A6700` -> `#855800`) to clear WCAG 2.2 AA contrast (`>= 4.5:1`) across every notice, reaching `0` critical/serious `axe-core` violations across `14/14` tested Dark/Light views.
  - Pinned QEEG white-background topomap electrode overlay ink to `#15181E` with a `#FFFFFF` halo for legibility in both themes.
- **Hierarchy, Control Restraint & Copy Polish**:
  - Consolidated the 6-button QEEG export strip into one accessible **`Export`** dropdown menu (`PNG`, `SVG`, `PDF`, `CSV`, `Parquet`, `Open export folder`).
  - Reserved `--accent-cta` strictly for each screen's single primary action button and neutralized competing red active tabs/filters (`Preprocessing`, `Feature Explorer`, `Statistics & EDA`, `QEEG Brain Mapping`, `Model Training`, `Model Results`, `Settings`).
  - Renamed `Automated Cleaning & Time-Series Pipeline` to `Preprocessing`, removed stale `Auto-Cleaning` text, widened the Help Center rail to `260px` to prevent title truncation, replaced `ONNX Parity` in the Model Results hero row with `Evaluation Scope` (keeping ONNX verification under `Advanced`), added labeled axes and legend to the training curve, added `Start (s)` / `End (s)` labels in `Statistics & EDA`, guarded `listStatisticsRuns()` against `null` responses, hid `Sessions (0)` when empty, unified `µV²` / `µV` units in AI quick-pills, and aligned `Batch EEG` (5 steps) and `Import EEG` (7 formats) labels.
- **Documentation & Screenshots (`README.md`, `docs/screenshots/`, `docs/manual/`)**:
  - Synchronized version `0.9.3` across all manifests, regenerated the offline PDF User Manual, refreshed all `15` per-menu screenshots in `docs/screenshots/`, and updated direct GitHub Releases download links for `.exe`, `.msi`, `-offline-portable.zip`, and `SHA256SUMS.txt`.

## [0.9.2] - 2026-12-15

### MSI Release Publishing, Public Repo Readiness & DevSecOps Hardening

- **Fixed GitHub Release Publishing for `.msi`, `.exe`, and Portable Bundles (`.github/workflows/release.yml`)**:
  - Resolved the `v0.9.1` release pipeline failure where running the NSIS installer check before `msiexec.exe` left the NSIS `HKCU\Software\Adrian Syah Abidin\EEG Research Workstation` path key in registry (`PrevInstallDirNoName`), causing WiX `AppSearch` to override `INSTALLDIR` during the silent `.msi` verification step.
  - Updated `release.yml` to verify `.msi` install/health/uninstall on a clean registry before running and cleanly uninstalling NSIS, verify all portable bundle files (`eeg-research-workstation.exe`, `Run-EEG-Workstation.bat`, bundled PDF manual), and publish all 4 verified assets (`-win64-setup.exe`, `-win64.msi`, `-win64-offline-portable.zip`, `SHA256SUMS.txt`).
- **Public Repository DevSecOps Guards (`.gitignore`, `.githooks/pre-push`, `scripts/check-git-hygiene.sh`, `SECURITY.md`)**:
  - Added explicit blocks for Contec companion files (`*.dhf`, `*.gtr`, `*.ifo`), spreadsheets (`*.xls`, `*.xlsx`), `.cnt`/`.xdf`/`.nwb`, `TM EEG*`, and `.zip`/`.7z`, added a `pre-push` hook, enabled GitHub Secret Scanning, Push Protection, and Private Vulnerability Reporting, and switched the repository visibility to public.
- **Documentation & Version Alignment (`README.md`, `docs/manual/USER_MANUAL.md`, `apps/desktop`, `Cargo.toml`)**:
  - Synchronized version `0.9.2` across all manifests, UI fallbacks, PDF User Manual, and direct GitHub Releases download links.

## [0.9.1] - 2026-12-12

### Windows NSIS, WiX MSI & Portable Packaging Fixes

- **NSIS Installer & Uninstaller Hardening (`apps/desktop/src-tauri/nsis/hooks.nsh`, `apps/desktop/src-tauri/tauri.conf.json`)**:
  - Moved `installMode` (`currentUser`), `compression` (`none`), `installerHooks`, publisher metadata (`Adrian Syah Abidin`), homepage, and copyright directly into `tauri.conf.json`.
  - Restored `$INSTDIR` working directory after post-install runtime extraction (`SetOutPath "$INSTDIR"`) so the Finish-page app runner and shortcuts start cleanly, and updated Add/Remove Programs `EstimatedSize` after unpacking the bundled Python 3.12 runtime.
  - Fixed uninstaller residue where Python bytecode (`resources/python/eeg_worker/__pycache__`) prevented NSIS from removing empty directories, and sped up `runtime/` cleanup during uninstall.
- **Added Self-Contained Windows `.msi` Installer (`apps/desktop/src-tauri/wix/python-runtime.wxs`, `scripts/package-windows.ps1`, `.github/workflows/release.yml`)**:
  - Enabled the WiX `msi` target in `tauri.conf.json` with fixed upgrade code (`ffee5cb5-370c-5d16-ab27-2186bc44ffaf`) and `wix/python-runtime.wxs` deferred silent `WixQuietExec64` custom actions to extract the bundled Python 3.12 scientific runtime (`resources/python/runtime/`) during installation and clean up `runtime/` + `__pycache__` on uninstall.
  - Added SHA-256-verified WiX Toolset 3.14 staging via Windows TLS (`Ensure-WixToolset`) in `scripts/package-windows.ps1` to avoid `tauri-cli` `UnknownIssuer` certificate errors, and added `EEG-Research-Workstation-v0.9.1-win64.msi` to `SHA256SUMS.txt` and `release.yml`.
- **Program Files / Read-Only Install Safety & Portable Launcher (`apps/desktop/src-tauri/src/lib.rs`, `crates/core/src/sidecar.rs`, `scripts/run-workstation.ps1`, `scripts/package-windows.ps1`)**:
  - Fixed `workspace_root()` so machine-wide `.msi` installs in `C:\Program Files\EEG Research Workstation` (or any non-writable folder) store `database/research.sqlite`, `data/`, `reports/`, and `analyses/` under `%LOCALAPPDATA%\org.eegresearch.workstation\workspace` while `resolve_sidecar_paths_with_exe` continues resolving the read-only Python runtime from `<exe_dir>/resources/python/`.
  - Stripped Windows verbatim `\\?\` prefixes (`display_local_path`) before launching `explorer.exe` in `open_local_folder`, `open_user_manual`, and `open_batch_result`.
  - Sped up `Run-EEG-Workstation.bat` direct offline portable launches (avoiding unnecessary PowerShell startup delay when bundled files and WebView2 are present) and added an explicit WebView2 availability check in `Run-EEG-Workstation.bat` and `scripts/run-workstation.ps1`.

## [0.9.0] - 2026-12-03

### Sprint 16 — GelombangAI: Evidence-Based EEG Interpretation, Batch Integration & Clean UI/UX

- **CLI/IPC Grounded Interpretation & Auto-Discovery Fixes (`python/eeg_worker/cli.py`, `evidence_adapter.py`, `ai_assistant.py`, `apps/desktop/src-tauri/src/ai.rs`)**:
  - Fixed `TypeError: run_grounded_assistant() got an unexpected keyword argument 'snapshot'` by routing RAG/snapshot chats cleanly, sanitizing null IPC keys, and wrapping sidecar argument mismatches into actionable `WORKER_ERROR` responses.
  - Connected `data/qeeg/qeeg-*/` outcomes (`item-*/figure_manifest.json`, `band_power.csv`), `latest_feature` Parquet summaries, `eda_json`, and latest imported SQLite recordings automatically to AI Research Assistant, filtering unestimated zero-participant statistics pills.
  - Added Batch QEEG cohort aggregation (`_resolve_qeeg_run_artifacts`, `batch_mode`) reporting participant counts, passband isolation, excluded items, and grand-average spectral summaries.
- **Batch QEEG → AI Workflows & Clean Researcher UX (`BatchResultsExplorer.tsx`, `BatchStepPanels.tsx`, `QeegScreen.tsx`, `BatchScreen.tsx`, `AssistantScreen.tsx`, `App.tsx`)**:
  - Added `Interpret Batch Results` launch buttons in `BatchResultsExplorer` (`QeegScreen`) and `BatchCompletedPanel` (`BatchScreen`), plus active recording/batch switching directly inside `AssistantScreen` (`session` + `recordingsList` props wired from `App.tsx`).
  - Redesigned `AssistantScreen` into a streamlined conversational workspace: collapsed tracebacks behind `Unable to respond` + `Technical details`, hidden empty `Saved Sessions` clutter (`0` sessions), humanized labels (`Research data`, `Supporting data`, `References`, `Analysis details`, plain-English metrics), and concise bilingual EN/ID interpretation formatting.

- **Automatic Analysis JSONs, Clean UX & Synchronous Theme Accessibility (`analysis_artifacts.py`, `App.tsx`, `index.css`, `UiControls.tsx`, `BatchStepper.tsx`, `WorkstationModals.tsx`)**:
  - Persisted validated `analyses/<analysis_id>/` manifests (`cleaning_summary.json`, `qeeg_analysis.json`, `eda_analysis.json`) automatically read by `evidence_adapter.py` and discovered by `ai.rs` (`should_snapshot`).
  - Converted shared UI primitives (`ActionButton`, `BatchStepper`, `ModalFrame`), `App.tsx` (`useLayoutEffect` dark/light `data-theme`), and WCAG Light/Dark contrast tokens (`--text-secondary`, `--text-muted`) to theme variables, achieving zero Impeccable violations (`[]`) and zero Chromium `axe-core` Light/Dark contrast failures across `1024x768`–`1920x1080`.
- **Canonical Evidence Schema & Validated Seed Knowledge Bank (`schemas/EEG_EVIDENCE.schema.json`, `knowledge/eeg/EEG_KNOWLEDGE_BANK.json`, `knowledge_rag.py`)**:
  - Defined immutable EEG Evidence Snapshot JSON contract (`raw`, `cleaned`, `preprocessed`) capturing `snapshot_id`, `source_sha256`, `parent_processing_ids`, `protocol`, `psd_settings`, `bands`, `qc`, provenance-backed `features`, and explicit `unavailable_sections`/`limitations`.
  - Expanded SQLite FTS5 (`porter unicode61`) + BM25 bilingual EN/ID retrieval across 14 verified sources (`R01`–`R14`), 12 datasets (`D01`–`D12`), and 18 evidence cards (`KB-001`–`KB-018`, preserving `pending_domain_review` flags and surfacing contradictory caveats for frontal alpha asymmetry & classifier evaluation).
- **Stage-Aware Snapshot Engine, Structured Local RAG & EEGMAT Pilot (`evidence_adapter.py`, `ai_assistant.py`, `ollama_service.py`, `eegmat_pilot.py`, `cli.py`)**:
  - Added `resolve_evidence_snapshot` (MNE + SciPy Welch + QC scan) with traversal/UNC rejection, strict JSON Schema + Pydantic `validate_structured_rag_response` (`think: false`, `num_ctx: 4096`), 1-retry repair, and deterministic evidence-only offline fallback.
  - Added participant-grouped `StratifiedGroupKFold` EEGMAT cognitive workload classifier pilot (`evaluate_eegmat_cohort`) with per-fold imputation/scaling, 1,000-resample participant bootstrap CIs, dummy baseline comparison, and CPU ONNX parity check (`<= 1e-5`).
- **Tauri IPC, Resources Bundling & GelombangAI UI (`ai.rs`, `lib.rs`, `tauri.conf.json`, `package-windows.ps1`, `AssistantScreen.tsx`, `SignalPreprocessScreens.tsx`, `ResearchWorkbenchScreen.tsx`)**:
  - Wired `build_ai_evidence_packet`, `retrieve_eeg_knowledge`, `run_ai_assistant_chat`, and `export_ai_session` with sandboxed recording lookup, KB/schema packaging, stage pill, Evidence Table, Sources Drawer (`Pending Domain Review`), Method & Provenance drawer, and starter prompts.

### Sprint 15 — EEG AI Research Assistant & Competition Readiness

- **Production UI Cleanup & Navigation Hardening (`App.tsx`, `fixtures.ts`, `lib.rs`, `tauri.conf.json`)**:
  - Removed developer synthetic sample/cohort generators from production UI and Tauri IPC (`generate_sample_file`, `create_and_import_sample`, `start_synthetic_study_job`), keeping scientific test fixtures strictly inside backend unit tests.
  - Simplified sidebar labels (eliminating numeric prefixes), relocated `Help & Manual` cleanly to sidebar footer, removed IPC status banners and internal `INV-*`/`SQLite` implementation jargon, added `AI Research Assistant`, and lowered minimum window width to `1024x680`.
- **Flexible Datasets, Label Audit & Multi-Target Snapshots (`labels_import.py`, `dataset.py`, `003_sprint15_datasets_ai.sql`, `FeatureDatasetScreens.tsx`)**:
  - Added CSV/Excel participant label inspection & import with matched/unmatched/duplicate/missing audit summaries and downloadable `label_audit.csv`.
  - Added support for custom `binary`, `multiclass`, and continuous `regression` research targets (`participant_targets`), `StratifiedGroupKFold` splitting, participant-scoped session identifiers (`_scoped_session_id`), and exploratory unlabeled QEEG/EDA workflows.
- **Leakage-Free Modeling, Regression & Results Dashboard (`trainer.py`, `onnx_export.py`, `infer.py`, `reports.py`, `ModelsResultsSettingsScreens.tsx`)**:
  - Moved `SimpleImputer(strategy="median")` + `StandardScaler()` strictly inside per-fold sklearn pipelines; added continuous regression estimators (`ridge`, `svr_rbf`, `random_forest_reg`) with ONNX parity verification (`<= 1e-5`).
  - Added full epoch-level and participant-level metrics (`Accuracy`, `Precision`, `Recall`, `Macro F1`, `ROC-AUC`, `Brier`, `ECE`, `MAE`, `RMSE`, `R²`, `Pearson r`), dynamic `C x C` confusion matrices, `CleanEEGNet` train-only validation split with early stopping & loss curves, and real out-of-fold report exports.
- **Local-First Ollama Runtime, DPAPI Secrets & Evidence-Grounded AI Assistant (`secrets.py`, `ollama_service.py`, `evidence_adapter.py`, `ai_assistant.py`, `ai.rs`, `AssistantScreen.tsx`)**:
  - Added loopback Ollama discovery (`127.0.0.1:11434`), RTX-VRAM quantized fit guidance, strict separation of local GGUF vs `:cloud`/`-cloud` tags, approval-gated daemon start/installer/model pulls, Win32 DPAPI encrypted Cloud key storage, opt-in redacted-context Cloud consent, and zero silent fallback.
  - Implemented read-only SHA-256 `EvidencePacket` grounding (`EV-*` citation IDs, `unavailable` field guards, stale revision detection, prompt-injection sanitization, post-generation numeric/citation/non-diagnostic validation with 1-retry repair), persistent SQLite chat history, Markdown/JSON export, and 1-click `Interpret results` workflows from QEEG, Feature Explorer, Statistics & EDA, and Model Results.

## [0.8.0] - 2026-11-27

### Self-Contained Windows Installer & Release Alignment

- **Self-Contained NSIS Setup (`scripts/package-windows.ps1`, `apps/desktop/src-tauri/nsis/hooks.nsh`, `tauri.conf.json`)**:
  - Bundled the locked Python 3.12 scientific runtime (`python-runtime.tar.gz`) directly inside `EEG-Research-Workstation-v0.8.0-win64-setup.exe` with silent `NSIS_HOOK_POSTINSTALL` extraction into `resources/python/runtime/` and clean `NSIS_HOOK_PREUNINSTALL` removal, eliminating manual terminal setup.
  - Enabled `webviewInstallMode = "downloadBootstrapper"` (silent) so clean Windows installations without Microsoft Edge WebView2 install it automatically during setup while Windows 11 skips network downloads.
  - Updated `Run-EEG-Workstation.bat` in `EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip` to pass `-ExecutionPolicy Bypass` so offline portable launches work on fresh Windows installs without terminal configuration.

### Sprint 14 — Batch QEEG Brain Mapping & Bulk Research Export

- **End-to-End Batch QEEG Engine (`python/eeg_worker/qeeg.py`, `tests/test_sprint14_batch_qeeg.py`)**:
  - Implemented multi-participant QEEG batch execution in `_execute` and `bulk_export` generating BIDS-inspired cohort deliverables: individual participant directories (`participants/<sub_id>/<ses_id>/<rec_id>/`), cohort power table (`cohort_band_power.csv`), descriptive statistics table (`descriptive_statistics.csv`), batch execution summary (`batch_summary.csv`), batch manifest (`batch_qeeg_manifest.json`), and publication-ready multi-page PDF (`batch_report.pdf` via Matplotlib `PdfPages`).
  - Implemented channel-wise cohort grand-average spectral topographies ($\bar{P}(c, b) = \frac{1}{N}\sum P_i(c, b)$) adhering strictly to biomedical numerical averaging standards without image-level pixel degradation.
  - Added robust per-participant error isolation ensuring partial failures never terminate cohort processing.
- **Tauri Rust IPC Export Dispatcher (`apps/desktop/src-tauri/src/qeeg.rs`, `apps/desktop/src-tauri/src/lib.rs`, `ipc.ts`)**:
  - Added `export_batch_qeeg` IPC command with strict path sandboxing, format filtering (PNG, SVG, PDF, CSV, Parquet, JSON), selective item exports, and native ZIP archive creation via Windows `tar.exe`.
- **UI/UX Batch Results Explorer & Bulk Export (`BatchResultsExplorer.tsx`, `ExportModal.tsx`, `QeegScreen.tsx`)**:
  - Built `BatchResultsExplorer` with real-time summary status counters (`Total`, `Mapped`, `Needs Review`, `Failed`), search & filter toolbar, bulk participant selection checkboxes, and 1-click `View Maps` preview switcher.
  - Built `ExportModal` allowing researchers to customize export formats (PNG, SVG, PDF, CSV, Parquet, JSON), export scope (`All Completed` vs `Selected Participants`), project name, and ZIP archive packaging.
  - Added batch scope selector (`All batch recordings` vs `Active recording only`) and dynamic batch CTA button in `QeegScreen.tsx`.
- **Batch Pipeline & Workflow Integration (`BatchScreen.tsx`, `BatchStepPanels.tsx`, `App.tsx`)**:
  - Added QEEG configuration controls in Batch Step 4 (Processing Configuration) and Step 5 (Review & Start) summary grid.
  - Added 1-click `View Batch Brain Maps (QEEG)` button in `BatchCompletedPanel` seamlessly navigating researchers from completed preprocessing to batch brain mapping.
- **Automated Verification & Release**:
  - Vitest integration tests in `apps/desktop/src/__tests__/batch-qeeg-integration.test.tsx` verifying batch controls, completed batch routing, explorer interactions, export modals, and 0 WCAG 2.2 AA critical/serious violations.
  - Python tests in `tests/test_sprint14_batch_qeeg.py` verifying file formats, cohort grand averages, descriptive statistics, and multi-page PDF generation.

### Sprint 13 — Unified EEG Analysis Workflow & QEEG UX Hardening

- Unified analysis workflow across Preprocessing, Feature Explorer, and QEEG Brain Mapping with shared analysis state.
- Implemented selective channel analysis, regional presets (Frontal, Central, Temporal, Parietal, Occipital), and 3-mode spatial degradation (Mode A Full Scalp $\ge 8$ ch, Mode B Regional 4–7 ch, Mode C Sensor-Level $< 4$ ch polar azimuthal nodes).
- Added passband-aware 30–40 Hz Limited Gamma preset to eliminate false "Unavailable" status when 1–40 Hz cleaning filters are active.

### Sprint 12 — QEEG Montage Repair, Interactive Signal Explorer & Brain Movie

- Validate binary EDF/BDF declared data-record counts before import and QEEG (`CORRUPT_SOURCE`). Separate scalp location review (`Review channel positions and reference labels`) from the stored EEG reference and support 1-click `Load reviewed standard 10–20 proposals` with verified sensor subsets (isolating unmapped `Add_lead` channels).
- Add **EEG32 sub-band preset** (`Delta`, `Theta`, `Alpha1`, `Alpha2`, `Beta1`, `Beta2`) alongside standard 5-band QEEG, canonicalize `settings.bands` by ascending frequency across Rust `serde_json` (`BTreeMap`) IPC boundaries in `python/eeg_worker/qeeg.py::settings_for`, and enforce disjointness + `>= 2/window` Hz frequency-bin bounds.
- Add waveform-driven interval selection, visual Recording Overview bar, `Channels and QC` (`GOOD/REVIEW/BAD/UNKNOWN` pills with metric tooltips + `Select valid EEG`), time-linked Welch PSD (`Linear` / `Log₁₀` axis toggle), per-band GridSpec topomap formatting without colliding scientific multipliers, optional log power, and reference-checked Raw/Cleaned overlays.
- Add bounded scalp-power Brain Movie playback (`<= 24` measured windows, fixed color scale) and frame export, butterfly display, single/dual measurement cursors (`~Hz` period estimate), artifact shading, Butterworth band-isolated display traces, STFT spectrogram, keyboard-focusable scrollable trace strip (`tabIndex={0}`), and SciPy Welch/STFT numerical parity tests (`tests/test_sprint12_qeeg.py`) + native WebView2 verification (`scripts/verify-sprint12-native.mjs`).
- Give scalp maps horizontal color scales, explicit head-edge extrapolation, and percentage-point units for paired relative-power differences. Show electrode markers by default and leave contours off unless requested and supported by the spread in sensor values.

### Batch EEG Import 5-Step Guided Workflow Redesign & Accessibility

- Refactored `BatchScreen.tsx` into modular `apps/desktop/src/components/batch/` wizard (`Step 1` Scan -> `Step 2` Research Overview -> `Step 3` Review Participants compact paginated table with search/filters/bulk folder assignment/Undo -> `Step 4` Configure & Output with progressive disclosure -> `Step 5` Review & Start with blocker jump buttons).
- Hardened spotlight popover & onboarding contrast for WCAG 2.2 AA compliance (`OnboardingPrimitives.tsx`, `onboarding.ts`) and added `batch-redesign.test.tsx` + `batch-redesign.spec.ts` E2E verification across 30-row flows.

## [0.7.0] - 2026-11-22

- Added QEEG Brain Mapping for cleaned EDF/BDF, completed batches, and Research Workspaces with verified timelines.
- Added Welch band-power maps, per-channel tables, and matched before/after figures with common limits and signed differences.
- Added offline figure exports and provenance manifests with montage, preprocessing, QC, settings, and checksums. Numeric tables remain available when electrode geometry cannot support a map.

## [0.6.0] - 2026-11-22

### Sprint 10 — Progressive Onboarding, Batch-to-Research Continuity & Bundled PDF User Manual

- **Batch-to-Research Continuity (`lib.rs`, `BatchScreen.tsx`, `ResearchWorkbenchScreen.tsx`)**:
  - Added Rust IPC `find_linked_research_workspaces` and `register_workspace_link` (`database/workspace_links.json`) verifying `batch_id`, `batch_manifest.json` SHA-256, `workspace.json`, and `research.sqlite` (`VALID`, `MULTIPLE`, `MISSING`, `STALE`, `CORRUPT`).
  - `Batch EEG` `COMPLETED` card now runs automatic workspace lookup, separates worker execution completion from QC sign-off (`COMPLETED != QC/ML ready`), adds 1-click `Inspect N skipped/failed recordings` filters, and links directly to `Research Workbench` via `Continue Research` without re-typing paths.
  - `Research Workbench` auto-reopens single `VALID` workspaces (including cold restart via `eeg_ws_active_research_workspace_v1`), surfaces explicit choosers for `>1` valid matches, guides `MISSING/STALE/CORRUPT` recovery (`Locate Existing Workspace` with unlocked `browse()`), pre-fills sibling `Research destination`, and collapses setup bars into `Active Research Workspace` + Research Readiness Checklist.
- **Progressive Contextual Onboarding (`OnboardingPrimitives.tsx`, `onboarding.ts`)**:
  - Added `WelcomeGoalSelector`, upgraded `EmptyState`, backend-state-driven collapsible `DockableTaskChecklist`, viewport-clamped non-modal `AnchoredSpotlightPopover` (`<= 3` consecutive steps, auto-opening `<details>`, `Escape`/`Maybe Later`/`Back`, suppression on missing targets), `FieldRequirementBadge` (`Required` / `Optional` / `Review Required`), and persistent preferences (`eeg_ws_onboarding_prefs_v1`, zero EEG/PII data).
- **Offline Help Center & Bundled PDF Manual (`OfflineHelpHub`, `docs/manual/`)**:
  - Exposed global `Help & Manual` (`F1`) modal and `10 Settings` card backed by 6 offline searchable topics and Rust IPC `get_user_manual_info` / `open_user_manual`.
  - Authored and PdfCraft-verified 15-page `docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf` (`SHA-256: 96650F97B49C44B2A38574049A63FFF24A39671D9749584DFE0931D838B13EAA`) bundled in NSIS installer and offline portable ZIP (`resources/docs/`).

## [0.5.0] - 2026-11-22

### Sprint 09 — UI/UX Hardening, Micro-Interactions, Accessibility & End-to-End Verification

- **Design System & FigCraft Assets**: Updated `design/tokens.json` and `design/EEG-Research-Workstation.figcraft` (41 design variables, `S09` state matrices, async skeleton states, and `1280x720` / `1440x900` desktop frames) preserving the obsidian `#0B0C0F` / crimson `#C63338`–`#E5484D` identity with accessible contrast ratios (`>= 4.8:1`).
- **Rust IPC Additions (`apps/desktop/src-tauri/src/lib.rs`)**: Added `list_jobs` and validated `open_local_folder` / `resolve_local_folder_target` commands so saved offline artifacts can be opened in Windows Explorer safely without accepting unsafe paths or protocols.
- **Truthful Async & Loading UX (`lib/ipc.ts`, `UiControls.tsx`, `WorkstationPrimitives.tsx`, all screens)**:
  - Unified backend status model (`IDLE / QUEUED / RUNNING / COMPLETED / FAILED / CANCELLED / REVIEW_REQUIRED`), indeterminate bars when `QUEUED` or `0/1` (eliminating fabricated `2%` progress), worker-confirmed `Canceling…` disabled states, and inline `Retry` recovery actions.
  - Added synchronous `inFlightRef` duplicate-submission guards across probe/import, preprocessing, feature extraction, statistics/ANOVA, batch runs, synthetic benchmarks, dataset snapshots, ML training, and ONNX inference/report export.
  - Added `OverviewSkeleton`, `TableSkeleton`, and `ChartSkeleton` with `role="status"` and reduced-motion support.
- **Micro-Interactions, Navigation & Session Efficiency (`App.tsx`, `ToastProvider.tsx`, `workspaceCache.ts`)**:
  - Added `<nav aria-label="Breadcrumb">`, `Back` button + `Alt+ArrowLeft` keyboard shortcut, header Active Job Pill click-to-jump, deduplicated accessible toast feedback (`ToastProvider`), drag-and-drop file/folder import (`tauri://drag-drop` + HTML5), recent Batch/Research workspace history, contextual `Batch` and `Results` transitions, and session-scoped `psdCache` / `statsCache` + `localStorage` route restoration.
- **Accessibility & Performance**:
  - Added `ModalFrame` focus trapping, `Escape` closing, trigger focus restoration, prop resynchronization, and `aria-invalid` / `aria-describedby` inline validation.
  - Fixed WCAG 2.2 AA violations identified by automated `axe-core` checks (`aria-prohibited-attr`, WCAG 2.5.3 `label-content-name-mismatch` on channel toggle buttons, and disabled Back/secondary button span contrast).
  - Virtualized large tables (`VirtualizedDataTable`) with sorting (`aria-sort`), empty-vs-no-match differentiation, keyboard row activation, memoized `SignalWaveformSvg` / `CorrelationHeatmapGrid`, and `@media (prefers-reduced-motion: reduce)`.
- **Scientific Preservation**: Zero modifications to scientific DSP, preprocessing, EDA, statistics, LOSO splitting, ML training, or ONNX parity math (`python/eeg_worker/*.py`); all 71 Pytest tests pass unchanged.

## [0.4.0] - 2026-11-21

- Integrated Sprint 08 reviewed EEG32 timeline alignment, experimental statistical designs (`one_sample_t`, `welch_t`, `paired_t`, `one_way_anova`, `welch_anova`, `rm_anova`), and reusable ONNX research workflows.

## [0.3.0] - 2026-11-20

- Added Sprint 06 Batch EEG multi-participant ingestion (`EDF/BDF/ZIP/RAR`), disambiguation review, Excel timestamp linking, and Sprint 07 post-acquisition Research Workbench.

## [0.2.0] - 2026-11-19

- Added Sprint 04–05 single-stroke EEG Signal Explorer, MNE Auto-Cleaning backend, Welch PSD / Parquet features, 32-channel EDA & correlation matrix with pseudoreplication guards, and LOSO / EEGNet / ONNX parity verification.

## [0.1.0] - 2026-11-18

- Initial Windows 11 x64 offline Tauri v2 + Rust + Python MNE workstation foundation.
