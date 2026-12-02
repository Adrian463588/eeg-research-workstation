# Sprint 15 Competition Demo Script (`DEMO_SCRIPT.md`)

**Product:** EEG Research Workstation (`v0.9.0` Offline Windows Edition)  
**Recommended Live Walkthrough (~5 Minutes):** Strictly local-first on real `POST KONTROL` 32-channel EEG files (`0000888.EDF`, etc.) and running local Ollama `0.40.19`.

## Minute 0:00–0:45 · Launch & Scientific Minimalism Positioning
- Launch native Windows desktop app (`eeg-research-workstation.exe` or `Run-EEG-Workstation.bat`).
- Point out zero cloud dependency, clean researcher sidebar (`Import EEG` → `AI Research Assistant` → `Help & Manual`), non-diagnostic research scope banner, and zero synthetic demo clutter.

## Minute 0:45–1:45 · Real 32-Ch EEG Processing & QEEG Topomaps
- Open an imported 32-channel `POST KONTROL` EDF (`0000888.EDF`, `200 Hz`), run Preprocessing (`1–40 Hz`, average ref) and open `QEEG Brain Mapping`.
- Highlight authentic measured topographies (Delta `71.49 uV²`, Theta `32.11 uV²`, Alpha `16.95 uV²`, Beta `35.41 uV²`) and honest scientific guardrail: **`Gamma (30–45 Hz)` explicitly flagged `Unavailable`** under `1–40 Hz` cleaning rather than extrapolated.
- Click **`Interpret results`** directly from QEEG to open `AI Research Assistant` bound automatically to that active recording's `EV-*` packet.

## Minute 1:45–2:45 · External Label Audit & Leakage-Free Modeling
- Open `Datasets & Labels`: demonstrate bulk CSV/XLSX import (`Import Labels`) showing matched/unmatched/duplicate/missing audit counters and `label_audit.csv` export, plus continuous regression vs binary/multiclass targets and `Participant-Grouped Split Guard`.
- Open `Model Results`: toggle between `Epoch-level` and `Participant-level (n=8)` metrics, inspect full metrics (`Accuracy`, `Precision`, `Recall`, `Macro F1`, `ROC-AUC`, `Brier`, `ECE`), dynamic `C x C` confusion matrix, `CleanEEGNet` early-stopping curves, and ONNX parity (`<= 1e-5`) + `PREDICTED`/`ABSTAIN` reference verification.

## Minute 2:45–4:15 · Grounded AI Research Assistant & Anti-Hallucination Demo
- Show `Settings -> AI Engine`: point out RTX 2060 (`6144 MiB`) hardware fit badges, clean Local (`gemma3:1b`, `qwen3-4b-fleet:latest`) vs **Cloud Hosted** (`deepseek-v4-pro:cloud`) tag isolation, and Win32 DPAPI encrypted API credentials.
- In `AI Research Assistant`:
  1. Ask for active band powers -> live token streaming citing clickable `[EV-QEEG-DELTA-ABS]`..`[EV-QEEG-BETA-ABS]` chips that jump cleanly back to QEEG.
  2. Ask for **unavailable** Gamma or hippocampal cortisol -> assistant refuses honestly citing `[EV-QEEG-GAMMA]` rather than hallucinating values.
  3. Point out the stale-context warning when switching to a session from an older analysis revision, and export Markdown + JSON session transcript (`Export Chat`).

## Minute 4:15–5:00 · Q&A Defense Talking Points
- **No Fake AI Claims:** Scientific engine (`MNE + SciPy`) computes signal math; participant-grouped ML learns cross-subject features; local Ollama explains strictly from immutable SHA-256 `EvidencePacket` refs with post-generation validation.
- **Offline & Privacy Safety:** Default `127.0.0.1:11434` zero external traffic; Cloud requires opt-in consent disclosure + path redaction + Win32 DPAPI storage, with zero silent fallback.
