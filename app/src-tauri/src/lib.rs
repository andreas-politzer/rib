use serde_json::{json, Value};
use std::env;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

const MAX_MESSAGE_BYTES: usize = 1_000_000;

struct EngineProcess {
    child: Child,
    stdin: Option<ChildStdin>,
    shutting_down: Arc<AtomicBool>,
}

enum EngineStatus {
    NotReady,
    Running(EngineProcess),
    NotFound { path: String },
    Exited { exit_code: Option<i32> },
}

struct EngineState {
    inner: Mutex<EngineStatus>,
}

impl EngineState {
    fn new() -> Self {
        Self {
            inner: Mutex::new(EngineStatus::NotReady),
        }
    }
}

fn home_dir() -> PathBuf {
    env::var("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("/"))
}

fn display_with_tilde(path: &Path) -> String {
    let home = home_dir();
    if let Ok(stripped) = path.strip_prefix(&home) {
        if stripped.as_os_str().is_empty() {
            return "~".to_string();
        }
        return format!("~/{}", stripped.display());
    }
    path.display().to_string()
}

fn resolve_repo_dir() -> (PathBuf, String) {
    if let Ok(raw) = env::var("RIB_REPO") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let expanded = if let Some(rest) = trimmed.strip_prefix("~/") {
                home_dir().join(rest)
            } else if trimmed == "~" {
                home_dir()
            } else {
                PathBuf::from(trimmed)
            };
            let disp = display_with_tilde(&expanded);
            return (expanded, disp);
        }
    }
    let default_path = home_dir().join("Developer").join("rib");
    (default_path, "~/Developer/rib".to_string())
}

fn find_uv_binary() -> Result<PathBuf, String> {
    let home = home_dir();
    let candidates = [
        PathBuf::from("/opt/homebrew/bin/uv"),
        PathBuf::from("/usr/local/bin/uv"),
        home.join(".local/bin/uv"),
        home.join(".cargo/bin/uv"),
    ];

    for cand in &candidates {
        if cand.is_file() {
            return Ok(cand.clone());
        }
    }

    if let Ok(path_var) = env::var("PATH") {
        for dir in env::split_paths(&path_var) {
            let cand = dir.join("uv");
            if cand.is_file() {
                return Ok(cand);
            }
        }
    }

    Err("/opt/homebrew/bin/uv".to_string())
}

fn build_child_path() -> String {
    let home = home_dir();
    let extra = [
        "/opt/homebrew/bin".to_string(),
        "/usr/local/bin".to_string(),
        home.join(".local/bin").display().to_string(),
        home.join(".cargo/bin").display().to_string(),
    ];
    let existing = env::var("PATH").unwrap_or_default();
    if existing.is_empty() {
        extra.join(":")
    } else {
        format!("{}:{}", extra.join(":"), existing)
    }
}

fn bridge_error_json(id: &Value, code: &str, message: &str, details: Value) -> String {
    json!({
        "v": 1,
        "id": id,
        "type": "error",
        "code": code,
        "message": message,
        "details": details,
    })
    .to_string()
}

fn stop_existing_process(proc_handle: &mut EngineProcess) {
    proc_handle.shutting_down.store(true, Ordering::SeqCst);
    // Close stdin first so the engine can exit cleanly
    drop(proc_handle.stdin.take());

    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        match proc_handle.child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = proc_handle.child.kill();
                    let _ = proc_handle.child.wait();
                    return;
                }
                thread::sleep(Duration::from_millis(50));
            }
            Err(_) => {
                let _ = proc_handle.child.kill();
                return;
            }
        }
    }
}

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

fn find_bundled_engine(app: &AppHandle) -> Option<PathBuf> {
    let res_dir = app.path().resource_dir().ok()?;
    let bin = res_dir.join("engine").join("rib-engine");
    if bin.is_file() {
        #[cfg(unix)]
        if let Ok(meta) = std::fs::metadata(&bin) {
            if meta.permissions().mode() & 0o111 == 0 {
                eprintln!(
                    "[rib-bridge] warning: bundled engine at {} lacks execute permission",
                    bin.display()
                );
            }
        }
        return Some(bin);
    }
    None
}

fn spawn_engine(app: &AppHandle) -> Result<(), (String, String)> {
    // Fixed command — frontend can never specify program or arguments (Contract 11.1)
    let (mut cmd, display_target) = if let Some(bundled_bin) = find_bundled_engine(app) {
        let mut c = Command::new(&bundled_bin);
        c.arg("engine");
        (c, display_with_tilde(&bundled_bin))
    } else {
        let (repo_dir, repo_display) = resolve_repo_dir();
        if !repo_dir.is_dir() {
            return Err(("engine_not_found".to_string(), repo_display));
        }

        let uv_bin = match find_uv_binary() {
            Ok(p) => p,
            Err(missing) => return Err(("engine_not_found".to_string(), missing)),
        };

        let mut c = Command::new(&uv_bin);
        c.arg("run")
            .arg("--directory")
            .arg(&repo_dir)
            .arg("rib")
            .arg("engine");
        (c, display_with_tilde(&uv_bin))
    };

    cmd.env("PATH", build_child_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            eprintln!("[rib-bridge] failed to spawn engine: {err}");
            return Err(("engine_not_found".to_string(), display_target));
        }
    };

    let stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let shutting_down = Arc::new(AtomicBool::new(false));

    // Store running engine in state
    {
        let state = app.state::<EngineState>();
        let mut guard = state.inner.lock().unwrap();
        if let EngineStatus::Running(ref mut old) = *guard {
            stop_existing_process(old);
        }
        *guard = EngineStatus::Running(EngineProcess {
            child,
            stdin,
            shutting_down: Arc::clone(&shutting_down),
        });
    }

    // stderr reader: strictly app log only, never emitted to frontend (Contract 11.1)
    if let Some(err_stream) = stderr {
        thread::spawn(move || {
            let reader = BufReader::new(err_stream);
            for line in reader.lines().map_while(Result::ok) {
                eprintln!("[rib-engine stderr] {line}");
            }
        });
    }

    // stdout reader: forwards every line unchanged as "engine-event" (Contract 11.2)
    if let Some(out_stream) = stdout {
        let app_handle = app.clone();
        let shutdown_flag = Arc::clone(&shutting_down);
        thread::spawn(move || {
            let reader = BufReader::new(out_stream);
            for line in reader.lines().map_while(Result::ok) {
                if !line.is_empty() {
                    let _ = app_handle.emit("engine-event", line);
                }
            }

            // stdout closed -> engine exited
            if shutdown_flag.load(Ordering::SeqCst) {
                return;
            }

            let exit_code = {
                let state = app_handle.state::<EngineState>();
                let mut guard = state.inner.lock().unwrap();
                let code = if let EngineStatus::Running(ref mut proc_handle) = *guard {
                    match proc_handle.child.wait() {
                        Ok(status) => status.code(),
                        Err(_) => None,
                    }
                } else {
                    None
                };
                *guard = EngineStatus::Exited { exit_code: code };
                code
            };

            let _ = app_handle.emit("engine-exited", json!({ "code": exit_code }));
        });
    }

    Ok(())
}

#[tauri::command]
fn engine_request(
    app: AppHandle,
    state: State<'_, EngineState>,
    message: String,
) -> Result<(), String> {
    if message.len() > MAX_MESSAGE_BYTES {
        let id_val = serde_json::from_str::<Value>(&message)
            .ok()
            .and_then(|v| v.get("id").cloned())
            .filter(|v| v.is_string() || v.is_i64() || v.is_u64())
            .unwrap_or_else(|| Value::String("unknown".to_string()));
        let err_line = bridge_error_json(
            &id_val,
            "request_too_large",
            "The message exceeds 1,000,000 bytes.",
            json!({ "max_bytes": MAX_MESSAGE_BYTES }),
        );
        let _ = app.emit("engine-event", err_line);
        return Ok(());
    }

    let parsed: Value = serde_json::from_str(&message)
        .map_err(|_| "Message must be valid JSON object".to_string())?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| "Message must be a JSON object".to_string())?;

    if !obj.contains_key("v") {
        return Err("Message missing required field 'v'".to_string());
    }
    let req_id = match obj.get("id") {
        Some(v) if v.is_string() || v.is_i64() || v.is_u64() => v.clone(),
        _ => return Err("Message missing string or integer field 'id'".to_string()),
    };

    let single_line = message.replace(['\r', '\n'], "");

    let mut guard = state.inner.lock().unwrap();
    match *guard {
        EngineStatus::NotReady => {
            let err_line = bridge_error_json(
                &req_id,
                "engine_not_ready",
                "The engine is still starting.",
                json!({}),
            );
            let _ = app.emit("engine-event", err_line);
            Ok(())
        }
        EngineStatus::NotFound { ref path } => {
            let err_line = bridge_error_json(
                &req_id,
                "engine_not_found",
                "Bundled engine, uv, or the Rib repository was not found.",
                json!({ "path": path }),
            );
            let _ = app.emit("engine-event", err_line);
            Ok(())
        }
        EngineStatus::Exited { exit_code } => {
            let err_line = bridge_error_json(
                &req_id,
                "engine_exited",
                "The engine has stopped.",
                json!({ "exit_code": exit_code }),
            );
            let _ = app.emit("engine-event", err_line);
            Ok(())
        }
        EngineStatus::Running(ref mut proc_handle) => {
            if let Some(ref mut stdin) = proc_handle.stdin {
                if writeln!(stdin, "{single_line}").is_err() || stdin.flush().is_err() {
                    let err_line = bridge_error_json(
                        &req_id,
                        "engine_exited",
                        "The engine has stopped.",
                        json!({ "exit_code": Value::Null }),
                    );
                    let _ = app.emit("engine-event", err_line);
                }
                Ok(())
            } else {
                let err_line = bridge_error_json(
                    &req_id,
                    "engine_exited",
                    "The engine stdin is closed.",
                    json!({ "exit_code": Value::Null }),
                );
                let _ = app.emit("engine-event", err_line);
                Ok(())
            }
        }
    }
}

#[tauri::command]
fn engine_restart(app: AppHandle) -> Result<(), String> {
    match spawn_engine(&app) {
        Ok(()) => Ok(()),
        Err((_code, path)) => {
            let state = app.state::<EngineState>();
            let mut guard = state.inner.lock().unwrap();
            *guard = EngineStatus::NotFound { path: path.clone() };
            Err(path)
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(EngineState::new())
        .invoke_handler(tauri::generate_handler![engine_request, engine_restart])
        .setup(|app| {
            let handle = app.handle().clone();
            if let Err((_code, path)) = spawn_engine(&handle) {
                let state = handle.state::<EngineState>();
                let mut guard = state.inner.lock().unwrap();
                *guard = EngineStatus::NotFound { path };
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Rib Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<EngineState>();
            let mut guard = state.inner.lock().unwrap();
            if let EngineStatus::Running(ref mut proc_handle) = *guard {
                stop_existing_process(proc_handle);
            }
        }
    });
}
