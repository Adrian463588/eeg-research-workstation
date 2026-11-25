# Channel Selection & Spatial Eligibility Contract

## 1. Channel Schema & Anatomical Regions

Every EEG channel is represented with explicit provenance:
```typescript
export type AnatomicalRegion = 'Frontal' | 'Central' | 'Temporal' | 'Parietal' | 'Occipital' | 'Unknown';

export interface ChannelItem {
  channel: string;          // Original recording label, e.g. "Fp1-A1" or "Add_lead1"
  site: string | null;      // Standard 10-20 site name, e.g. "Fp1"
  reference: string | null; // Referenced sensor, e.g. "A1"
  region: AnatomicalRegion; // Anatomical area
  qc: 'GOOD' | 'REVIEW' | 'BAD' | 'UNKNOWN';
  eligible: boolean;        // Mapped scalp electrode eligible for QEEG
  included: boolean;        // Currently checked for analysis
}
```

### Anatomical Region Mapping Table
| Region | Standard 10-20 Sites |
|---|---|
| **Frontal** | Fp1, Fp2, F7, F3, Fz, F4, F8, AF3, AF4, AFz, F1, F2, F5, F6 |
| **Central** | C3, Cz, C4, FC1, FC2, FC3, FC4, FCz, C1, C2, C5, C6 |
| **Temporal** | T3, T4, T5, T6, T7, T8, FT7, FT8, TP7, TP8 |
| **Parietal** | P3, Pz, P4, CP1, CP2, CP3, CP4, CPz, P1, P2, P5, P6 |
| **Occipital** | O1, Oz, O2, PO3, PO4, POz, PO7, PO8 |
| **Unknown** | Add_lead1 .. Add_lead16, non-standard auxiliary electrodes |

---

## 2. Selection Action Contracts
The shared channel selector supports:
1. `selectAllEligible()`: Checks all channels where `eligible === true`.
2. `deselectAll()`: Unchecks all channels.
3. `selectRegion(region)`: Checks channels matching `region` and `eligible === true`.
4. `toggleChannel(name)`: Inverts checked state of a specific channel.
5. `invertSelection()`: Inverts checked state of all eligible channels.
6. `excludeBadChannels()`: Unchecks any channel where `qc === 'BAD'`.

---

## 3. Spatial Coverage Assessment Function
In `python/eeg_worker/qeeg_figures.py`:
```python
def assess_spatial_mode(names, positions):
    """
    Determine the appropriate visualization mode based on sensor geometry.
    Returns: 'full_scalp' | 'regional' | 'sensor_level'
    """
    n = len(names)
    if n < 4:
        return 'sensor_level'
    # Check spatial span across x and y
    pts = [positions[name][:2] for name in names if name in positions]
    if len(pts) < 4:
        return 'sensor_level'
    pts = np.asarray(pts)
    span_x = np.ptp(pts[:, 0])
    span_y = np.ptp(pts[:, 1])
    # Full scalp requires significant coverage across anterior-posterior and left-right
    if n >= 8 and span_x >= 0.10 and span_y >= 0.12:
        return 'full_scalp'
    elif span_x >= 0.05 and span_y >= 0.05:
        return 'regional'
    else:
        return 'sensor_level'
```
