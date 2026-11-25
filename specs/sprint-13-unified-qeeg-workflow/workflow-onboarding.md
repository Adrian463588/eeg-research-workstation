# Workflow Onboarding & Progressive Disclosure Contract

## 1. Onboarding Schema & Storage

The QEEG progressive onboarding guide integrates into the workstation's unified onboarding engine (`eeg_ws_onboarding_prefs_v1` in `localStorage`):

```typescript
export interface QeegOnboardingState {
  completed: boolean;
  step: 1 | 2 | 3;
  dismissed: boolean;
}
```

### 3-Step Guided Tour:
- **Step 1: Choose Channels**
  - Target: Channel Selector Trigger button (`#qeeg-channel-trigger`)
  - Title: "1. Select Analysis Channels"
  - Body: "Choose which scalp electrodes to include in your band-power calculations and topographic maps."
  - Action: "Next: Montage Review" | "Maybe Later"
- **Step 2: Review Mapping**
  - Target: Montage Review Section (`#qeeg-montage-section`)
  - Title: "2. Verify Electrode Montage"
  - Body: "Verify sensor locations against the standard 10–20 system. Reviewer identity is saved automatically."
  - Condition: Automatically skipped if the montage for the current recording is already approved.
  - Action: "Next: Generate Maps" | "Maybe Later"
- **Step 3: Generate & Inspect**
  - Target: Generate QEEG Button (`#qeeg-generate-button`)
  - Title: "3. Generate Brain Maps"
  - Body: "Compute authentic MNE Welch PSDs and explore Delta, Theta, Alpha, Beta, and Gamma power topographies."
  - Action: "Got it!"

---

## 2. Replay & Accessibility
- Can be replayed at any time from the top bar `Help & Manual` button.
- Dismissible via `Escape` key or "Maybe Later" button without penalty.
- Advances only upon real user interaction.
