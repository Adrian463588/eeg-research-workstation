use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StreamDescriptor {
    pub adapter_name: String,
    pub channel_count: usize,
    pub sfreq_hz: f64,
    pub unit: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum AcquisitionError {
    #[error("P2 live hardware acquisition is deferred until target EEG device/SDK is confirmed")]
    HardwareUnconfirmed,
}

/// Optional P2 live device acquisition trait kept disabled in offline MVP builds.
pub trait LiveAcquisitionAdapter {
    fn adapter_name(&self) -> &str;
    fn is_enabled(&self) -> bool;
    fn probe_stream(&self) -> Result<StreamDescriptor, AcquisitionError>;
}

#[derive(Debug, Default, Clone)]
pub struct DeferredHardwareAdapter {
    enabled: bool,
}

impl LiveAcquisitionAdapter for DeferredHardwareAdapter {
    fn adapter_name(&self) -> &str {
        "DeferredHardwareAdapter (P2)"
    }

    fn is_enabled(&self) -> bool {
        self.enabled
    }

    fn probe_stream(&self) -> Result<StreamDescriptor, AcquisitionError> {
        Err(AcquisitionError::HardwareUnconfirmed)
    }
}
