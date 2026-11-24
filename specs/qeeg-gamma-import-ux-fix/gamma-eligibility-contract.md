# Gamma Band Eligibility Contract & Diagnostic Schema

**Document:** `specs/qeeg-gamma-import-ux-fix/gamma-eligibility-contract.md`  

---

## 1. Band Eligibility Status Codes

| Status Code | Description | Condition | Suggested Action |
| --- | --- | --- | --- |
| `AVAILABLE` | Band is fully supported and validated | $\text{limits}[0] \le f_{\text{low}} < f_{\text{high}} \le \text{limits}[1]$ and valid windows $> 0$ | Render topomap and calculate band power |
| `LIMITED_BANDWIDTH` | Lower bound is valid, but upper bound exceeds passband ceiling | $\text{limits}[0] \le f_{\text{low}} < \text{limits}[1] < f_{\text{high}}$ | `use_limited_gamma`, `reprocess_gamma`, `inspect_spectrum` |
| `OUTSIDE_EFFECTIVE_PASSBAND` | Band is entirely outside effective filter limits | $f_{\text{high}} \le \text{limits}[0]$ or $f_{\text{low}} \ge \text{limits}[1]$ | `reprocess_gamma`, `review_preprocessing` |
| `INSUFFICIENT_VALID_WINDOWS` | No accepted artifact-free Welch windows remain | Valid Welch window count $= 0$ | `select_longer_interval`, `review_qc_thresholds` |
| `NYQUIST_LIMIT` | Upper frequency exceeds Nyquist limit | $f_{\text{high}} > f_s / 2$ | Hardware limitation notice |

---

## 2. Diagnostic Schema (Python & TypeScript)

### 2.1 Python Dictionary
```python
{
    "band": "Gamma",
    "status": "limited_bandwidth",
    "code": "LIMITED_BANDWIDTH",
    "requested_range_hz": [30.0, 45.0],
    "validated_range_hz": [30.0, 40.0],
    "passband_hz": [1.0, 40.0],
    "usable_windows": 332,
    "reason": "Requested upper limit (45.0 Hz) exceeds cleaned passband ceiling (40.0 Hz). Bandwidth 30.0–40.0 Hz is unattenuated and validated.",
    "suggested_actions": ["use_limited_gamma", "reprocess_gamma", "inspect_spectrum"]
}
```

### 2.2 TypeScript Interface
```typescript
export interface BandEligibility {
  band: string;
  code: 'AVAILABLE' | 'LIMITED_BANDWIDTH' | 'OUTSIDE_EFFECTIVE_PASSBAND' | 'INSUFFICIENT_VALID_WINDOWS' | 'NYQUIST_LIMIT';
  requestedRangeHz: [number, number];
  validatedRangeHz?: [number, number];
  passbandHz: [number, number];
  usableWindows: number;
  reason?: string;
  suggestedActions: Array<'use_limited_gamma' | 'reprocess_gamma' | 'inspect_spectrum' | 'select_longer_interval'>;
}
```
