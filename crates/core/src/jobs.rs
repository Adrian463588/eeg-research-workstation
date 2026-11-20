use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Queued,
    Running,
    Completed,
    Failed,
    Canceled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobAccepted {
    pub job_id: String,
    pub status: JobStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobProgress {
    pub job_id: String,
    pub stage: String,
    pub completed_units: u64,
    pub total_units: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobOutcome {
    pub job_id: String,
    pub status: JobStatus,
    pub artifact_ids: Vec<String>,
    pub checksums: Value,
    pub error_code: Option<String>,
    pub diagnostics: Option<String>,
    pub result: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobSnapshot {
    pub job_id: String,
    pub kind: String,
    pub status: JobStatus,
    pub progress: Option<JobProgress>,
    pub outcome: Option<JobOutcome>,
}

struct JobEntry {
    snapshot: JobSnapshot,
    cancel_flag: Arc<AtomicBool>,
}

pub struct JobManager {
    seq: AtomicU64,
    jobs: Mutex<HashMap<String, JobEntry>>,
}

impl Default for JobManager {
    fn default() -> Self {
        Self {
            seq: AtomicU64::new(1),
            jobs: Mutex::new(HashMap::new()),
        }
    }
}

impl JobManager {
    pub fn submit(&self, kind: &str) -> (JobAccepted, Arc<AtomicBool>) {
        let id_num = self.seq.fetch_add(1, Ordering::Relaxed);
        let job_id = format!("job-{id_num:05}");
        let cancel_flag = Arc::new(AtomicBool::new(false));
        let entry = JobEntry {
            snapshot: JobSnapshot {
                job_id: job_id.clone(),
                kind: kind.to_string(),
                status: JobStatus::Queued,
                progress: None,
                outcome: None,
            },
            cancel_flag: Arc::clone(&cancel_flag),
        };
        if let Ok(mut guard) = self.jobs.lock() {
            guard.insert(job_id.clone(), entry);
        }
        (
            JobAccepted {
                job_id,
                status: JobStatus::Queued,
            },
            cancel_flag,
        )
    }

    pub fn mark_running(&self, job_id: &str) {
        if let Ok(mut guard) = self.jobs.lock() {
            if let Some(entry) = guard.get_mut(job_id) {
                if entry.snapshot.status == JobStatus::Queued {
                    entry.snapshot.status = JobStatus::Running;
                }
            }
        }
    }

    pub fn update_progress(
        &self,
        job_id: &str,
        stage: &str,
        completed_units: u64,
        total_units: u64,
        message: &str,
    ) -> Option<JobProgress> {
        let prog = JobProgress {
            job_id: job_id.to_string(),
            stage: stage.to_string(),
            completed_units,
            total_units: total_units.max(1),
            message: message.to_string(),
        };
        if let Ok(mut guard) = self.jobs.lock() {
            if let Some(entry) = guard.get_mut(job_id) {
                entry.snapshot.status = JobStatus::Running;
                entry.snapshot.progress = Some(prog.clone());
                return Some(prog);
            }
        }
        None
    }

    pub fn complete(
        &self,
        job_id: &str,
        result: Value,
        artifact_ids: Vec<String>,
        checksums: Value,
    ) -> Option<JobOutcome> {
        let outcome = JobOutcome {
            job_id: job_id.to_string(),
            status: JobStatus::Completed,
            artifact_ids,
            checksums,
            error_code: None,
            diagnostics: None,
            result: Some(result),
        };
        if let Ok(mut guard) = self.jobs.lock() {
            if let Some(entry) = guard.get_mut(job_id) {
                entry.snapshot.status = JobStatus::Completed;
                entry.snapshot.outcome = Some(outcome.clone());
                return Some(outcome);
            }
        }
        None
    }

    pub fn fail(&self, job_id: &str, error_code: &str, diagnostics: &str) -> Option<JobOutcome> {
        let outcome = JobOutcome {
            job_id: job_id.to_string(),
            status: JobStatus::Failed,
            artifact_ids: vec![],
            checksums: Value::Null,
            error_code: Some(error_code.to_string()),
            diagnostics: Some(diagnostics.to_string()),
            result: None,
        };
        if let Ok(mut guard) = self.jobs.lock() {
            if let Some(entry) = guard.get_mut(job_id) {
                entry.snapshot.status = JobStatus::Failed;
                entry.snapshot.outcome = Some(outcome.clone());
                return Some(outcome);
            }
        }
        None
    }

    pub fn request_cancel(&self, job_id: &str) -> bool {
        if let Ok(mut guard) = self.jobs.lock() {
            if let Some(entry) = guard.get_mut(job_id) {
                entry.cancel_flag.store(true, Ordering::Relaxed);
                if matches!(entry.snapshot.status, JobStatus::Queued) {
                    entry.snapshot.status = JobStatus::Canceled;
                    entry.snapshot.outcome = Some(JobOutcome {
                        job_id: job_id.to_string(),
                        status: JobStatus::Canceled,
                        artifact_ids: vec![],
                        checksums: Value::Null,
                        error_code: Some("CANCELED".into()),
                        diagnostics: Some("Canceled while queued".into()),
                        result: None,
                    });
                }
                return true;
            }
        }
        false
    }

    pub fn mark_canceled(&self, job_id: &str, diagnostics: Option<&str>) -> Option<JobOutcome> {
        let outcome = JobOutcome {
            job_id: job_id.to_string(),
            status: JobStatus::Canceled,
            artifact_ids: vec![],
            checksums: Value::Null,
            error_code: Some("CANCELED".into()),
            diagnostics: diagnostics.map(|s| s.to_string()),
            result: None,
        };
        if let Ok(mut guard) = self.jobs.lock() {
            if let Some(entry) = guard.get_mut(job_id) {
                entry.snapshot.status = JobStatus::Canceled;
                entry.snapshot.outcome = Some(outcome.clone());
                return Some(outcome);
            }
        }
        None
    }

    pub fn get_snapshot(&self, job_id: &str) -> Option<JobSnapshot> {
        self.jobs
            .lock()
            .ok()
            .and_then(|g| g.get(job_id).map(|e| e.snapshot.clone()))
    }

    pub fn list_jobs(&self) -> Vec<JobSnapshot> {
        self.jobs
            .lock()
            .map(|g| g.values().map(|e| e.snapshot.clone()).collect())
            .unwrap_or_default()
    }
}
