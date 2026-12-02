# Knowledge Bank & Primary Source Verification Log — Sprint 16 (`GelombangAI`)

- **Canonical File:** `knowledge/eeg/EEG_KNOWLEDGE_BANK.json`
- **Bank Status:** `seed_pending_domain_review`
- **Schema Version:** `1.0` (`created: 2026-12-01`)
- **Policy Enforcement:** `require_source_ids=true`, `clinical_thresholds_enabled=false`, `match_protocol=true`, `unreviewed_cards="research context only; visibly mark pending review"`, `no_patient_data=true`

## 1. Primary Scientific Sources (`R01`–`R08`)

Every source entry uses verified DOI, PMC, PubMed, MNE-Python official documentation, or SAGE journal URLs stored directly inside `EEG_KNOWLEDGE_BANK.json` (`sources[].url`). Unverified third-party mirrors are excluded by schema validation in `python/eeg_worker/knowledge_rag.py::load_and_validate_knowledge_bank`.

| ID | Title | Primary URL | License / Access Status | Verification State |
| --- | --- | --- | --- | --- |
| `R01` | OHBM reproducibility recommendations | `https://doi.org/10.1038/s41593-020-00709-0` | Journal metadata / OHBM COBIDAS recommendations | `verified_primary_metadata` |
| `R02` | EEG data leakage | `https://doi.org/10.3389/fnins.2024.1373515` | Open Access (Frontiers in Neuroscience / CC-BY 4.0) | `verified_primary_metadata` |
| `R03` | MNE overview | `https://mne.tools/stable/auto_tutorials/intro/plot_10_overview.html` | Open documentation (BSD-3-Clause MNE-Python) | `verified_primary_metadata` |
| `R04` | Technical and clinical considerations for EEG biomarkers in MDD | `https://pmc.ncbi.nlm.nih.gov/articles/PMC10955915/` | Open Access (PMC) | `verified_primary_metadata` |
| `R05` | Frontal alpha asymmetry meta-analysis | `https://pmc.ncbi.nlm.nih.gov/articles/PMC5524421/` | Open Access (PMC) | `verified_primary_metadata` |
| `R06` | Psychiatric EEG biomarker review | `https://pubmed.ncbi.nlm.nih.gov/39246060/` | PubMed abstract open; publisher full-text varies | `verified_primary_metadata` |
| `R07` | MNE Epochs API | `https://mne.tools/stable/generated/mne.Epochs.html` | Open documentation (BSD-3-Clause MNE-Python) | `verified_primary_metadata` |
| `R08` | Clinical EEG in modern psychiatry | `https://journals.sagepub.com/doi/full/10.1177/15500594261471242` | SAGE Journal DOI | `verified_primary_metadata` |

## 2. External Dataset Registry (`D01`–`D10`)

Local acquisition is gated explicitly by approval, storage, license check, and SHA-256 verification. Only **D01 (EEGMAT v1.0.0)** is downloaded locally into gitignored `datasets/local/eegmat/` with all 75 subject/metadata files verified (`183.61 MB`, manifest in `datasets/manifests/eegmat_v1.0.0_manifest.json`).

| ID | Dataset | Primary URL | Label Semantics & Scope Limit | License Status | Access Status |
| --- | --- | --- | --- | --- | --- |
| `D01` | EEGMAT | `https://physionet.org/content/eegmat/1.0.0/` | Rest vs mental arithmetic; 36 healthy students (cognitive task, not clinical stress) | `ODC-By v1.0` | `downloaded_verified` |
| `D02` | STEW | `https://ieee-dataport.org/open-access/stew-simultaneous-task-eeg-workload-dataset` | Workload task/ratings; 48 participants (not anxiety/depression) | `verify_before_use` | `not_downloaded` |
| `D03` | MODMA | `https://modma.lzu.edu.cn/data/application/` | MDD & controls; requires data application | `verify_before_use` | `not_downloaded` |
| `D04` | Depression rest | `https://openneuro.org/datasets/ds003478/versions/1.1.0` | High/low BDI; 122 college-age participants (BDI groups != clinical MDD) | `verify_before_use` | `not_downloaded` |
| `D05` | Mumtaz MDD EEG | `https://doi.org/10.6084/m9.figshare.4244171.v2` | MDD/control rest & oddball; requires diagnosis/med/license review | `verify_before_use` | `not_downloaded` |
| `D06` | Resting-State EEG & Trait Anxiety | `https://openneuro.org/datasets/ds007609` | Trait anxiety; 51 participants (trait score != anxiety disorder) | `verify_before_use` | `not_downloaded` |
| `D07` | Sleep-EDF Expanded | `https://physionet.org/content/sleep-edfx/1.0.0/` | Sleep-stage PSG annotations (not sleep disorder diagnosis) | `verify_before_use` | `not_downloaded` |
| `D08` | CHB-MIT | `https://physionet.org/content/chbmit/1.0.0/` | Pediatric seizure annotations (research detection only) | `verify_before_use` | `not_downloaded` |
| `D09` | TUH EEG Corpus | `https://pmc.ncbi.nlm.nih.gov/articles/PMC4865520/` | Clinical corpus subset; not general psychiatric labels | `verify_before_use` | `not_downloaded` |
| `D10` | CLATEEG26 | `https://data.mendeley.com/datasets/pxysmjn3j2/1` | Arithmetic & Stroop; 40 healthy adults | `verify_before_use` | `not_downloaded` |

## 3. Knowledge Cards (`KB-001`–`KB-013`) & Domain Review Preservation

All 13 seed cards explicitly retain `"review_status": "pending_domain_review"`, `"numeric_thresholds": null`, and `"allowed_use": "educational_research_context"`. UI panels (`AssistantScreen.tsx` Sources Drawer) and exports (`ai.rs::export_ai_session`) visibly surface `Pending Domain Review` notices and exact KB SHA-256 provenance until domain experts formally sign off individual cards. Contradictory/cautionary cards (`KB-009` FAA inconsistency, `KB-010` MDD biomarker bounds, `KB-012` participant leakage, `KB-013` prediction vs diagnosis) are automatically co-retrieved whenever asymmetry or model queries occur.

| Card ID | Topic | Stages | Key Source | Review Status | Safety Limitation Encoded |
| --- | --- | --- | --- | --- | --- |
| `KB-001` | Raw EEG | `raw` | `R03` | `pending_domain_review` | No health conclusions from raw amplitude |
| `KB-002` | Signal quality | `raw`, `cleaned`, `preprocessed` | `R01` | `pending_domain_review` | Failed QC blocks downstream validity |
| `KB-003` | Power spectral density | `cleaned`, `preprocessed` | `R03` | `pending_domain_review` | Compare PSD only with matching method/window/unit |
| `KB-004` | Absolute power | `cleaned`, `preprocessed` | `R07` | `pending_domain_review` | Requires saved band limits, unit, and integration method |
| `KB-005` | Relative power | `cleaned`, `preprocessed` | `R07` | `pending_domain_review` | Requires identical total-power denominator |
| `KB-006` | Scalp topography | `cleaned`, `preprocessed` | `R07` | `pending_domain_review` | Interpolation on sensor map, not cortical lesion localization |
| `KB-007` | Reference & montage | `raw`, `cleaned`, `preprocessed` | `R01` | `pending_domain_review` | Do not map bipolar labels to single scalp coordinates unreviewed |
| `KB-008` | Session comparison | `cleaned`, `preprocessed` | `R01` | `pending_domain_review` | Statistical difference does not establish causal effect |
| `KB-009` | Frontal alpha asymmetry | `cleaned`, `preprocessed` | `R05` | `pending_domain_review` | Meta-analytic findings are inconsistent; no universal threshold |
| `KB-010` | Depression research | `preprocessed` | `R04` | `pending_domain_review` | Candidate EEG features cannot establish MDD |
| `KB-011` | Psychiatric biomarkers | `raw`, `cleaned`, `preprocessed` | `R06` | `pending_domain_review` | Spatial resolution and artifact constraints block standalone conclusions |
| `KB-012` | Participant leakage | `preprocessed` | `R02` | `pending_domain_review` | Split participants before segmentation or transforms |
| `KB-013` | Prediction vs diagnosis | `preprocessed` | `R08` | `pending_domain_review` | Model research scores must not be framed as disease probabilities |
