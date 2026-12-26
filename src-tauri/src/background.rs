//! Keeps Kendall running in the menu bar while its window is closed. The icon being there is what turns this on.

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, Window, WindowEvent};

const TRAY: &str = "kendall";

#[tauri::command]
pub fn keep_running(app: AppHandle, on: bool) -> tauri::Result<()> {
    if !on {
        app.remove_tray_by_id(TRAY);
    } else if app.tray_by_id(TRAY).is_none() {
        let open = MenuItem::with_id(&app, "open", "Open Kendall", true, None::<&str>)?;
        let quit = MenuItem::with_id(&app, "quit", "Quit Kendall", true, None::<&str>)?;
        TrayIconBuilder::with_id(TRAY)
            .icon(tauri::include_image!("icons/tray.png"))
            .icon_as_template(true)
            .tooltip("Kendall")
            .menu(&Menu::with_items(&app, &[&open, &quit])?)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => show_window(app),
                "quit" => app.exit(0),
                _ => {}
            })
            .build(&app)?;
    }
    Ok(())
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if window.app_handle().tray_by_id(TRAY).is_some() {
            api.prevent_close();
            // Hiding a full screen window can leave a black screen, so this only leaves full screen.
            let _ = if window.is_fullscreen().unwrap_or(false) {
                window.set_fullscreen(false)
            } else {
                window.hide()
            };
        }
    }
}

pub fn on_run_event(app: &AppHandle, event: RunEvent) {
    // A click on the Dock icon.
    if let RunEvent::Reopen { .. } = event {
        show_window(app);
    }
}
