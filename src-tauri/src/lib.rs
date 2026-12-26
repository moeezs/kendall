mod background;
mod home;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(home::KendallHome::default())
        .on_window_event(background::on_window_event)
        .invoke_handler(tauri::generate_handler![
            background::keep_running,
            home::allow_kendall_home,
            home::move_into_folder,
            home::copy_into_dump,
            home::return_to_dump,
            home::move_kendall_home,
            home::trash_project,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(background::on_run_event);
}
