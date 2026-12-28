#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod look;

use patchbay_core::{agent::changes, copies, Project, Store};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::Manager;

/// The name of the app's folder, as in tauri.conf.json. It holds the browser's profile.
const APP: &str = "app.patchbay.desktop";

/// Sorts out runs that were going on when the app was closed. Only the first
/// window may do that: for a second one they are still going on.
fn tidy_up(store: &Store, dir: &Path) -> Option<std::fs::File> {
    let only = std::fs::File::create(dir.join("patchbay.lock")).ok()?;
    only.try_lock().ok()?;
    for run in store.close_interrupted_runs().unwrap_or_default() {
        let project =
            store
                .run_owner(run)
                .and_then(|(task, project)| match copies::place(store, task)? {
                    Some(copy) => Ok(copy),
                    None => Project::open(&store.project_path(project)?),
                });
        if let Ok(project) = project {
            let _ = changes::recover(store, &project, run);
        }
    }
    copies::sweep(store, &dir.join("copies"));
    Some(only)
}

fn main() {
    // Started as the launcher of protected commands: run one program, nothing else.
    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    if args.get(1).is_some_and(|a| a == "--run-low") {
        std::process::exit(patchbay_core::agent::command::run_low(&args[2..]));
    }
    let commands: Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync> =
        Box::new(tauri::generate_handler![
            commands::startup,
            commands::save_settings,
            commands::open_panel,
            commands::show_in_main,
            commands::list_projects,
            commands::pick_project,
            commands::open_sample,
            commands::open_project,
            commands::open_chats,
            commands::all_tasks,
            commands::make_project,
            commands::open_starter,
            commands::settle_chat,
            commands::forget_project,
            commands::save_workspace,
            commands::list_tasks,
            commands::save_task,
            commands::delete_task,
            commands::project_overview,
            commands::file_info,
            commands::ollama_status,
            commands::open_ollama_download,
            commands::open_itch,
            commands::pc_memory,
            commands::list_folder,
            commands::index_files,
            commands::read_file,
            commands::write_file,
            commands::create_file,
            commands::create_folder,
            commands::rename_entry,
            commands::delete_entry,
            commands::run_task,
            commands::fork_task,
            commands::search_messages,
            commands::stop_run,
            commands::answer_step,
            commands::say_to_run,
            commands::set_run_mode,
            commands::preview_address,
            commands::preview_outside,
            commands::knobs,
            commands::set_knob,
            commands::moods,
            commands::set_mood,
            commands::plays,
            commands::clear_scores,
            commands::things,
            commands::open_things,
            commands::page_alone,
            commands::save_page,
            commands::save_clip,
            commands::show_saved,
            commands::hurry_run,
            commands::task_history,
            commands::undo_run,
            commands::allowed_commands,
            commands::forget_command,
            commands::model_view,
            commands::make_room,
            commands::label_task,
            commands::project_instructions,
            commands::save_instructions,
            commands::can_update,
            commands::look_for_update,
            commands::install_update,
            commands::copy_view,
            commands::bring_back,
            commands::discard_copy,
            commands::own_commands,
            commands::save_own_command,
            commands::memories,
            commands::save_picture,
            commands::picture,
            commands::skills,
            commands::list_connectors,
            commands::save_connector,
            commands::enable_connector,
            commands::remove_connector,
            commands::try_connector,
            commands::prompts,
            commands::save_prompt,
            commands::remove_prompt,
            commands::add_memory,
            commands::set_memory,
            commands::remove_memory,
            commands::usage,
            commands::clear_usage,
            commands::space,
            commands::clear_copies,
            commands::open_data_folder,
            commands::loaded_models,
            commands::ollama_alive,
            commands::task_changes,
            commands::drop_part,
            commands::undo_task,
            commands::go_to_version,
            commands::library,
            commands::picture_before,
            commands::list_programs,
            commands::close_program,
            commands::stop_programs,
            commands::end_command,
            commands::save_project_key,
            commands::open_terminal,
            commands::write_terminal,
            commands::resize_terminal,
            commands::seen_terminal,
            commands::close_terminal,
            commands::project_picture,
            commands::open_program,
            commands::unload_model,
            commands::git_state,
            commands::git_change,
            commands::git_commit,
            commands::git_init,
            commands::git_away,
            commands::git_connect,
            commands::git_push,
            commands::git_branches,
            commands::git_switch,
            commands::list_services,
            commands::connect_service,
            commands::refresh_service,
            commands::service_rules,
            commands::service_account,
            commands::usage_today,
            commands::usage_tasks,
            commands::model_records,
            commands::remove_service,
            commands::set_local_only,
            commands::open_service_page,
            commands::sign_in_openrouter,
            commands::sign_in_chatgpt,
            commands::chatgpt_account,
            commands::cancel_sign_in,
            commands::connect_online,
            commands::sign_in_connector,
            commands::save_program_key,
            commands::open_program_page,
            commands::point_to_program,
            commands::agree_to_search,
            commands::set_protected_commands,
            commands::rename_thing,
            commands::copy_thing,
            commands::can_delete_thing,
            commands::delete_thing,
        ]);
    // Before the first window: afterwards the browser holds the file.
    let profile = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
        .map(PathBuf::from)
        .or_else(|| Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join(APP)));
    if let Some(profile) = profile {
        patchbay_core::typed::forget(&profile);
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Lets tests and portable setups keep their data somewhere else.
            let dir = match std::env::var_os("PATCHBAY_DATA_DIR") {
                Some(dir) => PathBuf::from(dir),
                None => app.path().app_local_data_dir()?,
            };
            // A failure here is shown in the window instead of closing the app.
            let store = Store::open(&dir.join("patchbay.db"));
            let only = store.as_ref().ok().and_then(|s| tidy_up(s, &dir));
            let kept = patchbay_core::kept::Kept::new(dir.join("play"));
            app.manage(commands::AppState {
                store: store.map(|s| Arc::new(Mutex::new(s))),
                dir,
                active: Mutex::default(),
                programs: Arc::default(),
                connectors: Arc::default(),
                terminals: Arc::default(),
                previews: patchbay_core::preview::Previews::new(kept),
                saved: Mutex::default(),
                _only: only,
            });
            Ok(())
        })
        .invoke_handler(move |invoke| {
            // A page that is only looked at was written by a model. Tauri keeps
            // it out already, because its address is not ours; this is the second lock.
            if look::is_window(invoke.message.webview_ref().label()) {
                invoke.resolver.reject("not from here");
                return true;
            }
            commands(invoke)
        })
        // The windows with parts of the side panel go when the main one goes.
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                for (_, other) in window.app_handle().webview_windows() {
                    let _ = other.destroy();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("the application window could not be started");
}
