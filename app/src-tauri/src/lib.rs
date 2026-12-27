mod update;

use serde_json::{json, Value};
use std::env;
use std::ffi::{OsStr, OsString};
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
    if let Ok(val) = env::var("HOME") {
        if !val.trim().is_empty() {
            return PathBuf::from(val);
        }
    }
    #[cfg(windows)]
    {
        if let Ok(val) = env::var("USERPROFILE") {
            if !val.trim().is_empty() {
                return PathBuf::from(val);
            }
        }
        if let Ok(homepath) = env::var("HOMEPATH") {
            if !homepath.trim().is_empty() {
                let drive = env::var("HOMEDRIVE").unwrap_or_default();
                return PathBuf::from(format!("{drive}{homepath}"));
            }
        }
    }
    PathBuf::from("/")
}

fn format_stripped_with_tilde(stripped: &Path) -> String {
    if stripped.as_os_str().is_empty() {
        return "~".to_string();
    }
    let rel = stripped.to_string_lossy().replace('\\', "/");
    format!("~/{}", rel.trim_start_matches('/'))
}

fn display_with_tilde(path: &Path) -> String {
    let home = home_dir();
    if let Ok(stripped) = path.strip_prefix(&home) {
        return format_stripped_with_tilde(stripped);
    }
    path.display().to_string()
}

fn resolve_repo_dir() -> (PathBuf, String) {
    if let Ok(raw) = env::var("RIB_REPO") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let expanded = if let Some(rest) = trimmed
                .strip_prefix("~/")
                .or_else(|| trimmed.strip_prefix("~\\"))
            {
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

fn uv_binary_filename() -> &'static str {
    if cfg!(windows) {
        "uv.exe"
    } else {
        "uv"
    }
}

fn extra_path_dirs(home: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(target_os = "macos")]
    {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    dirs.push(home.join(".local").join("bin"));
    dirs.push(home.join(".cargo").join("bin"));
    dirs
}

fn find_uv_binary() -> Result<PathBuf, String> {
    let home = home_dir();
    let uv_name = uv_binary_filename();

    for dir in extra_path_dirs(&home) {
        let cand = dir.join(uv_name);
        if cand.is_file() {
            return Ok(cand);
        }
    }

    if let Ok(path_var) = env::var("PATH") {
        for dir in env::split_paths(&path_var) {
            let cand = dir.join(uv_name);
            if cand.is_file() {
                return Ok(cand);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        Err("/opt/homebrew/bin/uv".to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err(uv_name.to_string())
    }
}

fn build_child_path_from(home: &Path, existing: Option<&OsStr>) -> OsString {
    let mut dirs = extra_path_dirs(home);
    if let Some(raw) = existing {
        if !raw.is_empty() {
            dirs.extend(env::split_paths(raw));
        }
    }
    env::join_paths(&dirs).unwrap_or_else(|_| existing.unwrap_or_default().to_os_string())
}

fn build_child_path() -> OsString {
    let home = home_dir();
    let existing = env::var_os("PATH");
    build_child_path_from(&home, existing.as_deref())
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

fn bundled_engine_filename() -> &'static str {
    if cfg!(windows) {
        "rib-engine.exe"
    } else {
        "rib-engine"
    }
}

#[cfg(windows)]
fn configure_no_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn configure_no_window(_cmd: &mut Command) {}

fn find_bundled_engine(app: &AppHandle) -> Option<PathBuf> {
    let res_dir = app.path().resource_dir().ok()?;
    let bin = res_dir.join("engine").join(bundled_engine_filename());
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

    configure_no_window(&mut cmd);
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

/// Starts the engine and remembers why if that does not work.
fn start_engine(app: &AppHandle) {
    if let Err((_code, path)) = spawn_engine(app) {
        let state = app.state::<EngineState>();
        let mut guard = state.inner.lock().unwrap();
        *guard = EngineStatus::NotFound { path };
    }
}

/// Ends the engine on purpose: no "engine-exited" event follows.
fn stop_engine(app: &AppHandle) {
    let state = app.state::<EngineState>();
    let mut guard = state.inner.lock().unwrap();
    if let EngineStatus::Running(ref mut proc_handle) = *guard {
        stop_existing_process(proc_handle);
        *guard = EngineStatus::NotReady;
    }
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
        // Every external link in the app opens through its own handler; the
        // plugin's injected click listener would be a second way to open it.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(EngineState::new())
        .manage(update::PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            engine_request,
            engine_restart,
            update::app_update_supported,
            update::app_update_download,
            update::app_update_apply
        ])
        .setup(|app| {
            start_engine(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Rib Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            stop_engine(app_handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bundled_engine_filename() {
        if cfg!(windows) {
            assert_eq!(bundled_engine_filename(), "rib-engine.exe");
            assert_eq!(uv_binary_filename(), "uv.exe");
        } else {
            assert_eq!(bundled_engine_filename(), "rib-engine");
            assert_eq!(uv_binary_filename(), "uv");
        }
    }

    #[test]
    fn test_build_child_path() {
        let home = PathBuf::from("/tmp/fake-home");
        let existing = env::join_paths([PathBuf::from("/custom/bin")]).unwrap();
        let combined = build_child_path_from(&home, Some(existing.as_os_str()));
        let parsed: Vec<PathBuf> = env::split_paths(&combined).collect();

        assert!(parsed.contains(&home.join(".local").join("bin")));
        assert!(parsed.contains(&home.join(".cargo").join("bin")));
        assert_eq!(parsed.last(), Some(&PathBuf::from("/custom/bin")));

        if cfg!(target_os = "macos") {
            assert!(parsed.contains(&PathBuf::from("/opt/homebrew/bin")));
        } else {
            assert!(!parsed.contains(&PathBuf::from("/opt/homebrew/bin")));
        }
    }

    #[test]
    fn test_format_stripped_with_tilde() {
        assert_eq!(format_stripped_with_tilde(Path::new("")), "~");
        assert_eq!(
            format_stripped_with_tilde(Path::new("Developer/rib")),
            "~/Developer/rib"
        );
        assert_eq!(
            format_stripped_with_tilde(Path::new(r"Developer\rib")),
            "~/Developer/rib"
        );
    }
}
