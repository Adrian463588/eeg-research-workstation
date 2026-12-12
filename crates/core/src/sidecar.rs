use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde_json::Value;
use thiserror::Error;

const MAX_CONTROL_ARG_BYTES: usize = 65_536;
const DEFAULT_SUBCOMMAND_TIMEOUT_SECS: u64 = 900;

#[cfg(windows)]
fn configure_hidden_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn configure_hidden_window(_cmd: &mut Command) {}

fn kill_process_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let pid = child.id().to_string();
        let mut kill_cmd = Command::new("taskkill");
        kill_cmd
            .args(["/PID", &pid, "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        configure_hidden_window(&mut kill_cmd);
        let _ = kill_cmd.status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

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
    #[error("python sidecar execution canceled by user")]
    Canceled,
    #[error("python sidecar execution timed out after {0}s")]
    Timeout(u64),
}

pub fn resolve_sidecar_paths(repo_root: &Path) -> SidecarConfig {
    let bundled_root = repo_root.join("resources").join("python");
    let runtime = bundled_root.join("runtime").join("python.exe");
    let bundled_python = bundled_root
        .join("eeg_worker")
        .join(".venv")
        .join("Scripts")
        .join("python.exe");
    let bundled_unix_python = repo_root
        .join("resources")
        .join("python")
        .join("eeg_worker")
        .join(".venv")
        .join("bin")
        .join("python");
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

    let (python_exe, python_root) = if runtime.is_file() {
        (runtime, bundled_root)
    } else if bundled_python.exists() {
        (bundled_python, repo_root.join("resources").join("python"))
    } else if bundled_unix_python.exists() {
        (bundled_unix_python, repo_root.join("resources").join("python"))
    } else if win_venv.exists() {
        (win_venv, repo_root.join("python"))
    } else if unix_venv.exists() {
        (unix_venv, repo_root.join("python"))
    } else if repo_root.join("resources").join("python").join("eeg_worker").exists() {
        (PathBuf::from("python"), repo_root.join("resources").join("python"))
    } else {
        (PathBuf::from("python"), repo_root.join("python"))
    };

    SidecarConfig {
        python_exe,
        python_root,
    }
}

/// Discover sidecar python environment from packaged exe dir, `EEG_WORKSPACE_ROOT`, or ancestors.
pub fn resolve_sidecar_paths_with_exe(
    start_dir: &Path,
    exe_dir: Option<&Path>,
    env_root: Option<&Path>,
) -> SidecarConfig {
    if let Some(dir) = exe_dir {
        if dir.join("resources/python/runtime/python.exe").is_file()
            || dir.join("resources/python/eeg_worker/.venv").exists()
        {
            return resolve_sidecar_paths(dir);
        }
    }
    if start_dir.join("resources/python/runtime/python.exe").is_file() {
        return resolve_sidecar_paths(start_dir);
    }
    if let Some(p) = env_root.filter(|p| p.join("python").join("eeg_worker").exists()) {
        return resolve_sidecar_paths(p);
    }
    if start_dir
        .join("resources")
        .join("python")
        .join("eeg_worker")
        .join(".venv")
        .exists()
    {
        return resolve_sidecar_paths(start_dir);
    }
    for ancestor in start_dir.ancestors() {
        if ancestor.join("python").join("eeg_worker").exists() {
            return resolve_sidecar_paths(ancestor);
        }
    }
    if let Some(dir) = exe_dir.filter(|d| d.join("resources").join("python").join("eeg_worker").exists()) {
        return resolve_sidecar_paths(dir);
    }
    if start_dir.join("resources").join("python").join("eeg_worker").exists() {
        return resolve_sidecar_paths(start_dir);
    }
    resolve_sidecar_paths(start_dir)
}

pub fn resolve_sidecar_paths_from(start_dir: &Path) -> SidecarConfig {
    let exe_binding = std::env::current_exe().ok();
    let exe_dir = exe_binding.as_deref().and_then(|p| p.parent());
    let env_binding = std::env::var("EEG_WORKSPACE_ROOT").ok().map(PathBuf::from);
    resolve_sidecar_paths_with_exe(start_dir, exe_dir, env_binding.as_deref())
}

#[derive(Debug, Clone)]
pub struct SidecarRunner {
    config: SidecarConfig,
}

impl SidecarRunner {
    pub fn new(config: SidecarConfig) -> Self {
        Self { config }
    }

    pub fn config(&self) -> &SidecarConfig {
        &self.config
    }

    pub fn health(&self) -> Result<Value, SidecarError> {
        self.run_subcommand(&["health", "--fast"])
    }

    /// Execute a subcommand synchronously with non-deadlocking dual pipe drain.
    pub fn run_subcommand(&self, args: &[&str]) -> Result<Value, SidecarError> {
        let never_cancel = AtomicBool::new(false);
        self.run_subcommand_with_events(
            args,
            Duration::from_secs(DEFAULT_SUBCOMMAND_TIMEOUT_SECS),
            &never_cancel,
            &mut |_| {},
        )
    }

    /// Execute `python -m eeg_worker <args...>` streaming stdout milestone events & enforcing cancellation/timeout.
    pub fn run_subcommand_with_events(
        &self,
        args: &[&str],
        timeout: Duration,
        cancel_flag: &AtomicBool,
        on_progress: &mut dyn FnMut(Value),
    ) -> Result<Value, SidecarError> {
        let total_arg_bytes: usize = args.iter().map(|s| s.len()).sum();
        if total_arg_bytes > MAX_CONTROL_ARG_BYTES {
            return Err(SidecarError::PayloadTooLarge(total_arg_bytes));
        }

        let mut cmd = Command::new(&self.config.python_exe);
        cmd.arg("-u")
            .arg("-m")
            .arg("eeg_worker")
            .args(args)
            .env("PYTHONPATH", &self.config.python_root)
            .env("PYTHONNOUSERSITE", "1")
            .env_remove("PYTHONHOME")
            .env("PYTHONUNBUFFERED", "1")
            .env("CUDA_VISIBLE_DEVICES", "")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_hidden_window(&mut cmd);

        self.drive_child(cmd, timeout, cancel_flag, on_progress)
    }

    /// Execute an inline python script (`python -u -c <code>`) for isolated process tests.
    pub fn run_python_inline_with_events(
        &self,
        code: &str,
        timeout: Duration,
        cancel_flag: &AtomicBool,
        on_progress: &mut dyn FnMut(Value),
    ) -> Result<Value, SidecarError> {
        let mut cmd = Command::new(&self.config.python_exe);
        cmd.arg("-u")
            .arg("-c")
            .arg(code)
            .env("PYTHONPATH", &self.config.python_root)
            .env("PYTHONNOUSERSITE", "1")
            .env_remove("PYTHONHOME")
            .env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_hidden_window(&mut cmd);

        self.drive_child(cmd, timeout, cancel_flag, on_progress)
    }

    fn drive_child(
        &self,
        mut cmd: Command,
        timeout: Duration,
        cancel_flag: &AtomicBool,
        on_progress: &mut dyn FnMut(Value),
    ) -> Result<Value, SidecarError> {
        let mut child = cmd.spawn()?;
        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();

        enum PipeMsg {
            StdoutLine(String),
            StdoutEof,
        }

        let (tx, rx) = mpsc::channel::<PipeMsg>();
        let stdout_handle = std::thread::spawn(move || {
            if let Some(out) = stdout_pipe {
                let reader = BufReader::new(out);
                for line in reader.lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        let _ = tx.send(PipeMsg::StdoutLine(line));
                    }
                }
            }
            let _ = tx.send(PipeMsg::StdoutEof);
        });

        let stderr_handle = std::thread::spawn(move || -> String {
            let mut captured = String::new();
            if let Some(mut err) = stderr_pipe {
                let mut buf = [0_u8; 4096];
                while let Ok(n) = err.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    // Retain up to 16 KB tail diagnostics in memory so large stderr cannot OOM
                    let chunk = String::from_utf8_lossy(&buf[..n]);
                    captured.push_str(&chunk);
                    if captured.len() > 16_384 {
                        let keep_from = captured.len() - 8_192;
                        let safe_start = captured.ceil_char_boundary(keep_from);
                        captured.drain(..safe_start);
                    }
                }
            }
            captured
        });

        let start = Instant::now();
        let mut last_json_line: Option<Value> = None;
        let mut raw_lines: Vec<String> = Vec::new();
        let mut stdout_done = false;

        while !stdout_done {
            if cancel_flag.load(Ordering::Relaxed) {
                kill_process_tree(&mut child);
                let _ = stdout_handle.join();
                let _ = stderr_handle.join();
                return Err(SidecarError::Canceled);
            }
            if start.elapsed() > timeout {
                kill_process_tree(&mut child);
                let _ = stdout_handle.join();
                let _ = stderr_handle.join();
                return Err(SidecarError::Timeout(timeout.as_secs().max(1)));
            }

            match rx.recv_timeout(Duration::from_millis(40)) {
                Ok(PipeMsg::StdoutLine(line)) => {
                    if let Ok(parsed) = serde_json::from_str::<Value>(&line) {
                        if parsed.get("event").and_then(|v| v.as_str()) == Some("progress") {
                            on_progress(parsed);
                        } else {
                            last_json_line = Some(parsed);
                        }
                    } else {
                        raw_lines.push(line);
                    }
                }
                Ok(PipeMsg::StdoutEof) => {
                    stdout_done = true;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    stdout_done = true;
                }
            }
        }

        let status = child.wait()?;
        let _ = stdout_handle.join();
        let stderr_text = stderr_handle.join().unwrap_or_default();

        if let Some(parsed) = last_json_line {
            if !status.success() || parsed.get("status").and_then(|v| v.as_str()) == Some("error") {
                let msg = parsed
                    .get("message")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| format!("{stderr_text}\n{}", raw_lines.join("\n")));
                return Err(SidecarError::WorkerFailed {
                    code: status.code().unwrap_or(-1),
                    message: msg,
                });
            }
            return Ok(parsed);
        }

        if !status.success() {
            let tail = if !stderr_text.trim().is_empty() {
                stderr_text.trim().to_string()
            } else {
                raw_lines.join("\n")
            };
            return Err(SidecarError::WorkerFailed {
                code: status.code().unwrap_or(-1),
                message: tail,
            });
        }

        let combined = raw_lines.join("\n");
        let parsed: Value = serde_json::from_str(combined.trim())?;
        Ok(parsed)
    }
}
