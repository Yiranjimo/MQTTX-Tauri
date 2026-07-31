mod mqtt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(mqtt::MqttState::default())
        .invoke_handler(tauri::generate_handler![
            mqtt::mqtt_connect,
            mqtt::mqtt_disconnect,
            mqtt::mqtt_publish,
            mqtt::mqtt_subscribe,
            mqtt::mqtt_unsubscribe,
            mqtt::mqtt_connected_ids,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
