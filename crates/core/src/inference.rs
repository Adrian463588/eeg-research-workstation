use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const RESEARCH_DISCLAIMER: &str =
    "RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct QcThresholds {
    pub min_std_uv: f64,
    pub max_abs_uv: f64,
    pub max_nan_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PipelineManifest {
    pub model_id: String,
    pub pipeline_version: String,
    pub track: String,
    pub algorithm: String,
    pub channel_order: Vec<String>,
    pub sfreq_hz: f64,
    pub epoch_samples: usize,
    pub qc_thresholds: QcThresholds,
    pub parity_max_diff: f64,
    pub disclaimer: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum AbstainOutcome {
    Pass,
    Abstain { reason: String },
}

#[derive(Debug, Error)]
pub enum InferenceGuardError {
    #[error("ONNX numerical parity check failed: max_abs_diff={actual:.3e} > tolerance={tolerance:.3e}")]
    ParityExceeded { actual: f64, tolerance: f64 },
}

/// Block model registration or inference if ONNX parity tolerance (`<= 1e-5`) fails.
pub fn verify_onnx_parity_gate(max_abs_diff: f64, tolerance: f64) -> Result<(), InferenceGuardError> {
    if !max_abs_diff.is_finite() || tolerance <= 0.0 || max_abs_diff > tolerance {
        return Err(InferenceGuardError::ParityExceeded {
            actual: max_abs_diff,
            tolerance,
        });
    }
    Ok(())
}

/// Enforce INV-06 / INV-07 guardrails before accepting ONNX stress probabilities.
pub fn evaluate_qc_and_channel_guard(
    manifest: &PipelineManifest,
    channels: &[String],
    min_ch_std_uv: f64,
    max_abs_uv: f64,
    nan_count: usize,
) -> AbstainOutcome {
    if channels != manifest.channel_order.as_slice() {
        return AbstainOutcome::Abstain {
            reason: format!(
                "Channel order mismatch: received {:?}, expected {:?}",
                channels, manifest.channel_order
            ),
        };
    }
    if nan_count > manifest.qc_thresholds.max_nan_count {
        return AbstainOutcome::Abstain {
            reason: format!("Signal QC failed: {nan_count} NaN/Inf samples exceed limit."),
        };
    }
    if min_ch_std_uv < manifest.qc_thresholds.min_std_uv {
        return AbstainOutcome::Abstain {
            reason: format!(
                "Signal QC failed: flatline channel variance std={min_ch_std_uv:.3} µV < {:.3} µV.",
                manifest.qc_thresholds.min_std_uv
            ),
        };
    }
    if max_abs_uv > manifest.qc_thresholds.max_abs_uv {
        return AbstainOutcome::Abstain {
            reason: format!(
                "Signal QC failed: clipping amplitude {max_abs_uv:.1} µV > {:.1} µV.",
                manifest.qc_thresholds.max_abs_uv
            ),
        };
    }
    AbstainOutcome::Pass
}
