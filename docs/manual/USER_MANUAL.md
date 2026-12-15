# EEG Research Workstation — Offline User Manual

**Version:** `0.9.2`  
**Platform:** Windows 11 x64 (`Tauri v2` · `React 19` · `Rust Core` · `Python 3.12 / MNE / ONNX Runtime`)  
**Scope Notice:** **RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.**

---

## Table of Contents

1. [Product Purpose and Limitations](#1-product-purpose-and-limitations)
2. [Interface Navigation & Guided Onboarding](#2-interface-navigation--guided-onboarding)
3. [Installation and Offline Runtime](#3-installation-and-offline-runtime)
4. [Single EDF/BDF Recording Processing (`Import EEG`–`Preprocessing`)](#4-single-edfbdf-recording-processing-import-eegpreprocessing)
5. [Batch ZIP/RAR/Folder Processing (`Batch EEG`)](#5-batch-ziprarfolder-processing-batch-eeg)
6. [EDF/BDF Disambiguation and Participant Mapping](#6-edfbdf-disambiguation-and-participant-mapping)
7. [Preprocessing Presets and QC Review](#7-preprocessing-presets-and-qc-review)
8. [Understanding `COMPLETED`, `SUCCEEDED`, `SKIPPED`, and `FAILED`](#8-understanding-completed-succeeded-skipped-and-failed)
9. [Continuing to Research Workbench (`Continue Research`)](#9-continuing-to-research-workbench-continue-research)
10. [Opening, Reopening, and Recovering Existing Workspaces](#10-opening-reopening-and-recovering-existing-workspaces)
11. [Excel Time Frame & Condition Mapping (`Timeline` vs `Metadata`)](#11-excel-time-frame--condition-mapping-timeline-vs-metadata)
12. [EDA, Welch PSD, and Feature Explorer](#12-eda-welch-psd-and-feature-explorer)
13. [Correlations, Mean Tests, and ANOVA Prerequisites](#13-correlations-mean-tests-and-anova-prerequisites)
14. [Machine Learning, AI Assistant, and ONNX Limitations](#14-machine-learning-ai-assistant-and-onnx-limitations)
15. [Research Exports and Reproducible Evidence Packs](#15-research-exports-and-reproducible-evidence-packs)
16. [Troubleshooting](#16-troubleshooting)
17. [Security, Privacy, and Scientific Validity](#17-security-privacy-and-scientific-validity)
18. [Glossary and Version Information](#18-glossary-and-version-information)

---

## 1. Product Purpose and Limitations

EEG Research Workstation is a local, offline-first desktop application designed for psychology, psychophysiology, and EEG research teams processing 1–32+ channel acquisitions on Windows 11 x64.

- **Two complementary pipelines:**
  - **Single-Recording Pipeline (`Import EEG` → `Overview` → `Signal Explorer` → `Preprocessing` → `Feature Explorer` → `Statistics & EDA` → `Datasets & Labels` → `Model Training` → `Model Results` → `AI Research Assistant`):** Operates on individual files stored in the local SQLite database (`database/research.sqlite`).
  - **Multi-Participant Batch Pipeline (`Batch EEG` → `Research Workbench` → `QEEG Brain Mapping` → `Model Training` → `Model Results` → `AI Research Assistant`):** Processes entire study folders, `.zip`, or `.rar` bundles into verifiable, SHA-256-checked participant directories (`batch-*`) and cohort review workspaces (`research-*`).
- **Explicit non-diagnostic boundary:** Classification outputs (`PREDICTED` / `ABSTAIN`), spectral metrics, and statistical inferences are strictly for research analysis. The workstation does not provide medical or diagnostic interpretation.
- **Zero fabricated labels:** The workstation never guesses study groups, experimental conditions, or clinical significance from folder names. When verified labels are absent, inferential hypothesis tests return `NOT_ESTIMABLE` and supervised training remains `BLOCKED — LABELS REQUIRED`.

![Welcome Workflow Selector and Actionable Empty State](screenshots/01-welcome-empty.png)

---

## 2. Interface Navigation & Guided Onboarding

Every screen shares a consistent navigation shell:

- **Left Sidebar (Collapsible, 14 Screens + Help & Manual):** Grouped under `Workspace` (`Import EEG`, `Batch EEG`, `Overview`, `Signal Explorer`, `Preprocessing`, `Feature Explorer`, `Statistics & EDA`), `Research & AI` (`Research Workbench`, `QEEG Brain Mapping`, `Datasets & Labels`, `Model Training`, `Model Results`, `AI Research Assistant`), and `System` (`Settings`, `Help & Manual`). Toggle icon-only mode anytime using the sidebar collapse button.
- **Top Header Bar:**
  - **`Back` (`Alt+Left`):** Steps backward through recent screens.
  - **Breadcrumb:** Displays active group, current screen, and loaded recording filename when viewing single-recording workspaces.
  - **Active Job Pill:** Appears whenever background MNE/Batch/Training jobs run; clicking jumps directly to the active job screen.
  - **Dark / Light Theme:** Switch between Dark lab canvas and Light high-contrast mode in **`Settings → Appearance`**.
  - **`Help & Manual` (`F1`):** Accessible from the sidebar footer to open the **Help Center & User Manual** and launch this PDF User Manual.
- **Contextual Onboarding Primitives:**
  - **Welcome Goal Selector:** Optional starting chooser (`Process a Single EEG Recording`, `Process Multiple Participants`, `Continue Previous Research`, or `Maybe Later`). Never locks sidebar controls.
  - **Contextual Step Guidance:** Overview progress summary tracking real completed backend artifacts (`1..5`) for Single or Batch workflows.
  - **Anchored Spotlight Popover:** Non-modal contextual tip (`<= 3` consecutive steps per task) anchored directly to the next actionable button. Advances automatically when the action completes; dismiss anytime with `Maybe Later`, `Close`, or `Escape`.
  - **Requirement Badges & Tooltips:** Inputs carry semantic `Required`, `Optional`, or `Review Required` tags plus `?` help tooltips.

![Offline Help Center, Goal Replay, and PDF Manual Card](screenshots/08-help-hub.png)

---

## 3. Installation and Offline Runtime

### Option A — Windows Installer (`EEG-Research-Workstation-v0.9.2-win64-setup.exe`)
1. Double-click **`EEG-Research-Workstation-v0.9.2-win64-setup.exe`** and follow the setup wizard (`Next -> Install`). No Windows administrator password is required (installs under `%LOCALAPPDATA%\EEG Research Workstation`).
2. The installer bundles the desktop executable, locked Python `3.12` scientific runtime (`mne`, `scipy`, `statsmodels`, `pyarrow`, `scikit-learn`, `torch`, `braindecode`, `onnxruntime`), and offline PDF manual (`resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`), and configures WebView2 automatically if missing. No manual terminal steps are required.
3. Launch **EEG Research Workstation** from the Desktop or Start Menu shortcut.

### Option B — Windows Enterprise Installer (`EEG-Research-Workstation-v0.9.2-win64.msi`)
1. For university lab computers or IT-managed shared workstations, run **`EEG-Research-Workstation-v0.9.2-win64.msi`** (installs machine-wide into `C:\Program Files\EEG Research Workstation`).
2. Research workspaces, recordings, and `research.sqlite` are automatically stored per user inside `%LOCALAPPDATA%\org.eegresearch.workstation\workspace` so standard lab accounts never hit Program Files write restrictions.

### Option C — Offline Portable Bundle (`EEG-Research-Workstation-v0.9.2-win64-offline-portable.zip`)
1. Extract the `.zip` archive to a writable local folder (e.g., `D:\Tools\EEG-Workstation`).
2. Double-click **`Run-EEG-Workstation.bat`** (or **`eeg-research-workstation.exe`**).
3. Zero internet connection is required once Microsoft Edge WebView2 x64 Runtime is present on Windows 10/11.

---

## 4. Single EDF/BDF Recording Processing (`Import EEG`–`Preprocessing`)

Use the `Workspace` screens (`Import EEG` through `Statistics & EDA`) when exploring or cleaning one recording at a time:

1. **`Import EEG`:** Drag and drop an `.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, `.csv`, `.xlsx`, or `.rar` file (or click **`Browse Native File...`**). Tabular CSV/XLSX files expose a 50-row preview and column mapping wizard (time column, EEG channels, voltage unit `µV`/`mV`/`V`, sampling rate Hz). Click **`Import EEG`** to lock a read-only SHA-256 copy under `data/raw/`.
   - *Tip:* If you drop a folder containing multiple recordings in `Import EEG`, click **`Open All in Batch EEG ->`** to switch to batch processing cleanly.
2. **`Overview`:** Shows the loaded recording filename, channel RMS inventory, and Recent Batch/Research Studies switcher (`Workflow readiness` is available on demand).
3. **`Signal Explorer`:** Inspect interactive multichannel traces (`5s` / `10s` / `20s` windows), toggle the channel inspector drawer (`Show channels` / `Hide channels`), adjust vertical gain (`µV/div`), switch montages (`As recorded`, `Average Reference`, `Bipolar Longitudinal`), toggle bad channels, or add SQLite event annotations.
4. **`Preprocessing`:** Choose an EEG passband preset (`1–40 Hz`, `1–45 Hz`, etc.), expand **`Advanced cleaning parameters`** if needed, and click **`Clean EEG`**. Compare *Before vs After* traces and optionally export a **`Clean EEG Package (ZIP)`**.

![Single Recording Import and Preprocessing](screenshots/02-single-workflow.png)

---

## 5. Batch ZIP/RAR/Folder Processing (`Batch EEG`)

Use **`Batch EEG`** when processing multiple participant folders, archives, or multi-file datasets:

1. Drag and drop your local folder (e.g., `D:\Study\Control_Post`), `.zip`, or `.rar`, or click **`Browse folder`** / **`Browse recordings or archive`**.
2. Click **`Scan sources`**. The scanner reads headers safely in read-only mode without modifying original files, skips vendor companion files (e.g., `.dhf`, `.eeg`, `.gtr`, `.ifo`) and nested archives safely, and runs **`Measure research overview`** automatically to verify headers and channel counts.
3. Review the logical acquisition rows (paginated at 25/page, searchable by participant/folder/stem, filterable by `All`, `Unresolved pairs`, `Included`, `Excluded`).
4. Check **`Exclude`** for any folders that should not enter cohort analysis (for example, test folders or incomplete subjects missing from your timeline log).

![Batch EEG Review and Configuration](screenshots/03-batch-review.png)

---

## 6. EDF/BDF Disambiguation and Participant Mapping

- **Why EDF/BDF Pairs Occur:** Many EEG32 acquisitions save duplicate exports inside `EEG32BDFCase\*.BDF` and `EEG32EDFCase\*.EDF` for the same participant. Processing both silently would double-count that subject.
- **1-Click Resolution:** Click **`Choose BDF for unresolved pairs`** (recommended: BDF stores 24-bit resolution vs EDF 16-bit) or **`Choose EDF for unresolved pairs`**. Watch the `Unresolved pairs` filter badge drop to `0`.
- **Required vs Optional Metadata:**
  - `Output folder` (**Required**): Choose a new destination **outside** your source folder.
  - `Study group` and `Measurement visit` (`pre` / `post`) (**Optional**): Leave blank when processing a single group (e.g., `Control_Post`). Only assign both fields via **`Assign group and visit to folder`** when combining multiple experimental groups or Pre/Post visits in one batch.
  - `Verified condition mapping (CSV/XLSX)` (**Optional**): Accepts only a flat CSV/XLSX table with `participant_id`, `recording_id`, `condition`. **Do not** load multi-sheet Excel `Time Frame - *.xlsx` workbooks here — those belong in **`Research Workbench → Timeline`**.
- **Final Approval:** Once the amber **`Approval requirements remaining`** bar clears, check **`Approve participant mappings, sources and processing settings`** and click **`Run approved batch`**.

---

## 7. Preprocessing Presets and QC Review

- **Batch Presets:**
  - **`Research default`:** `500 µV` clipping ceiling, `0.1 µV` flatline floor, `2 s` epoch duration, `50%` overlap.
  - **`Strict amplitude QC`:** Tighter `250 µV` clipping / `0.5 µV` flatline thresholds.
- **Human QC Sign-Off in `Research Workbench → QC Review`:**
  - Every succeeded recording starts in `needs_review` status until explicitly reviewed.
  - Select any recording and click **`Inspect measured QC`** to examine **`Before and after`** waveforms, **`Measured Welch PSD`**, and retained vs rejected epoch counts.
  - Enter **`Reviewer`** and **`Review reason`**, then click **`Include inspected recording`** (or click **`Include N unreviewed QC-passing recordings`** to bulk-approve all QC-passing recordings in one step).

---

## 8. Understanding `COMPLETED`, `SUCCEEDED`, `SKIPPED`, and `FAILED`

- **`COMPLETED` / `COMPLETED_WITH_ERRORS`:** The background batch worker finished running without crashing and wrote all manifests cleanly. **It does NOT mean all recordings are included in inferential statistics or ready for supervised ML.**
- **`SUCCEEDED`:** Raw header validated, signal cleaned, retained epochs saved, and Parquet/CSV features extracted.
- **`SKIPPED`:** Intentionally excluded during `Review recording sources` (e.g., checked `Exclude`).
- **`FAILED`:** Isolated recording error (e.g., unreadable header or failed QC gate); other participants remain unaffected.
- **Quick Filter:** Use **`Inspect N skipped recordings`** or **`Inspect N failed recordings`** directly in the `COMPLETED` summary card to jump straight to those entries.

![Batch COMPLETED and Continue Research Continuity](screenshots/04-batch-completed.png)

---

## 9. Continuing to Research Workbench (`Continue Research`)

Sprint 10 eliminates redundant folder re-entry between **`Batch EEG`** and **`Research Workbench`**:

1. When a batch finishes (`COMPLETED` or `COMPLETED_WITH_ERRORS`), the workstation automatically calls `find_linked_research_workspaces` using the verified `batch_id` and `batch_manifest.json` SHA-256 checksum.
2. The status card displays the discovered link state immediately (`Linked Research Workspace found`, `Multiple linked workspaces found`, `Workspace recovery needed`, or `Ready for Research Workbench`).
3. Click **`Continue Research`**:
   - **1 Valid Workspace:** Reopens that exact workspace immediately without duplicating folders or asking for paths again.
   - **0 Workspaces Yet:** Carries your `Validated batch folder` automatically and pre-fills a smart sibling **`Research destination`** (e.g., `..\Research`), so workspace creation takes one click on **`Create research workspace`**.

---

## 10. Opening, Reopening, and Recovering Existing Workspaces

- **Multiple Valid Matches:** If more than one valid `research-*` workspace matches your batch SHA-256, **`Research Workbench → Overview`** presents an explicit chooser list with **`Open Workspace`** buttons.
- **Cold Restart & Recent Studies:** The active workspace pointer (`eeg_ws_active_research_workspace_v1`) and recent studies list (`Overview → Recent Batch & Research Workspaces`) reopen workspaces in 1 click across sessions.
- **Missing, Stale, or Corrupt Recovery (`MISSING` / `STALE` / `CORRUPT`):** If an existing workspace folder was moved, deleted, missing `research.sqlite`, or its upstream batch manifest changed, the UI shows an explicit recovery notice with **`Locate Existing Workspace`** and a pre-filled **`Create Fresh Workspace`** form.
- **Active Workspace Overview:** Once open, the setup form collapses into **`Active Research Workspace`**, surfacing the live **Research Readiness Checklist**, conditional **`Recommended next step`** CTA, **`Cohort inventory`**, and clean export controls right away.

![Research Workbench Guided Overview and Checklist](screenshots/05-research-workbench.png)

---

## 11. Excel Time Frame & Condition Mapping (`Timeline` vs `Metadata`)

- **Option 1 — Multi-Sheet Excel Workbooks (`Research Workbench → Timeline`):**
  1. Click **`Browse projects and workbooks`**, add `Time Frame - TM - *.xlsx`, and click **`Discover project sources`**.
  2. Select your workbook → **`Inspect workbook`** → pick the participant sheet → **`Inspect worksheet cells`**.
  3. Match the recording in **`Timeline recording`** (click **`Find exact participant matches`** to filter).
  4. Click **`Use EEG32 sample positions (... remarks)`** to populate Remark/Condition, Position/Start sample, Duration, `fs`, and default label dictionary automatically.
  5. Enter **`Participant-to-recording evidence`**, click **`Preview alignment`**, verify `READY_FOR_REVIEW`, enter **`Timeline reviewer`** + **`Timeline review reason`**, and click **`Approve alignment`**.
- **Option 2 — Flat Condition Table (`Research Workbench → Metadata`):** Upload a CSV/TSV/XLSX with required columns `participant_id`, `session_id`, `recording_id`, `condition`, `source`, click **`Preview metadata`**, verify `matched`, and **`Approve metadata`** (for `Statistics`, uncheck `Require approved timeline intervals` if using `Metadata` without `Timeline`).
- **Without Either:** You can still run **Descriptive Cohort EDA**, **Channel Correlations**, **Before/After QC**, and **Per-Recording Features & Synchronous Correlation (`Whole retained recording`)**, plus export **QC-reviewed cleaned signals & unlabeled epoch tensors**.

![Timeline Alignment and QC Inspection](screenshots/06-timeline-qc.png)

---

## 12. EDA, Welch PSD, and Feature Explorer

- **Why `Research Workbench → Features` Displays Per Recording:** Participant recordings vary in duration and artifact spans, so time-indexed **`Retained-window feature trajectory`** and per-channel **`Welch PSD`** inspect one selected recording at a time (`Features` tab).
- **How to View Batch-Wide Features & Descriptive EDA Across All Participants:**
  1. In **`Research Workbench → Statistics`**, choose `Design = Descriptive`, select any `Dependent feature`, and click **`Run analysis and generate evidence`**.
  2. Switch to **`Figures & Tables`** to inspect cohort participant tables, descriptive quartiles, and Pearson/Spearman channel correlations across all included subjects.
  3. Or inspect the automatically generated CSV/Parquet files inside `<batch_output>\cohort\` (`participant_channel_means.csv`, `cohort_eda.csv`, `cohort_channel_correlations.csv`, `cohort_features.parquet`).
- **Single-Recording Interactive EDA (`Feature Explorer` & `Statistics & EDA`):** Single files imported via `Import EEG` offer cached Welch PSD (`µV²/Hz` / `%/Hz`), `32×32` keyboard-navigable correlation heatmaps, and per-channel distribution histograms.

---

## 13. Correlations, Mean Tests, and ANOVA Prerequisites

- **Unit of Analysis (`participant_id`):** Epoch observations are aggregated to participant-level means before testing so epoch counts (`2 s` sliding windows) never inflate degrees of freedom (`pseudoreplication guard`).
- **Supported Statistical Designs:**
  - `Descriptive`: Works immediately after QC approval (`>= 1` included participant).
  - `One-sample t`: Requires QC approval + prespecified finite `Reference mean` + Hypothesis.
  - `Welch t (independent)` & `Paired t`: Requires **`>= 2` approved conditions** (or matching group/visit axes).
  - `One-way ANOVA`, `Welch ANOVA`, & `Repeated-measures ANOVA`: Requires **`>= 3` approved conditions/groups**.
- **Correction & Blocking (`NOT_ESTIMABLE`):** Multiple comparisons across channels apply **`Holm`** or **`Benjamini–Hochberg (FDR)`**. Missing group balance, incomplete participant design, or zero variance cleanly returns `NOT_ESTIMABLE` with the exact blocking reason.

![Statistics EDA and Evidence Export](screenshots/07-statistics-models.png)

---

## 14. Machine Learning, AI Assistant, and ONNX Limitations

- **Subject-Disjoint Splits & Leakage-Free Preprocessing:** Both Batch phase models and Single-Recording models split strictly by `participant_id` **before** windowing (`LeaveOneGroupOut` / `GroupKFold`), verifying `0 shared subjects` between train and test folds, and fit `SimpleImputer` + `StandardScaler` exclusively inside each fold's training split.
- **How to Train Models (`Model Training` & `Datasets & Labels`):**
  1. In **`Datasets & Labels`**, click **`Import labels`** to audit CSV/XLSX participant labels (`binary`, `multiclass`, or continuous regression target) with unmatched/duplicate checks, OR approve timeline phase intervals (`Research Workbench → Timeline`) on `>= 2` QC-included participants, then click **`Prepare dataset`**.
  2. In **`Model Training`** (`Train model`), pick Classical ML (`Logistic Regression`, `SVM-RBF`, `Random Forest`, `Shrinkage LDA`, `Ridge`, `SVR-RBF`, `Random Forest Reg`) or Deep Learning (`EEGNet-v4`), optionally adjust **`Advanced settings`**, and click **`Train`**.
- **Baseline Comparison, Evaluation Scope & `ABSTAIN` (`Model Results`):** Inspect epoch-level vs participant-level metrics against majority dummy baselines (`Balanced Accuracy`, `Macro F1`, `ROC-AUC`, `ECE`, or regression `MAE`/`RMSE`/`R²`), expand **`Advanced · ONNX & offline inference verification`** for ONNX CPU parity (`<= 1e-5`), and click **`Export report`**.
- **AI Research Assistant (`GelombangAI` across `AI Research Assistant`, `QEEG Brain Mapping`, `Batch EEG` & `Settings`):** Connects strictly to local Ollama (`127.0.0.1:11434`) or explicitly consented opt-in cloud Ollama models (Win32 DPAPI encrypted API key under `Settings → AI models`). Automatically reads saved `analyses/` JSON artifacts, `data/qeeg/` brain maps, feature metrics, and Batch QEEG cohort summaries (`Interpret Batch Results`), presenting concise human-readable findings, clickable metric cards (`Supporting data`), scientific **`References`**, and collapsed **`Analysis details`**.
- **External Batch Inference:** Use **`Research Workbench → Overview → Apply existing ONNX model`** to apply a verified ONNX bundle onto a newly exported `unlabeled-*` batch dataset.

---

## 15. Research Exports and Reproducible Evidence Packs

Every export exposes **`Open Folder`** and **`Copy Path`** controls and records SHA-256 manifests:

- **`Export verified evidence pack`** (`Research Workbench → Report`): Portable pseudonymized bundle (`P001`, `R001`, `C001`) with `.svg` and `.png` publication figures (`72–600 DPI`), `tables.xlsx`, CSV tables, `retained_features.parquet`, `events.tsv`, `report_review.json`, and searchable PDF report.
- **`Export cleaned intervals`** (`Research Workbench → Overview`): Per-interval `cleaned.parquet` (+ optional `cleaned.csv`), `segment_manifest.json`, `timeline_mapping.csv`, and cohort summaries (`cohort_features.parquet`, `paired_pre_post_dataset.parquet`).
- **`Export QC-reviewed recordings without phase labels`** (`Research Workbench → Overview`): Continuous retained samples (`cleaned.parquet` + optional `cleaned.csv`) for QC-included recordings even without Excel timeline labels.
- **`Export unlabeled features and epochs`** (`Research Workbench → Overview`): Pseudonymized `epochs_tensor.npy` + `features.parquet` bundle ready for external ONNX inference.
- **`Export Research Report (PDF / CSV / Parquet)`** (`Model Results`) & **`Backup SQLite DB`** (`Settings`).

---

## 16. Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| `Run approved batch` stays disabled | Missing resolved EDF/BDF choice, missing output folder, or Approval box unchecked | Read the amber `Approval requirements remaining` notice, resolve pairs (`Choose BDF/EDF`), select an output folder outside sources, and check the Approval checkbox last. |
| Batch shows `COMPLETED` with `SKIPPED` rows | Folders/rows were excluded during review | Click **`Inspect N skipped recordings`** to review which participants were intentionally excluded. |
| `Statistics` / `Exports` locked in Research Workbench | Recordings passed automated QC but still show `needs_review` | Open **`QC Review`**, enter **`Reviewer`** + **`Review reason`**, and click **`Include N unreviewed QC-passing recordings`**. |
| `Supervised ML BLOCKED` / `NOT_ESTIMABLE` | Approved condition/phase labels or group/visit mappings are missing | Approve phase intervals in **`Timeline`** (Excel `Time Frame`) or condition rows in **`Metadata`** (CSV). |
| Interrupted long batch | App closed or user clicked `Cancel Job` mid-run | Open **`Batch EEG` → `Resume saved batch`** and select the `batch-*` folder; completed participants reuse SHA-256 checkpoints automatically. |
| Missing/Moved Workspace Error | Linked `research-*` folder moved/deleted on disk | Click **`Locate Existing Workspace`** in the recovery banner or create a fresh workspace using the pre-filled batch path. |

---

## 17. Security, Privacy, and Scientific Validity

- **Offline Execution:** Zero cloud telemetry, remote inference, or hidden external API calls. Local Ollama runs strictly on loopback (`127.0.0.1:11434`); cloud Ollama models remain disabled unless explicitly consented and API keys are stored encrypted via Win32 DPAPI.
- **Path Sandbox & Symlink Protection:** Rust core validates all paths against `..` directory traversal, UNC network shares (`\\server\share`), and symbolic links.
- **Immutable Raw & Audit Ledgers:** Original EEG recordings remain untouched and SHA-256 locked. Research QC, timeline, and report approvals are recorded in an append-only SQLite trigger-protected ledger (`review_log`).
- **Pseudonymization:** Workspace exports, cohort datasets, and publication evidence packs alias participants to `P001...`, sessions to `S001...`, and recordings to `R001...`. Never commit raw EEG files or identifiable logs to Git.

---

## 18. Glossary and Version Information

- **Acquisition (`sub-0001`, `ses-01`):** Single participant recording session scanned from a folder or archive.
- **EDF / BDF:** European Data Format (16-bit) / BioSemi Data Format (24-bit) EEG binary containers.
- **Welch PSD:** Power Spectral Density estimated via Welch's averaged periodogram (`µV²/Hz` absolute or `%/Hz` relative).
- **FAA (`faa_f4_f3`):** Frontal Alpha Asymmetry log-power ratio requiring valid paired left/right frontal derivations.
- **LOSO:** Leave-One-Subject-Out cross-validation ensuring epochs from one participant never appear in both training and test splits.
- **Parity (`<= 1e-5`):** Maximum absolute probability difference permitted between Python reference models and exported ONNX models.
- **`ABSTAIN`:** Safe non-prediction state emitted by ONNX verification when inputs violate channel layout or quality constraints.
- **`NOT_ESTIMABLE`:** Honest statistical output returned when sample completeness, level count, or variance requirements are unmet.

**Application Version:** `v0.9.2` · **Onboarding Contract Version:** `1.0.0` · **License:** `GPL-3.0-only`
