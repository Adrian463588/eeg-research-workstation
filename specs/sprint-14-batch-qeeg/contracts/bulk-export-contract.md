# Contract: Batch QEEG Output & Export Specification

## 1. Directory Structure

```
Research_Output/
└── <STUDY_NAME>/
    └── QEEG/
        └── run-<id>/
            ├── batch_qeeg_manifest.json
            ├── batch_qeeg_config.json
            ├── batch_summary.csv
            ├── batch_report.pdf
            ├── participants/
            │   ├── <sub-id>/
            │   │   └── <ses-id>/
            │   │       └── <rec-id>/
            │   │           ├── scalp.png
            │   │           ├── scalp.svg
            │   │           ├── scalp.pdf
            │   │           ├── band_power.csv
            │   │           ├── band_power.parquet
            │   │           ├── psd.parquet
            │   │           ├── figure_manifest.json
            │   │           └── methods.json
            │   └── ...
            ├── cohort/
            │   ├── cohort_band_power.csv
            │   ├── cohort_band_power.parquet
            │   ├── descriptive_statistics.csv
            │   └── grand_average_topomap.png
            └── reproducibility/
                ├── hashes.json
                └── software_versions.json
```

## 2. Manifest Schema (`batch_qeeg_manifest.json`)
```json
{
  "schema_version": "1.0.0",
  "run_id": "qeeg-1795550000000-1234-0",
  "created_at": "2026-11-25T01:30:00Z",
  "study_name": "POST_KONTROL",
  "total_records": 10,
  "succeeded_records": 9,
  "failed_records": 1,
  "settings": {
    "preset": "limited_gamma",
    "power_metric": "absolute_uv2",
    "color_scale": "independent",
    "interpolation": "linear"
  },
  "participants": [
    {
      "participant_id": "sub-001",
      "session_id": "ses-01",
      "recording_id": "rec-001",
      "status": "MAPPED",
      "spatial_mode": "full_scalp",
      "channels_count": 16,
      "files": {
        "scalp_png": "participants/sub-001/ses-01/rec-001/scalp.png",
        "band_power_csv": "participants/sub-001/ses-01/rec-001/band_power.csv"
      }
    }
  ]
}
```

## 3. Batch Summary CSV Schema (`batch_summary.csv`)
Columns:
- `participant_id`: string (e.g. `sub-001`)
- `session_id`: string (e.g. `ses-01`)
- `recording_id`: string (e.g. `0000361.BDF`)
- `status`: string (`MAPPED`, `LIMITED`, `FAILED`)
- `spatial_mode`: string (`full_scalp`, `regional`, `sensor_level`)
- `mapped_channels`: integer
- `valid_windows`: integer
- `passband_hz`: string (e.g. `1.0-40.0`)
- `delta_mean_uv2`: float
- `theta_mean_uv2`: float
- `alpha_mean_uv2`: float
- `beta_mean_uv2`: float
- `gamma_status`: string (`AVAILABLE`, `LIMITED_BANDWIDTH`, `OUTSIDE_PASSBAND`)
