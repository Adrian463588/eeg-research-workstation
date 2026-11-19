"""FR-10 / T016: Optional P2 live hardware acquisition adapter behind explicit opt-in flag."""

from __future__ import annotations

import logging
import time
from abc import ABC, abstractmethod
from typing import Any

import numpy as np

_LOG = logging.getLogger(__name__)


class P2AdapterDisabledError(RuntimeError):
    """Raised when P2 live acquisition is invoked while hardware remains deferred/disabled."""


class LiveAcquisitionAdapter(ABC):
    """Abstract interface isolating P2 live streaming from offline-first MVP pipelines."""

    @abstractmethod
    def read_synthetic_window(self, duration_s: float = 1.5) -> dict[str, Any]:
        """Acquire a short verified EEG chunk and return SI-Volt data with timestamps."""


class BrainFlowSyntheticAdapter(LiveAcquisitionAdapter):
    """BrainFlow SyntheticBoard smoke adapter, disabled unless explicitly opted in."""

    def __init__(self, enable_p2: bool = False) -> None:
        self.enable_p2 = enable_p2

    def read_synthetic_window(self, duration_s: float = 1.5) -> dict[str, Any]:
        if not self.enable_p2:
            raise P2AdapterDisabledError(
                "P2 live acquisition is deferred until physical EEG hardware and SDK are confirmed."
            )

        from brainflow.board_shim import BoardIds, BoardShim, BrainFlowInputParams
        from brainflow.exit_codes import BrainFlowError

        BoardShim.disable_board_logger()
        board_id = BoardIds.SYNTHETIC_BOARD.value
        params = BrainFlowInputParams()
        board = BoardShim(board_id, params)
        sfreq = float(BoardShim.get_sampling_rate(board_id))
        eeg_channels = list(BoardShim.get_eeg_channels(board_id))
        ts_channel = int(BoardShim.get_timestamp_channel(board_id))
        target_samples = max(128, round(duration_s * sfreq))

        board.prepare_session()
        try:
            board.start_stream(45000)
            deadline = time.monotonic() + max(2.0, duration_s + 2.0)
            while board.get_board_data_count() < target_samples and time.monotonic() < deadline:
                time.sleep(0.05)
            raw = board.get_board_data()
        finally:
            try:
                board.stop_stream()
            except BrainFlowError as exc:
                _LOG.debug("BrainFlow stop_stream cleanup: %s", exc)
            board.release_session()

        eeg_volts = np.asarray(raw[eeg_channels, :], dtype=np.float64) * 1e-6
        timestamps = np.asarray(raw[ts_channel, :], dtype=np.float64)
        return {
            "board_name": "SYNTHETIC_BOARD",
            "sfreq_hz": sfreq,
            "unit": "V_SI",
            "data_shape": list(eeg_volts.shape),
            "timestamps_s": [round(float(t), 6) for t in timestamps],
        }
