"""Spike script to investigate Gamma band availability and filter characteristics."""
import json
from pathlib import Path
import mne
import numpy as np
import scipy.signal

raw_path = Path("data/qa-full-system/native-state-f3d134c2/data/raw/rec-1795240476452/0000815.BDF")
if not raw_path.exists():
    # Fallback to POST KONTROL file
    candidates = list(Path("POST KONTROL").rglob("*.BDF"))
    raw_path = candidates[0] if candidates else None

print(f"Investigating raw file: {raw_path}")
raw = mne.io.read_raw_bdf(raw_path, preload=True, verbose=False)

sfreq = float(raw.info["sfreq"])
nyquist = sfreq / 2.0
n_times = raw.n_times
duration_s = n_times / sfreq

print(f"Sampling frequency: {sfreq} Hz, Nyquist: {nyquist} Hz, Duration: {duration_s:.1f} s, Channels: {len(raw.ch_names)}")
print(f"Header highpass: {raw.info.get('highpass')}, lowpass: {raw.info.get('lowpass')}")

# Check EEG channels
eeg_picks = mne.pick_types(raw.info, eeg=True, exclude=[])
print(f"EEG channel count: {len(eeg_picks)}")

# 1. Measure raw Welch PSD across channels
data_uv = raw.get_data(picks=eeg_picks, units="uV")
freqs, psd = scipy.signal.welch(data_uv, fs=sfreq, nperseg=int(sfreq * 2), noverlap=int(sfreq * 1), axis=-1)

# Average across channels
mean_psd = np.mean(psd, axis=0)

def band_power(f_min, f_max):
    idx = (freqs >= f_min) & (freqs <= f_max)
    return np.trapezoid(mean_psd[idx], freqs[idx])

p_delta = band_power(1.0, 4.0)
p_theta = band_power(4.0, 8.0)
p_alpha = band_power(8.0, 13.0)
p_beta = band_power(13.0, 30.0)
p_gamma_full = band_power(30.0, 45.0)
p_gamma_30_40 = band_power(30.0, 40.0)
p_gamma_40_45 = band_power(40.0, 45.0)
p_mains_50 = band_power(49.0, 51.0)

print("\n--- RAW SIGNAL POWER SPECTRAL DENSITY ---")
print(f"Delta (1-4 Hz): {p_delta:.2f} uV^2")
print(f"Theta (4-8 Hz): {p_theta:.2f} uV^2")
print(f"Alpha (8-13 Hz): {p_alpha:.2f} uV^2")
print(f"Beta (13-30 Hz): {p_beta:.2f} uV^2")
print(f"Gamma Full (30-45 Hz): {p_gamma_full:.2f} uV^2")
print(f"  Gamma 30-40 Hz: {p_gamma_30_40:.2f} uV^2")
print(f"  Gamma 40-45 Hz: {p_gamma_40_45:.2f} uV^2")
print(f"Mains noise (49-51 Hz): {p_mains_50:.2f} uV^2")

# 2. Test MNE Filter Characteristics
# Filter A: default h_freq = 40.0 Hz
raw_40 = raw.copy()
# Note: MNE default filter design:
filter_params_40 = mne.filter.create_filter(
    data=None, sfreq=sfreq, l_freq=1.0, h_freq=40.0, method="fir", phase="zero", verbose=False
)
# Transition bandwidth in MNE:
# For lowpass: transition bandwidth is default min(max(h_freq * 0.25, 2.0), h_freq)
# At h_freq=40.0, transition bandwidth = 40 * 0.25 = 10.0 Hz!
# Passband: 1.0 to 40.0 Hz. Transition band: 40.0 to 50.0 Hz! Filter cutoff (-6 dB) is at 45.0 Hz!
print("\n--- MNE FILTER DESIGN: 1.0 - 40.0 Hz ---")
h_trans_40 = min(max(40.0 * 0.25, 2.0), 40.0)
print(f"h_freq=40.0 Hz -> Upper transition bandwidth: {h_trans_40:.1f} Hz (stopband starts at {40.0 + h_trans_40:.1f} Hz)")

# Filter B: Gamma-compatible h_freq = 45.0 Hz
filter_params_45 = mne.filter.create_filter(
    data=None, sfreq=sfreq, l_freq=1.0, h_freq=45.0, method="fir", phase="zero", verbose=False
)
h_trans_45 = min(max(45.0 * 0.25, 2.0), 45.0)
print(f"h_freq=45.0 Hz -> Upper transition bandwidth: {h_trans_45:.1f} Hz (stopband starts at {45.0 + h_trans_45:.1f} Hz)")

# Filter C: Gamma-compatible h_freq = 50.0 Hz (with notch at 50 Hz, or 45 Hz lowpass before 50 Hz notch)
print(f"Nyquist limit: {nyquist} Hz. Since sfreq=200 Hz, 45 Hz is well below Nyquist (45 < 100).")
print(f"Line noise: Indonesia/Europe mains is 50 Hz. If notch is applied at 50 Hz, a lowpass at 45 Hz effectively attenuates line noise before the notch!")

# Let's filter with 1-40 Hz and measure PSD
raw_40.filter(l_freq=1.0, h_freq=40.0, method="fir", phase="zero", verbose=False)
data_40 = raw_40.get_data(picks=eeg_picks, units="uV")
f_40, psd_40 = scipy.signal.welch(data_40, fs=sfreq, nperseg=int(sfreq * 2), noverlap=int(sfreq * 1), axis=-1)
mean_40 = np.mean(psd_40, axis=0)

# Filter with 1-45 Hz and measure PSD
raw_45 = raw.copy()
raw_45.filter(l_freq=1.0, h_freq=45.0, method="fir", phase="zero", verbose=False)
data_45 = raw_45.get_data(picks=eeg_picks, units="uV")
f_45, psd_45 = scipy.signal.welch(data_45, fs=sfreq, nperseg=int(sfreq * 2), noverlap=int(sfreq * 1), axis=-1)
mean_45 = np.mean(psd_45, axis=0)

print("\n--- COMPARISON OF FILTERED PSD (uV^2) ---")
idx_30_40 = (freqs >= 30.0) & (freqs <= 40.0)
idx_40_45 = (freqs >= 40.0) & (freqs <= 45.0)
idx_30_45 = (freqs >= 30.0) & (freqs <= 45.0)

print(f"Raw 30-40 Hz: {np.trapezoid(mean_psd[idx_30_40], freqs[idx_30_40]):.2f} uV^2")
print(f"Cleaned 1-40 Hz in 30-40 Hz: {np.trapezoid(mean_40[idx_30_40], f_40[idx_30_40]):.2f} uV^2")
print(f"Cleaned 1-45 Hz in 30-40 Hz: {np.trapezoid(mean_45[idx_30_40], f_45[idx_30_40]):.2f} uV^2")

print(f"\nRaw 40-45 Hz: {np.trapezoid(mean_psd[idx_40_45], freqs[idx_40_45]):.2f} uV^2")
print(f"Cleaned 1-40 Hz in 40-45 Hz (attenuated): {np.trapezoid(mean_40[idx_40_45], f_40[idx_40_45]):.2f} uV^2")
print(f"Cleaned 1-45 Hz in 40-45 Hz (preserved): {np.trapezoid(mean_45[idx_40_45], f_45[idx_40_45]):.2f} uV^2")

print(f"\nRaw 30-45 Hz: {np.trapezoid(mean_psd[idx_30_45], freqs[idx_30_45]):.2f} uV^2")
print(f"Cleaned 1-40 Hz in 30-45 Hz (partial/distorted): {np.trapezoid(mean_40[idx_30_45], f_40[idx_30_45]):.2f} uV^2")
print(f"Cleaned 1-45 Hz in 30-45 Hz (intact): {np.trapezoid(mean_45[idx_30_45], f_45[idx_30_45]):.2f} uV^2")
