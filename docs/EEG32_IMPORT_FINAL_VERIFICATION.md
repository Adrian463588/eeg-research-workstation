# EEG32 import final verification

The acceptance and evidence matrix is maintained in [the feature verification](../specs/eeg32-import-regression/verification.md). See [root cause](EEG32_IMPORT_ROOT_CAUSE_ANALYSIS.md), [implementation](EEG32_IMPORT_FIX_IMPLEMENTATION.md), and [test evidence](EEG32_IMPORT_TEST_EVIDENCE.md).

| Status | Checklist item | Evidence |
| --- | --- | --- |
| PASS | Existing import and batch code inspected | React and Tauri probe, Python source gate, archive member materialization, historical commit `cdb9a8b` |
| PASS | Original count failure reproduced | Real BDF and EDF each declare 743 records and contain 673 with zero trailing bytes |
| PASS | Actual BDF header, payload and calibration inspected | Binary audit and boundary-calibration parity recorded in `old-audit.json` |
| PASS | Available original-to-staging hashes checked | Two old EDF copies match the loose EDF; the BDF probe failed before staging. The complete fixture also retains an exact raw copy. |
| PASS | `POST KONTROL.rar` extraction and integrity classification | 85 entries, 30 logical recordings, 60 recoverable alternatives; RAR and ZIP payload digests agree |
| BLOCKED | Canonical import of the supplied study archive | 30 partial selected recordings and zero complete participants in the current rerun |
| PASS | Single and batch contracts reconciled | Canonical gate shared by execution, alternate checks and batch resume |
| PASS | Count-mismatch regression resolved | Explicit partial eligibility and successful export of 134,600 sampled values per channel for the reported BDF |
| PASS | Truncated and corrupt data guarded | Input-approval SHA, bounded prefix verification, separate marked FIF and re-import rejection |
| PASS | Valid EDF and BDF admitted | Canonical 32-channel fixtures at 200 Hz; both preserve raw bytes and sample counts |
| PASS | Valid ZIP, RAR and extracted folder processed | Controlled mixed batches publish the valid input and report the partial case |
| PASS | Calibration and sample count preserved | Independent physical-value audit, decoded FIF sample parity and explicit digital-range tests |
| PASS | No silent source mutation | Original SHA matched before and after partial export; output FIF and its manifest have separate identities |
| PASS | Preprocessing and QEEG regressions | 94 tests passed in the final Python run |
| PASS | Scientific fixtures and outputs distinguished | Generated signals used for automated QA; private source audits use measured local recordings |
| PASS | Four required Markdown reports | All four `docs/EEG32_IMPORT_*.md` reports are present |
| PASS | Actionable import screen | The native source card displays verified durations, SHA and review controls. The disabled canonical action was tested. |
| PASS | Native Windows Tauri end-to-end | Five final checks passed, including a real-source probe, guarded partial export, valid EDF/BDF and RAR output. |
| PASS | Latest Windows executable verified | Local packaged executable launched with bundled Python and passed the same import checks. See the executable hash in the test evidence. |
| NOT RUN | NSIS on a clean Windows host | The packaged portable build was executed on the available Windows host. |

Partial recovery is bounded to continuous, uniform-rate sources without annotation tracks and up to 256 MiB. The recorded count discrepancy cannot establish why the acquisition or export omitted the declared tail. Calibration and record checks can detect measurable inconsistencies. Detecting changed bytes that still encode valid in-range samples requires a trusted reference digest.

The local delivery report under `data/qa-eeg32-import/` carries the final Git SHA, CI outcome, and package and executable checksums. Native captures stay local because the real-source screenshot shows a filesystem path and source digest.
