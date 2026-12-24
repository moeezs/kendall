mod bot;
mod home;

use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(home::HomeState::default())
        .manage(bot::Bot::default())
        .invoke_handler(tauri::generate_handler![
            home::allow_kendall_home,
            home::move_into_folder,
            home::trash_project,
            bot::server_script_path,
            bot::bot_status,
            bot::start_bot,
            bot::stop_bot,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<bot::Bot>().stop();
            }
        });
}
