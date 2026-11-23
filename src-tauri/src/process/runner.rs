use crate::errors::{AppError, AppErrorCode};
use crate::process::cancellation::CancellationToken;
use crate::process::group::{configure_tokio_command_process_group, ProcessGroup};
use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone)]
pub struct ProcessOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
}

pub fn sanitize_log(input: &str) -> String {
    static RE_URL_TOKEN: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let re_url_token = RE_URL_TOKEN.get_or_init(|| {
        regex::Regex::new(r"([?&](?:token|key|sig|auth|password|secret)=)[^&\s]+").unwrap()
    });
    re_url_token.replace_all(input, "${1}[REDACTED]").into_owned()
}

pub async fn run_supervised_process<F>(
    program: &str,
    args: &[&str],
    cwd: Option<&Path>,
    token: Option<CancellationToken>,
    mut progress_callback: Option<F>,
) -> Result<ProcessOutput, AppError>
where
    F: FnMut(String) + Send + 'static,
{
    log::info!("Executing: {} with {} args", program, args.len());

    let mut cmd = Command::new(program);
    cmd.args(args);
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }

    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    cmd.stdin(Stdio::null());

    configure_tokio_command_process_group(&mut cmd);

    let group = ProcessGroup::new();

    let mut child = cmd.spawn().map_err(|e| {
        AppError::new(
            AppErrorCode::UnknownError,
            format!("Failed to spawn process {program}: {e}"),
        )
    })?;

    #[cfg(windows)]
    if let Some(ref grp) = group {
        if let Some(handle) = child.raw_handle() {
            grp.assign_child(handle as _);
        }
    }

    #[cfg(unix)]
    let mut group = group;
    #[cfg(unix)]
    if let (Some(ref mut grp), Some(pid)) = (&mut group, child.id()) {
        grp.set_pgid(pid as i32);
    }

    let stdout = child.stdout.take().expect("Failed to capture stdout");
    let stderr = child.stderr.take().expect("Failed to capture stderr");

    let stdout_reader = BufReader::new(stdout);
    let stderr_reader = BufReader::new(stderr);

    let mut stdout_lines = stdout_reader.lines();
    let mut stderr_lines = stderr_reader.lines();

    let mut stdout_accum: std::collections::VecDeque<String> = std::collections::VecDeque::with_capacity(300);
    let mut stderr_accum: std::collections::VecDeque<String> = std::collections::VecDeque::with_capacity(100);

    let is_cancelled = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let mut stdout_done = false;
    let mut stderr_done = false;

    loop {
        if let Some(ref tok) = token {
            if tok.is_cancelled() {
                is_cancelled.store(true, std::sync::atomic::Ordering::SeqCst);
                if let Some(ref grp) = group {
                    grp.terminate();
                }
                let _ = child.kill().await;
                return Err(AppError::cancelled("Process cancelled by user"));
            }
        }

        tokio::select! {
            _ = async {
                if let Some(ref tok) = token {
                    tok.cancelled_notify().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {
                is_cancelled.store(true, std::sync::atomic::Ordering::SeqCst);
                if let Some(ref grp) = group {
                    grp.terminate();
                }
                let _ = child.kill().await;
                return Err(AppError::cancelled("Process cancelled by user"));
            }
            line = stdout_lines.next_line(), if !stdout_done => {
                match line {
                    Ok(Some(l)) => {
                        let sanitized = sanitize_log(&l);
                        if let Some(ref mut cb) = progress_callback {
                            cb(sanitized.clone());
                        }
                        if stdout_accum.len() >= 300 {
                            stdout_accum.pop_front();
                        }
                        stdout_accum.push_back(sanitized);
                    }
                    Ok(None) => {
                        stdout_done = true;
                    }
                    Err(e) => {
                        log::warn!("Error reading stdout: {e}");
                        stdout_done = true;
                    }
                }
            }
            line = stderr_lines.next_line(), if !stderr_done => {
                match line {
                    Ok(Some(l)) => {
                        let sanitized = sanitize_log(&l);
                        if let Some(ref mut cb) = progress_callback {
                            cb(sanitized.clone());
                        }
                        if stderr_accum.len() >= 100 {
                            stderr_accum.pop_front();
                        }
                        stderr_accum.push_back(sanitized);
                    }
                    Ok(None) => {
                        stderr_done = true;
                    }
                    Err(e) => {
                        log::warn!("Error reading stderr: {e}");
                        stderr_done = true;
                    }
                }
            }
            status = child.wait() => {
                let status = status.map_err(|e| AppError::new(AppErrorCode::ProcessTerminated, format!("Process wait error: {e}")))?;
                let code = status.code().unwrap_or(-1);

                // Drain remaining stderr (up to 20 lines)
                while let Ok(Some(l)) = stderr_lines.next_line().await {
                    let sanitized = sanitize_log(&l);
                    if stderr_accum.len() >= 100 {
                        stderr_accum.pop_front();
                    }
                    stderr_accum.push_back(sanitized);
                }

                if code != 0 {
                    let last_stderr = stderr_accum.iter().rev().take(10).cloned().collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
                    return Err(AppError::with_details(
                        AppErrorCode::DownloadFailed,
                        format!("Process exited with status code {code}"),
                        last_stderr
                    ));
                }

                let out_vec: Vec<String> = stdout_accum.into_iter().collect();
                let err_vec: Vec<String> = stderr_accum.into_iter().collect();

                return Ok(ProcessOutput {
                    stdout: out_vec.join("\n"),
                    stderr: err_vec.join("\n"),
                    exit_code: code,
                });
            }
        }
    }
}

