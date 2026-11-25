# Sprint 14 Bulk Export Contract & Directory Layout

## 1. Directory Structure Contract
When a researcher triggers bulk export (either unpacked or as a `.zip` archive), the output directory strictly follows this BIDS-inspired hierarchy:

```
<export_root>/
├── README_EXPORT.txt
├── batch_summary.csv
├── batch_qeeg_manifest.json
├── batch_report.pdf
├── cohort/
│   ├── cohort_band_power.csv
│   ├── cohort_band_power.parquet
│   ├── descriptive_statistics.csv
│   └── figures/
│       ├── grand_average_topomap.png
│       ├── grand_average_topomap.svg
│       └── grand_average_topomap.pdf
└── participants/
    ├── sub-001/
    │   └── ses-01/
    │       └── rec-001/
    │           ├── topomap.png
    │           ├── topomap.svg
    │           ├── report.pdf
    │           ├── channel_power.csv
    │           ├── channel_power.parquet
    │           └── item_manifest.json
    └── sub-002/
        └── ses-01/
            └── rec-001/
                ├── topomap.png
                ├── topomap.svg
                ├── report.pdf
                ├── channel_power.csv
                ├── channel_power.parquet
                └── item_manifest.json
```

---

## 2. Table Schemas

### 2.1 `batch_summary.csv`
Columns:
- `item`: Integer (0-based execution index).
- `participant_id`: String (e.g. `sub-001`).
- `session_id`: String (e.g. `ses-01`).
- `recording_id`: String (e.g. `rec-1795464702973`).
- `status`: String (`MAPPED`, `NUMERIC_ONLY`, `FAILED`).
- `issue`: String or empty (e.g. `Unverified spatial coordinates`).
- `spatial_mode`: String (`full_scalp`, `regional`, `sensor_level`).
- `channels_mapped`: Integer count of interpolated scalp electrodes.
- `channels_excluded`: Integer count of excluded channels.
- `duration_s`: Float duration of analyzed window in seconds.

### 2.2 `cohort_band_power.csv`
Columns:
- `participant_id`: String.
- `session_id`: String.
- `recording_id`: String.
- `channel`: String (e.g. `Fp1-A1`, `C3-A1`).
- `site`: String (10–20 standard label, e.g. `Fp1`, `C3`).
- `region`: String (`Frontal`, `Central`, `Temporal`, `Parietal`, `Occipital`).
- `band`: String (`Delta`, `Theta`, `Alpha`, `Beta`, `Gamma`).
- `absolute_uv2`: Float ($> 0$, $\mu\text{V}^2$).
- `relative_percent`: Float ($0 \dots 100$, $\%$, sum per channel $\approx 100$).
- `log_power_db`: Float ($\text{dB re } 1\,\mu\text{V}^2$).

### 2.3 `descriptive_statistics.csv`
Columns:
- `band`: String.
- `channel`: String.
- `metric`: String (`absolute_uv2`, `relative_percent`, `log_power_db`).
- `count`: Integer sample size $N$.
- `mean`: Float sample mean.
- `std`: Float standard deviation.
- `min`: Float minimum value.
- `q25`: Float 25th percentile.
- `median`: Float 50th percentile.
- `q75`: Float 75th percentile.
- `max`: Float maximum value.

---

## 3. Cryptographic Provenance Manifest (`batch_qeeg_manifest.json`)
Contains:
```json
{
  "run_id": "qeeg_run_1795539200000",
  "exported_at": "2026-11-25T01:45:00Z",
  "study_name": "QEEG_Study",
  "mne_version": "1.10.1",
  "numpy_version": "2.2.6",
  "scipy_version": "1.15.3",
  "band_preset": "research",
  "power_metric": "absolute_uv2",
  "total_participants": 4,
  "mapped_participants": 2,
  "files": [
    {
      "path": "cohort/cohort_band_power.csv",
      "sha256": "4a7b...",
      "size_bytes": 14200
    }
  ]
}
```
