//! Self-update (contract 11.8). The updater plugin does the work: it reads
//! `latest.json` from the newest GitHub release and only installs files whose
//! signature fits the public key in `tauri.conf.json`. The frontend can neither
//! name an address nor a file.

use std::sync::Mutex;

use serde_json::json;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// A downloaded and verified update, waiting for the user's click on "restart".
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<(Update, Vec<u8>)>>);

/// A development build never replaces itself. On Linux only the AppImage can.
fn supported(debug: bool, linux: bool, appimage: bool) -> bool {
    !debug && (!linux || appimage)
}

#[tauri::command]
pub fn app_update_supported() -> bool {
    supported(
        cfg!(debug_assertions),
        cfg!(target_os = "linux"),
        std::env::var_os("APPIMAGE").is_some(),
    )
}

/// Looks for the update, downloads it and checks its signature. Nothing is
/// installed yet. Errors are fixed codes, the details only go to the app log.
#[tauri::command]
pub async fn app_update_download(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<String, String> {
    if !app_update_supported() {
        return Err("update_unsupported".into());
    }
    let failed = |code: &str, err: tauri_plugin_updater::Error| {
        eprintln!("[rib-update] {code}: {err}");
        code.to_string()
    };
    let update = app
        .updater()
        .map_err(|e| failed("update_check_failed", e))?
        .check()
        .await
        .map_err(|e| failed("update_check_failed", e))?
        .ok_or_else(|| "update_not_found".to_string())?;

    let progress = app.clone();
    let mut downloaded: u64 = 0;
    let bytes = update
        .download(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = progress.emit(
                    "update-progress",
                    json!({ "downloaded": downloaded, "total": total }),
                );
            },
            || {},
        )
        .await
        .map_err(|e| failed("update_download_failed", e))?;

    let version = update.version.clone();
    *pending.0.lock().unwrap() = Some((update, bytes));
    Ok(version)
}

/// Stops the engine (on Windows its files are locked while it runs), installs
/// and starts Rib again. On Windows the installer ends the app itself.
#[tauri::command]
pub fn app_update_apply(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<(), String> {
    let Some((update, bytes)) = pending.0.lock().unwrap().take() else {
        return Err("update_not_found".into());
    };
    crate::stop_engine(&app);
    if let Err(err) = update.install(&bytes) {
        eprintln!("[rib-update] update_install_failed: {err}");
        *pending.0.lock().unwrap() = Some((update, bytes));
        crate::start_engine(&app);
        return Err("update_install_failed".into());
    }
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::supported;

    #[test]
    fn only_a_release_build_updates_itself_and_on_linux_only_the_appimage() {
        assert!(supported(false, false, false));
        assert!(supported(false, true, true));
        assert!(!supported(false, true, false));
        assert!(!supported(true, false, false));
    }
}
