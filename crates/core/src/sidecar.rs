use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;
use thiserror::Error;

const MAX_CONTROL_ARG_BYTES: usize = 65_536;

#[derive(Debug, Clone)]
pub struct SidecarConfig {
    pub python_exe: PathBuf,
    pub python_root: PathBuf,
}

#[derive(Debug, Error)]
pub enum SidecarError {
    #[error("control IPC payload exceeds 64 KB INV-03 limit ({0} bytes)")]
    PayloadTooLarge(usize),
    #[error("failed to execute python sidecar: {0}")]
    Spawn(#[from] std::io::Error),
    #[error("python sidecar returned invalid JSON: {0}")]
    InvalidJson(#[from] serde_json::Error),
    #[error("python sidecar exited with code {code}: {message}")]
    WorkerFailed { code: i32, message: String },
}

pub fn resolve_sidecar_paths(repo_root: &Path) -> SidecarConfig {
    let bundled_python = repo_root
        .join("resources")
        .join("python")
        .join("eeg_worker")
        .join(".venv")
        .join("Scripts")
        .join("python.exe");
    let win_venv = repo_root
        .join("python")
        .join("eeg_worker")
        .join(".venv")
        .join("Scripts")
        .join("python.exe");
    let unix_venv = repo_root
        .join("python")
        .join("eeg_worker")
        .join(".venv")
        .join("bin")
        .join("python");

    let (python_exe, python_root) = if bundled_python.exists() {
        (bundled_python, repo_root.join("resources").join("python"))
    } else if win_venv.exists() {
        (win_venv, repo_root.join("python"))
    } else if unix_venv.exists() {
        (unix_venv, repo_root.join("python"))
    } else {
        (PathBuf::from("python"), repo_root.join("python"))
    };

    SidecarConfig {
        python_exe,
        python_root,
    }
}

/// Discover sidecar python environment from packaged exe dir, `EEG_WORKSPACE_ROOT`, or ancestors.
pub fn resolve_sidecar_paths_from(start_dir: &Path) -> SidecarConfig {
    if let Ok(env_root) = std::env::var("EEG_WORKSPACE_ROOT") {
        let p = PathBuf::from(env_root);
        if p.join("python").join("eeg_worker").exists() {
            return resolve_sidecar_paths(&p);
        }
    }
    if start_dir.join("resources").join("python").join("eeg_worker").exists() {
        return resolve_sidecar_paths(start_dir);
    }
    for ancestor in start_dir.ancestors() {
        if ancestor.join("python").join("eeg_worker").exists() {
            return resolve_sidecar_paths(ancestor);
        }
    }
    resolve_sidecar_paths(start_dir)
}

#[derive(Debug, Clone)]
pub struct SidecarRunner {
    config: SidecarConfig,
}

impl SidecarRunner {
    pub fn new(config: SidecarConfig) -> Self {
        Self { config }
    }

    pub fn run_subcommand(&self, args: &[&str]) -> Result<Value, SidecarError> {
        let total_arg_bytes: usize = args.iter().map(|s| s.len()).sum();
        if total_arg_bytes > MAX_CONTROL_ARG_BYTES {
            return Err(SidecarError::PayloadTooLarge(total_arg_bytes));
        }

        let output = Command::new(&self.config.python_exe)
            .arg("-m")
            .arg("eeg_worker")
            .args(args)
            .env("PYTHONPATH", &self.config.python_root)
            .env("CUDA_VISIBLE_DEVICES", "")
            .output()?;

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let parsed: Value = serde_json::from_str(&stdout).map_err(|err| {
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr);
                return SidecarError::WorkerFailed {
                    code: output.status.code().unwrap_or(-1),
                    message: format!("{stderr} | stdout={stdout}"),
                };
            }
            SidecarError::InvalidJson(err)
        })?;

        if !output.status.success() || parsed.get("status").and_then(Value::as_str) == Some("error") {
            let msg = parsed
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("Unknown worker failure")
                .to_string();
            return Err(SidecarError::WorkerFailed {
                code: output.status.code().unwrap_or(1),
                message: msg,
            });
        }

        Ok(parsed)
    }

    pub fn health(&self) -> Result<Value, SidecarError> {
        self.run_subcommand(&["health"])
    }
}
