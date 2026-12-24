mod home;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(home::KendallHome::default())
        .invoke_handler(tauri::generate_handler![
            home::allow_kendall_home,
            home::move_into_folder,
            home::copy_into_dump,
            home::return_to_dump,
            home::move_kendall_home,
            home::trash_project,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
