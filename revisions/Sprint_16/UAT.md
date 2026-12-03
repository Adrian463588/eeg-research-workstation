# Sprint 16 User Acceptance Testing & Task-Flow Record (`UAT.md`)

**Release:** `0.9.0` (`codex/sprint-16-clean-ux-evidence-ai`)  
**Executable Under Test:** `D:\SEMESTER13\EEGPROJECT\target\release\eeg-research-workstation.exe` (`SHA-256: 4127ccc3793f4693503ecdff43598ae09d8c0b76df59c0b4965e12ce47d33f34`)  
**Scope Notice:** *Scientific EEG Research Software — Not a Clinical Diagnostic Tool.*

## 1. Human Researcher UAT Status (5 Target Sessions)

| Item | Status | Details & Blocker Explanation |
| --- | --- | --- |
| Live Human Researcher UAT (`n = 5` psychology / EEG researchers) | **Blocked** | Live interactive sessions with external human researchers (including qualitative SUS scoring, open-ended think-aloud interpretation tasks, and Pak Edwin sign-off) cannot be executed autonomously inside this offline coding/build environment. |

### Ready Protocol for External Human Execution
1. Provide [EEG-Research-Workstation-v0.9.0-win64-setup.exe](file:///d:/SEMESTER13/EEGPROJECT/target/release/bundle/nsis/EEG-Research-Workstation-v0.9.0-win64-setup.exe) (or portable ZIP) plus anonymized EEGMAT test EDF (`Subject00_1.edf` / `Subject00_2.edf`, `500 Hz`, `20` 10–20 channels + ECG).
2. Run each of 5 researchers independently through 4 standardized tasks while recording task completion (`yes/no`), click count, error recovery, and post-task clarity:
   - **T1 (Single Import & Quality Inspection):** Import 1 EDF -> clean EEG (`1–40 Hz`) -> inspect waveform without encountering technical IDs (`SHA-256`, `Parquet`, `EV-*`) in primary text.
   - **T2 (QEEG Brain Mapping & Bandwidth Transparency):** Generate scalp topographies -> identify posterior Alpha distribution -> explain why upper Gamma (`30–45 Hz`) shows `Limited by recording bandwidth`.
   - **T3 (Evidence-Grounded AI Interpretation):** Click **Interpret results** -> read plain-prose Summary/Findings/Limitations -> verify zero `TypeError` tracebacks and open **References** + **Supporting data** drawers.
   - **T4 (Theme, Accessibility & Manual):** Toggle Light/Dark Theme in **Settings** (`F1` / **Help & Manual**) and export a session JSON/Markdown report.

## 2. Automated Pre-Release UI Flow & Acceptance Verification

While live human sessions are marked **Blocked**, every automated desktop and browser acceptance gate ran cleanly after the final code edit:

| Task Flow | Observed Automation Path & Result | Automated Verification Source |
| --- | --- | --- |
| Single EDF Import -> `Clean EEG` (`1–40 Hz`) | `Import EEG` -> `Clean EEG` button in Overview / Signal Explorer; `maybe later` tutorial dismissal optional | `verify_sprint16_native_exe.mjs` (`import_real_eegmat_edf`, `clean_real_eegmat_edf`: **PASS**); `sprint10-onboarding.spec.ts` (**PASS**) |
| QEEG Brain Mapping -> Real Topomaps | `QEEG Brain Mapping` -> `Analyze` -> `View results`; renders Matplotlib topomaps + excludes `ECG` + flags `[1, 40] Hz` Gamma limit | `verify_sprint16_native_exe.mjs` (`qeeg_real_topomap`: **PASS**); `qeeg-redesign.spec.ts` (`5` viewports/DPIs: **PASS**) |
| 1-Click QEEG / Batch -> `AI Research Assistant` | `Interpret results` / `Interpret Batch Results` switches directly into grounded conversation with live `gemma4:e2b`, clean prose (`Summary` without raw `**` or `EV-*`), and `References` drawer | `verify_sprint16_native_exe.mjs` (`ai_grounded_ollama_clean_prose`: **PASS**); `sprint16-rag-ui.test.tsx` (**PASS**) |
| Settings Dark/Light Theme & Manual Accessibility | `Light Theme` / `Dark Theme` applies synchronously via `useLayoutEffect`; zero horizontal overflow across `1024x768`–`1920x1080` and `0` critical/serious WCAG 2.2 AA violations | `verify_sprint16_native_exe.mjs` (`settings_theme_toggle`: **PASS**); `sprint09-uiux.spec.ts` (**PASS** with `axe-core`) |
| Automatic `analyses/<id>/*.json` Persistence | `cleaning_summary.json` / `qeeg_analysis.json` persisted to workspace `analyses/` and automatically discovered by AI context | `verify_sprint16_native_exe.mjs` (`automatic_analysis_json_persisted`: **PASS**); `evidence_adapter.py` + `ai.rs` |
