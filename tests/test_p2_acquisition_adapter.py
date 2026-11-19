"""FR-10 / T016: Optional P2 live acquisition adapter boundary and BrainFlow synthetic smoke test."""

from __future__ import annotations

import numpy as np
import pytest
from eeg_worker.acquisition_p2 import BrainFlowSyntheticAdapter, P2AdapterDisabledError


def test_p2_adapter_blocked_by_default_until_explicit_opt_in() -> None:
    adapter = BrainFlowSyntheticAdapter(enable_p2=False)
    with pytest.raises(P2AdapterDisabledError):
        adapter.read_synthetic_window(duration_s=1.0)


@pytest.mark.hardware_p2
def test_brainflow_synthetic_board_playback_monotonic_and_si_volts() -> None:
    adapter = BrainFlowSyntheticAdapter(enable_p2=True)
    window = adapter.read_synthetic_window(duration_s=1.5)

    assert window["board_name"] == "SYNTHETIC_BOARD"
    assert window["sfreq_hz"] == 250.0
    assert window["unit"] == "V_SI"
    assert window["data_shape"][0] >= 8
    assert window["data_shape"][1] >= 128
    diffs = np.diff(np.asarray(window["timestamps_s"], dtype=np.float64))
    assert np.all(diffs >= 0.0)
