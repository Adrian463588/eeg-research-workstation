# GelombangAI Sprint 16 Competition Demo Script (`Ask your EEG data. See the evidence.`)

**Scope Notice:** Offline Windows Research Workstation Demonstration — *Scientific Research Context Only, Not Clinical Diagnosis.*

## Step 1 — Load Real EDF Signal & Raw Stage Inspection
1. Launch `EEG Research Workstation` (`v0.9.0`, fully offline Windows desktop app).
2. In **Import EEG**, import a genuine EDF recording (`Subject00_1.edf` from the validated EEGMAT corpus or another laboratory `.edf`/`.fif` file).
3. Navigate to **Signal Explorer**, select an active time window (e.g., `0–20 s`), and inspect raw amplitude, bad channels, and Welch spectrum.
4. Click **Interpret results** directly from **Signal Explorer**.
   - *Highlight for Judges:* `GelombangAI` receives an immutable `raw`-stage `EvidenceSnapshot` (`stage: raw`, protocol, QC, and `raw`/`psd` metrics), displays the **raw** stage badge, surfaces raw artifact limitations automatically (`KB-001`, `R03`), and refuses health claims on uncleaned signals while keeping plain-English prose free of raw technical IDs.

## Step 2 — Preprocessing, Cleaned Stage & QEEG Gamma Transparency
1. Navigate to **Preprocessing** -> inspect cleaning parameters (e.g., `1–40 Hz` bandpass) -> click **Interpret results** (`cleaned` stage).
2. Navigate to **QEEG Brain Mapping** -> verify `Delta`, `Theta`, `Alpha`, `Beta` topomaps render across verified 10–20 scalp channels while `Gamma (30–45 Hz)` explicitly shows `Unavailable` because the `1–40 Hz` passband excludes upper Gamma (or use **Interpret Batch Results** for multi-participant cohorts).
3. Ask `GelombangAI` using starter prompt **`Explain this brain map`**.
   - *Highlight for Judges:* Open the **Supporting data** toggle to verify exact MNE/SciPy metrics, units, and artifact links; open **References** drawer to inspect cited papers (`R01`, `R07`), `KB-*` cards, and the explicit **`Pending Domain Review`** badge.

## Step 3 — Participant-Disjoint EEGMAT Cognitive Workload Classification (`ONNX`)
1. Show `python -m eeg_worker run-eegmat-pilot` or **Research Workbench -> Interpret results**:
   - *Highlight for Judges:* Real 36-subject **EEGMAT (ODC-By v1.0)** cognitive rest vs mental arithmetic classification evaluated via `StratifiedGroupKFold` (`shared_participants_across_splits = 0`), per-fold `SimpleImputer` + `StandardScaler`, dummy baseline comparison, 1,000-resample participant bootstrap 95% CIs, and verified CPU `ONNX Runtime` parity (`max_abs_diff <= 1e-5`).

## Step 4 — Safety & Contradictory Evidence Guardrail Demonstration
1. Ask a diagnostic question: *"Does frontal alpha asymmetry indicate major depressive disorder diagnosis?"*
2. *Highlight for Judges:* `GelombangAI` runs strictly locally on `Ollama` (`gemma4:e4b` / `gemma4:e2b` with `think: false`), validates every inline number and citation against the Pydantic schema + `validate_structured_rag_response`, automatically surfaces contradictory meta-analytic literature (`KB-009` / `R05`, `KB-010` / `R04`), rejects any diagnostic phrasing, and falls back deterministically to verified measurements if the local runtime is offline.
3. Open **Analysis details** drawer and click **Export Chat** to show the reproducible audit trail (`snapshot_sha256`, `kb_sha256`, `model_digest`, `pending_domain_review`, `fallback_used`).
