//! Everything the interface may ask for. The interface is not trusted: it names
//! a project by id and a file by relative path, and the core validates both.

use patchbay_core::{
    agent::{
        self, branch,
        changes::{self, Moved, Net},
        context::{self, Parts, Wishes},
        options::{Closed, Options},
        programs::{Programs, View},
        provider::{split, Message, Provider},
        record::{FileDiff, History, Run},
        Answer, Control, Job, Live, Update,
    },
    auto, browser, chatgpt,
    connectors::{self, Connector, Connectors},
    copies, envfile,
    files::{self, FileIndex, Listing, TextFile, WriteRequest},
    fits, git,
    kept::{self, Plays, Size},
    keys::Keys,
    knobs::{self, Knob},
    memory::{Author, Memory},
    ollama, onefile,
    openai::Account,
    overview::{self, FileInfo, Overview},
    pictures, preview,
    prompts::{self, Prompt},
    providers::{self, Known, Setup, ROUTER},
    remote, sample,
    search::Found,
    signin,
    skills::{self, Skill},
    starters,
    store::Moment,
    store::{ProjectRow, Task, TaskInput},
    terminal::{self, Terminals},
    toolbox,
    updates::{self, Update as Newer},
    usage::{ModelRecord, Space, TaskUse, Today, UsageRow},
    Error, ErrorCode, Project, Result, Store,
};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
};
use tauri::{
    ipc::{Channel, InvokeBody, InvokeResponseBody, Request},
    AppHandle, Emitter, Manager, State, WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;

/// Interface state includes task drafts but is still small; a larger value means something is wrong.
const MAX_STATE_BYTES: usize = 2 * 1024 * 1024;

/// A run that is going on.
pub struct Active {
    task: i64,
    project: i64,
    /// It works in a copy of the project, not in the project itself.
    copy: bool,
    /// It may change files. While planning it only looks.
    writes: bool,
    /// Its model runs on this PC.
    local: bool,
    control: Arc<Control>,
}

/// Runs at the same time. More would get in each other's way at the free
/// services, which allow only so many requests a minute.
const MOST_RUNS: usize = 3;

pub struct AppState {
    pub store: Result<Arc<Mutex<Store>>>,
    pub dir: PathBuf,
    pub active: Mutex<Vec<Active>>,
    /// Servers and the like that the agent started. They end with the app.
    pub programs: Arc<Programs>,
    /// Connectors (MCP) that are running. They end with the app.
    pub connectors: Arc<Connectors>,
    /// The user's own terminals. They end with the app.
    pub terminals: Arc<Terminals>,
    /// Web pages of projects, shown inside the app.
    pub previews: preview::Previews,
    /// What was saved for a friend since the app started. Only these are shown.
    pub saved: Mutex<Vec<PathBuf>>,
    /// Held while the app is open, so a second window knows about the first.
    pub _only: Option<std::fs::File>,
}

impl AppState {
    fn store(&self) -> Result<MutexGuard<'_, Store>> {
        let store = self.store.as_ref().map_err(Clone::clone)?;
        Ok(store.lock().unwrap_or_else(|e| e.into_inner()))
    }

    fn active(&self) -> MutexGuard<'_, Vec<Active>> {
        self.active.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn control(&self, task: i64) -> Result<Arc<Control>> {
        self.active()
            .iter()
            .find(|a| a.task == task)
            .map(|a| a.control.clone())
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "This task is not running any more."))
    }

    fn keys(&self) -> Keys {
        Keys::new(self.dir.join("keys"))
    }

    fn shared(&self) -> Result<Arc<Mutex<Store>>> {
        Ok(self.store.as_ref().map_err(Clone::clone)?.clone())
    }

    /// The folder a task works in: its own copy, or the project. Only while
    /// nobody else is changing files there.
    fn settled(&self, id: i64, task: i64) -> Result<Project> {
        self.resting(task)?;
        let store = self.store()?;
        store.task(id, task)?;
        let copy = copies::place(&store, task)?;
        drop(store);
        match copy {
            Some(copy) => Ok(copy),
            None => {
                self.idle(id)?;
                self.project(id)
            }
        }
    }

    /// The folder a task works in, to look at.
    fn place(&self, id: i64, task: i64) -> Result<Project> {
        let copy = copies::place(&*self.store()?, task)?;
        copy.map_or_else(|| self.project(id), Ok)
    }

    /// The same for a page that is looked at, with or without its task.
    fn page_of(&self, id: i64, task: Option<i64>) -> Result<Project> {
        let Some(task) = task else {
            return self.project(id);
        };
        let copy = copies::place_in(&*self.store()?, id, task)?;
        copy.map_or_else(|| self.project(id), Ok)
    }

    /// The files the user closed. Read from what is saved, not from what the
    /// window says at this moment.
    fn closed(&self) -> Result<Vec<String>> {
        Ok(preview::closed_in(self.store()?.setting("ui")?.as_deref()))
    }

    fn resting(&self, task: i64) -> Result<()> {
        if self.active().iter().any(|a| a.task == task) {
            return Err(Error::new(
                ErrorCode::Invalid,
                "The agent is working on this task. Stop it first.",
            ));
        }
        Ok(())
    }

    fn ended(&self, task: i64) {
        self.active().retain(|a| a.task != task);
    }

    /// Ends what still uses a task's copy, so that Windows can remove it.
    fn leave_copy(&self, task: i64) -> Result<()> {
        let copy = copies::place(&*self.store()?, task);
        if let Ok(Some(copy)) = copy {
            self.programs.stop_task(task);
            self.connectors.stop_in(&copy);
        }
        Ok(())
    }

    /// For what must not happen while the agent is working in the project itself.
    fn idle(&self, project: i64) -> Result<()> {
        if self
            .active()
            .iter()
            .any(|a| a.project == project && !a.copy)
        {
            return Err(Error::new(
                ErrorCode::Invalid,
                "The agent is working in this project. Stop it first.",
            ));
        }
        Ok(())
    }

    /// For what must not change under a run, whatever project it is in.
    fn quiet(&self) -> Result<()> {
        if !self.active().is_empty() {
            return Err(Error::new(
                ErrorCode::Invalid,
                "A running task may be using this. Stop the task first, or wait until it is done.",
            ));
        }
        Ok(())
    }

    /// Refuses while a task runs, if this service is connected already.
    fn unused(&self, service: &str) -> Result<()> {
        let connected = self.store()?.providers()?.iter().any(|v| v.id == service);
        if connected {
            self.quiet()?;
        }
        Ok(())
    }

    /// The folder of a project. Chats without a folder have none, so whatever
    /// the interface asks to do with files there ends here.
    fn project(&self, id: i64) -> Result<Project> {
        let store = self.store()?;
        if store.is_chats(id)? {
            return Err(Error::new(
                ErrorCode::Invalid,
                "This chat has no folder. Make a project first.",
            ));
        }
        let path = store.project_path(id)?;
        drop(store);
        Project::open(&path)
    }

    /// The empty room chats without a folder run in.
    fn chat_room(&self) -> Result<PathBuf> {
        let room = self.dir.join("chats");
        std::fs::create_dir_all(&room)?;
        Ok(room)
    }

    fn is_chats(&self, id: i64) -> Result<bool> {
        self.store()?.is_chats(id)
    }
}

#[derive(Serialize)]
pub struct Startup {
    /// Go on in the chats without a folder, because the user was there last.
    chats: bool,
    settings: Option<String>,
    projects: Vec<ProjectRow>,
    version: &'static str,
    data_dir: String,
}

#[derive(Serialize)]
pub struct OpenedProject {
    id: i64,
    name: String,
    path: String,
    workspace: Option<String>,
    /// Chats without a folder.
    chats: bool,
}

fn check_size(json: &str) -> Result<()> {
    if json.len() > MAX_STATE_BYTES {
        return Err(Error::new(ErrorCode::Invalid, "That is too much to save."));
    }
    Ok(())
}

fn open(state: &AppState, path: &Path) -> Result<OpenedProject> {
    let project = Project::open(path)?;
    let root = project.root();
    let store = state.store()?;
    let id = store.touch_project(root)?;
    Ok(OpenedProject {
        id,
        name: root
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        path: root.to_string_lossy().into_owned(),
        workspace: store.workspace(id)?,
        chats: false,
    })
}

/// Chats without a folder.
#[tauri::command(async)]
pub fn open_chats(state: State<'_, AppState>) -> Result<OpenedProject> {
    let room = state.chat_room()?;
    let store = state.store()?;
    let id = store.chats(&room)?;
    Ok(OpenedProject {
        id,
        name: "Chats".into(),
        path: String::new(),
        workspace: store.workspace(id)?,
        chats: true,
    })
}

#[derive(Serialize)]
pub struct Anywhere {
    project: i64,
    /// It is a chat without a folder.
    chat: bool,
    task: Task,
}

/// The newest conversations of all projects, for the list on the left.
#[tauri::command(async)]
pub fn all_tasks(state: State<'_, AppState>) -> Result<Vec<Anywhere>> {
    let all = state.store()?.all_tasks()?;
    Ok(all
        .into_iter()
        .map(|(project, chat, task)| Anywhere {
            project,
            chat,
            task,
        })
        .collect())
}

/// A folder of its own for something new, in the user's documents. With
/// `chat`, that chat goes on there. The interface gives a name, never a place.
#[tauri::command(async)]
pub fn make_project(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    chat: Option<i64>,
) -> Result<OpenedProject> {
    if let Some(chat) = chat {
        state.resting(chat)?;
    }
    let home = new_home(&app, &state)?;
    let folder = sample::new_folder(&home, &name)?;
    let opened = open(&state, &folder)?;
    if let Some(chat) = chat {
        state.store()?.settle_chat(chat, opened.id)?;
    }
    Ok(opened)
}

#[derive(Serialize)]
pub struct OpenedStarter {
    #[serde(flatten)]
    project: OpenedProject,
    /// The copy that was opened is no longer as the starter wrote it.
    changed: bool,
}

/// A small thing that already works, in a folder of its own. Opening it again
/// goes back there; `fresh` asks for one that nobody changed.
#[tauri::command(async)]
pub fn open_starter(
    app: AppHandle,
    state: State<'_, AppState>,
    starter: String,
    fresh: Option<bool>,
) -> Result<OpenedStarter> {
    let recent: Vec<PathBuf> = state
        .store()?
        .projects()?
        .into_iter()
        .map(|p| p.path.into())
        .collect();
    let home = new_home(&app, &state)?;
    let found = starters::open(&home, &starter, fresh.unwrap_or(false), &recent)?;
    Ok(OpenedStarter {
        project: open(&state, &found.folder)?,
        changed: found.changed,
    })
}

/// Tests keep everything in a folder of their own and never see a dialog.
fn in_tests() -> bool {
    std::env::var_os("PATCHBAY_DATA_DIR").is_some()
}

/// Where new projects are made: Documents, or beside the data in tests.
fn new_home(app: &AppHandle, state: &AppState) -> Result<PathBuf> {
    if in_tests() {
        return Ok(state.dir.join("projects"));
    }
    let documents = app.path().document_dir().map_err(|_| {
        Error::new(
            ErrorCode::NotFound,
            "Windows did not say where your documents are. Choose a folder instead.",
        )
    })?;
    Ok(documents.join("Straycode"))
}

/// A chat without a folder goes on in a project the user has.
#[tauri::command(async)]
pub fn settle_chat(state: State<'_, AppState>, chat: i64, project: i64) -> Result<()> {
    state.resting(chat)?;
    state.project(project)?;
    state.store()?.settle_chat(chat, project)?;
    Ok(())
}

/// The suites for people who code begin with their tools in sight.
fn first_settings() -> Option<String> {
    std::env::var_os("PATCHBAY_CODER").map(|_| r#"{"coder":true,"chosen":true,"since":11}"#.into())
}

#[tauri::command(async)]
pub fn startup(state: State<'_, AppState>) -> Result<Startup> {
    let store = state.store()?;
    Ok(Startup {
        chats: store.last_in_chats()?,
        settings: store.setting("ui")?.or_else(first_settings),
        projects: store.projects()?,
        version: env!("CARGO_PKG_VERSION"),
        data_dir: state.dir.to_string_lossy().into_owned(),
    })
}

#[tauri::command(async)]
pub fn save_settings(app: AppHandle, state: State<'_, AppState>, json: String) -> Result<()> {
    check_size(&json)?;
    state.store()?.set_setting("ui", &json)?;
    // Panels in windows of their own look like the main one.
    let _ = app.emit("settings", json);
    Ok(())
}

const PANELS: [&str; 4] = ["live", "changes", "map", "background"];
const MOST_WINDOWS: usize = 6;

/// Shows a part of the side panel in a window of its own. The window gets the
/// same page as the main one, told by the core what to show: a name from a
/// fixed list and two numbers, never an address or a script from outside.
#[tauri::command(async)]
pub fn open_panel(
    app: AppHandle,
    state: State<'_, AppState>,
    panel: String,
    id: i64,
    task: Option<i64>,
) -> Result<()> {
    if !PANELS.contains(&panel.as_str()) {
        return Err(Error::new(ErrorCode::Invalid, "There is no such panel."));
    }
    state.project(id)?;
    if let Some(task) = task {
        state.store()?.task(id, task)?;
    }
    let label = format!("panel-{panel}-{id}-{}", task.unwrap_or(0));
    if let Some(open) = app.get_webview_window(&label) {
        let _ = open.unminimize();
        let _ = open.set_focus();
        return Ok(());
    }
    if app.webview_windows().len() > MOST_WINDOWS {
        return Err(Error::new(
            ErrorCode::Invalid,
            format!("{MOST_WINDOWS} windows are open already. Close one first."),
        ));
    }
    // The name is one of ours and the rest are numbers, so nothing can break out.
    let shown = format!(
        r#"{{"panel":"{panel}","project":{id},"task":{}}}"#,
        task.map_or("null".into(), |t| t.to_string())
    );
    tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("index.html".into()))
        .title("Straycode")
        .inner_size(760.0, 820.0)
        .min_inner_size(420.0, 360.0)
        .decorations(false)
        .disable_drag_drop_handler()
        .general_autofill_enabled(false)
        .background_color(tauri::window::Color(26, 26, 26, 255))
        .initialization_script(format!("window.__STRAYCODE_PANEL__ = {shown};"))
        .build()
        .map_err(|e| {
            Error::new(
                ErrorCode::Io,
                format!("The window could not be opened: {e}"),
            )
        })?;
    Ok(())
}

/// A panel in its own window has no editor and no conversation: the main window
/// shows the file or the task.
#[tauri::command(async)]
pub fn show_in_main(app: AppHandle, path: Option<String>, task: Option<i64>) -> Result<()> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.set_focus();
        let _ = app.emit_to("main", "show", (path, task));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn list_projects(state: State<'_, AppState>) -> Result<Vec<ProjectRow>> {
    state.store()?.projects()
}

/// The folder comes from the native dialog, never from the interface.
#[tauri::command(async)]
pub fn pick_project(app: AppHandle, state: State<'_, AppState>) -> Result<Option<OpenedProject>> {
    let Some(picked) = app
        .dialog()
        .file()
        .set_title("Choose a project folder")
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|_| Error::forbidden("That kind of location cannot be a project."))?;
    open(&state, &path).map(Some)
}

#[tauri::command(async)]
pub fn open_sample(state: State<'_, AppState>) -> Result<OpenedProject> {
    let path = sample::ensure(&state.dir)?;
    open(&state, &path)
}

#[tauri::command(async)]
pub fn open_project(state: State<'_, AppState>, id: i64) -> Result<OpenedProject> {
    let path = state.store()?.project_path(id)?;
    open(&state, &path)
}

#[tauri::command(async)]
pub fn forget_project(state: State<'_, AppState>, id: i64) -> Result<()> {
    if state.active().iter().any(|a| a.project == id) {
        return Err(Error::new(
            ErrorCode::Invalid,
            "The agent is working in this project. Stop it first.",
        ));
    }
    state.programs.stop(id, None);
    state.terminals.stop(id);
    let tasks: Vec<i64> = {
        let all = state.store()?.tasks(id)?;
        all.into_iter().filter(|t| t.copy).map(|t| t.id).collect()
    };
    for task in tasks {
        state.leave_copy(task)?;
        copies::discard(&*state.store()?, task)?;
    }
    state.store()?.forget_project(id)
}

#[tauri::command(async)]
pub fn save_workspace(state: State<'_, AppState>, id: i64, json: String) -> Result<()> {
    check_size(&json)?;
    state.store()?.set_workspace(id, &json)
}

#[tauri::command(async)]
pub fn list_tasks(state: State<'_, AppState>, id: i64) -> Result<Vec<Task>> {
    state.store()?.tasks(id)
}

#[tauri::command(async)]
pub fn save_task(
    state: State<'_, AppState>,
    id: i64,
    task: Option<i64>,
    input: TaskInput,
) -> Result<Task> {
    state.store()?.save_task(id, task, &input)
}

#[tauri::command(async)]
pub fn project_overview(state: State<'_, AppState>, id: i64) -> Result<Overview> {
    Ok(overview::overview(&state.project(id)?))
}

#[tauri::command(async)]
pub fn file_info(state: State<'_, AppState>, id: i64, paths: Vec<String>) -> Result<Vec<FileInfo>> {
    Ok(overview::file_info(&state.project(id)?, &paths))
}

#[tauri::command(async)]
pub fn delete_task(state: State<'_, AppState>, id: i64, task: i64) -> Result<()> {
    state.resting(task)?;
    state.store()?.task(id, task)?;
    state.leave_copy(task)?;
    let store = state.store()?;
    copies::discard(&store, task)?;
    store.delete_task(id, task)
}

#[tauri::command(async)]
pub fn ollama_status() -> ollama::Status {
    ollama::status(ollama::local())
}

/// Opens one fixed page in the default browser. The interface cannot pass an address.
#[tauri::command(async)]
pub fn open_ollama_download() -> Result<()> {
    const PAGE: &str = "https://ollama.com/download";
    browser::open(PAGE)
}

/// Opens the page for a new game at itch.io, for a user who wants to show one
/// to somebody with a phone. Nothing is sent: they choose the file there.
#[tauri::command(async)]
pub fn open_itch() -> Result<()> {
    const PAGE: &str = "https://itch.io/game/new";
    browser::open(PAGE)
}

#[derive(serde::Serialize)]
pub struct PcMemory {
    total: u64,
    gpu: u64,
}

/// How much memory this PC and its graphics card have, to say honestly what a
/// model here could do. Zero when Windows does not say.
#[tauri::command(async)]
pub fn pc_memory() -> PcMemory {
    fits::pc().map_or(PcMemory { total: 0, gpu: 0 }, |p| PcMemory {
        total: p.total,
        gpu: p.gpu,
    })
}

#[tauri::command(async)]
pub fn list_folder(state: State<'_, AppState>, id: i64, path: String) -> Result<Listing> {
    files::list(&state.project(id)?, &path)
}

#[tauri::command(async)]
pub fn index_files(state: State<'_, AppState>, id: i64) -> Result<FileIndex> {
    files::index(&state.project(id)?)
}

#[tauri::command(async)]
pub fn read_file(state: State<'_, AppState>, id: i64, path: String) -> Result<TextFile> {
    files::read_text(&state.project(id)?, &path)
}

#[tauri::command(async)]
pub fn write_file(
    state: State<'_, AppState>,
    id: i64,
    path: String,
    request: WriteRequest,
) -> Result<String> {
    files::write_text(&state.project(id)?, &path, request)
}

#[tauri::command(async)]
pub fn create_file(state: State<'_, AppState>, id: i64, path: String) -> Result<()> {
    files::create_file(&state.project(id)?, &path)
}

#[tauri::command(async)]
pub fn create_folder(state: State<'_, AppState>, id: i64, path: String) -> Result<()> {
    files::create_folder(&state.project(id)?, &path)
}

#[tauri::command(async)]
pub fn rename_entry(
    state: State<'_, AppState>,
    id: i64,
    path: String,
    name: String,
) -> Result<String> {
    files::rename(&state.project(id)?, &path, &name)
}

#[tauri::command(async)]
pub fn delete_entry(state: State<'_, AppState>, id: i64, path: String) -> Result<()> {
    files::delete(&state.project(id)?, &path)
}

#[derive(Clone, Serialize)]
struct Event<'a> {
    task: i64,
    #[serde(flatten)]
    update: &'a Update<'a>,
}

/// An earlier message is replaced by the new one, see `branch.rs`.
#[derive(serde::Deserialize)]
pub struct RewindAsk {
    step: i64,
    /// Take back the file changes made since.
    undo: bool,
}

/// Finds words in what was said in this project's tasks.
#[tauri::command(async)]
pub fn search_messages(state: State<'_, AppState>, id: i64, query: String) -> Result<Vec<Found>> {
    state.store()?.search_messages(id, &query)
}

/// What goes to the agent with a start.
#[derive(serde::Deserialize)]
pub struct Said {
    /// Without one, a task starts with what it was written down with.
    message: Option<String>,
    #[serde(default)]
    pictures: Vec<String>,
    /// The message takes the place of an earlier one.
    rewind: Option<RewindAsk>,
}

/// Copies a conversation up to a step into a new task.
#[tauri::command(async)]
pub fn fork_task(state: State<'_, AppState>, id: i64, task: i64, before: i64) -> Result<Task> {
    let store = state.store()?;
    let task = store.task(id, task)?;
    branch::fork(&store, id, &task, before)
}

/// Starts the agent on a task, or lets it go on with a new message.
#[tauri::command(async)]
pub fn run_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    task: i64,
    options: Options,
    said: Said,
) -> Result<Run> {
    let task = state.store()?.task(id, task)?;
    let options = options.bounded();
    if options.protect {
        // The switch may have been moved a moment ago, or the app just started.
        ensure_protection(&state.dir)?;
    }
    let control = Arc::new(Control::default());
    let chats = state.is_chats(id)?;
    let writes = !chats && options.mode != agent::policy::Mode::Plan;
    let fresh;
    {
        let mut active = state.active();
        if active.iter().any(|a| a.task == task.id) {
            return Err(Error::new(
                ErrorCode::Invalid,
                "The agent is already working on this task.",
            ));
        }
        if active.len() >= MOST_RUNS {
            return Err(Error::new(
                ErrorCode::Invalid,
                format!(
                    "{MOST_RUNS} tasks are running already. Wait until one is done, or stop one."
                ),
            ));
        }
        let taken = active
            .iter()
            .any(|a| a.project == id && !a.copy && a.writes);
        fresh = !task.copy && writes && taken && !chats;
        active.push(Active {
            task: task.id,
            project: id,
            copy: task.copy || fresh,
            writes,
            local: false,
            control: control.clone(),
        });
    }
    let started = run_task_in(&app, &state, id, &task, options, said, control, fresh);
    if started.is_err() {
        state.ended(task.id);
    }
    started
}

/// The rest of `run_task`, once the task has its place among those running.
#[allow(clippy::too_many_arguments)]
fn run_task_in(
    app: &AppHandle,
    state: &State<'_, AppState>,
    id: i64,
    task: &Task,
    options: Options,
    said: Said,
    control: Arc<Control>,
    fresh: bool,
) -> Result<Run> {
    let Said {
        message,
        pictures,
        rewind,
    } = said;
    let (app, task) = (app.clone(), task.clone());
    let pictures_dir = state.dir.join("pictures");
    let store = state.shared()?;
    let programs = state.programs.clone();
    let connectors = state.connectors.clone();
    let connector_keys = state.keys();
    let chat = state.is_chats(id)?;
    let chosen = match task.model.as_deref() {
        Some(auto::AUTO) => {
            let text = message.as_deref().unwrap_or(&task.request);
            auto::open(&store, &state.keys(), text, options.context)
                .map(|a| Box::new(a) as Box<dyn Provider>)
        }
        model => providers::open(&store, &state.keys(), model.unwrap_or("")),
    };
    let provider = chosen?;
    if provider.local() {
        let mut active = state.active();
        if active.iter().any(|a| a.local && a.task != task.id) {
            return Err(Error::new(
                ErrorCode::Invalid,
                "Another task is using a model on this PC. Two at once could freeze it: wait, or choose an online model for this one.",
            ));
        }
        for a in active.iter_mut().filter(|a| a.task == task.id) {
            a.local = true;
        }
    }
    let project = if chat {
        Project::open(&state.chat_room()?)?
    } else if fresh {
        let copy = copies::make(&state.project(id)?, &state.dir.join("copies"), task.id)?;
        copies::keep(&*state.store()?, task.id, &copy)?;
        copy.project
    } else {
        state.place(id, task.id)?
    };
    let begun = (|| {
        let run = agent::begin(
            &store,
            &*provider,
            &task,
            &options,
            message.as_deref(),
            &pictures,
            rewind.as_ref().map(|r| branch::Rewind {
                step: r.step,
                undo: r.undo.then_some(&project),
            }),
        )?;
        if fresh {
            state.store()?.add_step(
                run.id,
                0,
                agent::record::Body::Note {
                    title: copies::TITLE.into(),
                    text: copies::NOTE.into(),
                },
            )?;
        }
        Ok(run)
    })();
    let run = match begun {
        Ok(run) => run,
        Err(e) => {
            if fresh {
                copies::discard(&*state.store()?, task.id)?;
            }
            return Err(e);
        }
    };
    let started = run.clone();
    // Free Auto may have used it and gone on elsewhere.
    let task_uses_router = run.model == auto::AUTO
        && state
            .store()?
            .providers()?
            .iter()
            .any(|p| p.id == ROUTER && !p.models.is_empty());
    let state_keys = state.keys();
    std::thread::spawn(move || {
        let number = task.id;
        // Started here, not before: a connector may take a while to start.
        let (offered, problems) = if options.mode == agent::policy::Mode::Plan {
            (Vec::new(), Vec::new())
        } else {
            let mut all = store
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .connectors()
                .unwrap_or_default();
            connectors::with_keys(&connector_keys, &mut all);
            let private = store
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .local_only()
                .unwrap_or(true);
            let shut: Vec<String> = all
                .iter()
                .filter(|c| private && c.online && c.enabled)
                .map(|c| format!("{}: {ONLY_HERE}", c.name))
                .collect();
            all.retain(|c| !(private && c.online));
            // A program on this PC could read files; a service elsewhere can't.
            all.retain(|c| !chat || c.online);
            // Engines join when a wish is about them, not with every run, and so
            // does searching once it was agreed to.
            let searches = searching_agreed(&store);
            all.retain(|c| {
                toolbox::link(&c.command).is_none()
                    && !(searches && c.command == toolbox::SEARCH.command)
            });
            let (offered, mut problems) = connectors.offer(&all, &project);
            problems.extend(shut);
            (offered, problems)
        };
        let emit = |update: Update| {
            let event = Event {
                task: number,
                update: &update,
            };
            let _ = app.emit("agent", event);
        };
        // A model of its own for helpers. If it can't be used now, they take the task's.
        let own = options.helper_model.clone().and_then(|model| {
            let provider = providers::open(&store, &state_keys, &model).ok()?;
            let longest = provider.check(&model).ok()?;
            let context = longest.map_or(options.context, |n| n.min(options.context.max(32_768)));
            let context = provider.room(&model, context).ok()?;
            Some((provider, model, context))
        });
        // A page it made is opened and looked at before it may say it is ready.
        let closed = options.closed.clone();
        let eyes = |page: &str| -> Result<agent::looked::Looked> {
            let seen = if page.contains("://") {
                // Something that runs: only a program started here for this project.
                let at = programs.page(&project, page, &control.stop)?;
                crate::look::look_running(&app, &at, &|| programs.owns(&project, &at))?
            } else {
                let state = app.state::<AppState>();
                let home = state.project(id)?;
                let address =
                    state
                        .previews
                        .address(project.clone(), home.root(), page, &closed)?;
                crate::look::look(&app, &address)?
            };
            // A page can write a key of the project into its messages.
            let hidden = envfile::Hidden::of(&project, "");
            let hide = |text: String| hidden.hide(&text, false, true);
            Ok(agent::looked::Looked {
                page: page.into(),
                picture: pictures::save_bytes(&pictures_dir, &seen.picture).ok(),
                title: hide(seen.title),
                errors: seen.errors.into_iter().map(hide).collect(),
                buttons: seen.buttons,
                dead: seen.dead,
                phone: seen.phone,
                blank: seen.blank,
                played: agent::looked::Played {
                    controls: seen.played.controls.into_iter().map(hide).collect(),
                    odd: seen.played.odd.into_iter().map(hide).collect(),
                    ..seen.played
                },
            })
        };
        let look = |words: &str, files: &[String], ask: bool| look_here(&store, words, files, ask);
        let known = |link: &'static toolbox::Link| {
            let (added, key) = connectors::known(&store, &connector_keys, link);
            let search = *link == toolbox::SEARCH;
            agent::tooling::Known {
                added,
                key,
                agreed: search && searching_agreed(&store),
                shut: search && private(&store),
            }
        };
        let connect = |link: &'static toolbox::Link,
                       stop: &agent::provider::Stop,
                       on: &mut dyn FnMut(&str)| {
            // Asked before as well; this is the last door to the internet.
            if remote::is_address(link.command)
                && !remote::is_on_this_pc(link.command)
                && private(&store)
            {
                return Err(Error::forbidden(ONLY_HERE));
            }
            connectors.join((&store, &connector_keys), link, &project, stop, on)
        };
        let ended = agent::go(
            Job {
                store: &store,
                project: &project,
                project_id: id,
                task,
                options,
                provider: &*provider,
                control: &control,
                programs: &programs,
                emit: &emit,
                connectors: &offered,
                pictures: &pictures_dir,
                connector_problems: &problems,
                chat,
                eyes: Some(&eyes),
                reach: Some(agent::tooling::Reach {
                    look: &look,
                    known: &known,
                    connect: &connect,
                }),
                helper: own
                    .as_ref()
                    .map(|(provider, model, context)| agent::HelperModel {
                        provider: &**provider,
                        model,
                        context: *context,
                    }),
            },
            run,
        );
        app.state::<AppState>().ended(number);
        // Told again once it is over, so the next step is possible at once.
        let problem = ended.as_ref().err().map(|e| e.message.clone());
        let _ = app.emit("agent-ended", (number, problem));
        // OpenRouter says how much is left. Nobody has to wait for that.
        let state = app.state::<AppState>();
        let used = ended
            .as_ref()
            .is_ok_and(|run| task_uses_router || split(&run.model).0 == Some(ROUTER));
        if used {
            if let Ok(account) = providers::account(&store, &state.keys(), ROUTER) {
                let _ = state.store().and_then(|s| s.set_account(ROUTER, &account));
            }
        }
        let _ = app.emit("usage", ());
    });
    Ok(started)
}

#[tauri::command(async)]
pub fn stop_run(state: State<'_, AppState>, task: i64) -> Result<()> {
    state.control(task)?.stop.stop();
    Ok(())
}

#[tauri::command(async)]
pub fn answer_step(state: State<'_, AppState>, task: i64, step: i64, answer: Answer) -> Result<()> {
    state.control(task)?.answer(step, answer);
    Ok(())
}

/// Ends the thoughts going on now, so the answer comes.
#[tauri::command(async)]
pub fn hurry_run(state: State<'_, AppState>, task: i64) -> Result<()> {
    state.control(task)?.hurry();
    Ok(())
}

/// Where the page of a project (or of a task's own copy) can be shown.
#[tauri::command(async)]
pub fn preview_address(
    state: State<'_, AppState>,
    id: i64,
    task: Option<i64>,
    page: String,
    closed: Vec<String>,
) -> Result<String> {
    let project = state.page_of(id, task)?;
    let home = state.project(id)?;
    state.previews.address(project, home.root(), &page, &closed)
}

/// The same page in the user's own browser.
#[tauri::command(async)]
pub fn preview_outside(
    state: State<'_, AppState>,
    id: i64,
    task: Option<i64>,
    page: String,
    closed: Vec<String>,
) -> Result<()> {
    browser::open(&preview_address(state, id, task, page, closed)?)
}

/// What can be changed by hand in a page of the project. Nothing is run for it.
#[tauri::command(async)]
pub fn knobs(state: State<'_, AppState>, id: i64, task: Option<i64>) -> Result<Vec<Knob>> {
    Ok(knobs::list(&state.page_of(id, task)?, &state.closed()?))
}

/// Writes one of these values into the page's file.
#[tauri::command(async)]
pub fn set_knob(
    state: State<'_, AppState>,
    id: i64,
    task: Option<i64>,
    knob: String,
    value: serde_json::Value,
) -> Result<()> {
    let project = match task {
        Some(task) => state.settled(id, task),
        None => state.idle(id).and_then(|()| state.project(id)),
    }?;
    knobs::set(&project, &state.closed()?, &knob, &value)
}

/// The moods a page has: "chill", "normal", "insane", or none.
#[tauri::command(async)]
pub fn moods(state: State<'_, AppState>, id: i64, task: Option<i64>) -> Result<Vec<knobs::Mood>> {
    Ok(knobs::moods(&state.page_of(id, task)?, &state.closed()?))
}

/// Turns all knobs of a mood in the page's file and says how they stand then.
#[tauri::command(async)]
pub fn set_mood(
    state: State<'_, AppState>,
    id: i64,
    task: Option<i64>,
    mood: String,
) -> Result<Vec<Knob>> {
    let project = match task {
        Some(task) => state.settled(id, task),
        None => state.idle(id).and_then(|()| state.project(id)),
    }?;
    knobs::set_mood(&project, &state.closed()?, &mood)
}

#[derive(Serialize)]
pub struct Played {
    project: i64,
    #[serde(flatten)]
    plays: Plays,
}

/// How the games went, for every project somebody did something in.
#[tauri::command(async)]
pub fn plays(state: State<'_, AppState>) -> Result<Vec<Played>> {
    let projects = state.store()?.projects()?;
    let kept = &state.previews.kept;
    Ok(projects
        .into_iter()
        .filter_map(|p| {
            let plays = kept.plays(Path::new(&p.path))?;
            Some(Played {
                project: p.id,
                plays,
            })
        })
        .collect())
}

/// Forgets the best scores of all projects, and nothing else. Says in how many
/// there were any. A page that is open needs a new `preview_address` after it.
#[tauri::command(async)]
pub fn clear_scores(state: State<'_, AppState>) -> Result<usize> {
    state.previews.clear_scores()
}

#[derive(Serialize)]
pub struct Things {
    path: String,
    #[serde(flatten)]
    size: Size,
}

/// Where the person's own things are, and how much room they take.
#[tauri::command(async)]
pub fn things(app: AppHandle, state: State<'_, AppState>) -> Result<Things> {
    let home = new_home(&app, &state)?;
    Ok(Things {
        path: home.to_string_lossy().into_owned(),
        size: kept::size_of(&home),
    })
}

/// Opens that folder in the Explorer. The interface cannot pass a path.
#[tauri::command(async)]
pub fn open_things(app: AppHandle, state: State<'_, AppState>) -> Result<()> {
    let home = new_home(&app, &state)?;
    std::fs::create_dir_all(&home)?;
    // Tests never open a window.
    if in_tests() {
        return Ok(());
    }
    open_folder(&home)
}

#[derive(Serialize)]
pub struct Alone {
    /// It loads something from the internet.
    online: bool,
    /// Everything of its own would be in the file.
    whole: bool,
}

/// How a page would do as one file, so it can be said before it is sent.
/// Nothing is written.
#[tauri::command(async)]
pub fn page_alone(
    state: State<'_, AppState>,
    id: i64,
    task: Option<i64>,
    page: String,
) -> Result<Alone> {
    let project = state.page_of(id, task)?;
    let made = onefile::pack(&project, &state.closed()?, &page, false)?;
    Ok(Alone {
        online: made.online,
        whole: made.whole,
    })
}

/// Asks where to save something, or takes a folder of its own in tests. The
/// place never comes from the window. `None`: the user changed their mind.
fn save_for_friend(
    app: &AppHandle,
    state: &AppState,
    title: &str,
    (what, name, ending): (&str, &str, &str),
    bytes: &[u8],
) -> Result<Option<String>> {
    let path = if in_tests() {
        onefile::write_free(&state.dir.join("saved"), name, ending, bytes)?
    } else {
        let mut dialog = app
            .dialog()
            .file()
            .set_title(title)
            .set_file_name(format!("{name}.{ending}"))
            .add_filter(what, &[ending]);
        if let Some(main) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&main);
        }
        let Some(chosen) = dialog.blocking_save_file() else {
            return Ok(None);
        };
        let chosen = chosen
            .into_path()
            .map_err(|_| Error::forbidden("Nothing can be saved in that kind of place."))?;
        onefile::write_chosen(&chosen, ending, bytes)?
    };
    let shown = path.to_string_lossy().into_owned();
    let mut saved = state.saved.lock().unwrap_or_else(|e| e.into_inner());
    saved.push(path);
    Ok(Some(shown))
}

/// One file with the whole page in it, saved where the user says.
#[tauri::command(async)]
pub fn save_page(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    task: Option<i64>,
    page: String,
    badge: bool,
) -> Result<Option<String>> {
    let project = state.page_of(id, task)?;
    let made = onefile::pack(&project, &state.closed()?, &page, badge)?;
    envfile::refuse_with_key(&project, "This page", made.html.as_bytes())?;
    let name = onefile::file_name(&made.title, "my page");
    save_for_friend(
        &app,
        &state,
        "Save as one file",
        ("Web page", &name, "html"),
        made.html.as_bytes(),
    )
}

/// A short film the page made of itself. It comes as bytes, not as text, with
/// its kind and name beside it; both are only believed after a look.
#[tauri::command(async)]
pub fn save_clip(
    app: AppHandle,
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<Option<String>> {
    let said = |name: &str| {
        let value = request.headers().get(name)?.to_str().ok()?;
        preview::unpercent(value)
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(Error::new(
            ErrorCode::Invalid,
            "This is not a clip the app can save.",
        ));
    };
    let ending = onefile::clip_ending(bytes, &said("clip-type").unwrap_or_default())?;
    let name = onefile::file_name(&said("clip-name").unwrap_or_default(), "my clip");
    save_for_friend(
        &app,
        &state,
        "Save the clip",
        ("Film", &name, ending),
        bytes,
    )
}

/// Shows a file in the Explorer that was saved here since the app started.
#[tauri::command(async)]
pub fn show_saved(state: State<'_, AppState>, path: String) -> Result<()> {
    let path = PathBuf::from(path);
    let ours = state
        .saved
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains(&path);
    if !ours {
        return Err(Error::forbidden("Only what was just saved can be shown."));
    }
    if !path.is_file() {
        return Err(Error::new(
            ErrorCode::NotFound,
            "The file is not there any more.",
        ));
    }
    // Tests never open a window.
    if in_tests() {
        return Ok(());
    }
    show_in_folder(&path)
}

#[cfg(windows)]
fn show_in_folder(path: &Path) -> Result<()> {
    use std::os::windows::process::CommandExt;
    // Explorer reads its line in its own way. A path can't hold a quote.
    std::process::Command::new("explorer")
        .raw_arg(format!("/select,\"{}\"", path.display()))
        .spawn()?;
    Ok(())
}

#[cfg(not(windows))]
fn show_in_folder(path: &Path) -> Result<()> {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    let folder = path.parent().unwrap_or(path);
    std::process::Command::new(opener).arg(folder).spawn()?;
    Ok(())
}

/// The user changed what the agent may do while it works.
#[tauri::command(async)]
pub fn set_run_mode(
    state: State<'_, AppState>,
    task: i64,
    mode: agent::policy::Mode,
) -> Result<()> {
    state.control(task)?.set_mode(mode);
    Ok(())
}

#[tauri::command(async)]
pub fn say_to_run(state: State<'_, AppState>, task: i64, text: String) -> Result<()> {
    if text.trim().is_empty() || text.len() > patchbay_core::store::MAX_REQUEST_BYTES {
        return Err(Error::new(
            ErrorCode::Invalid,
            "That message is empty or too long.",
        ));
    }
    if !state.control(task)?.say(text.trim().to_string()) {
        return Err(Error::new(ErrorCode::NotFound, "The run has just ended."));
    }
    Ok(())
}

#[derive(Serialize)]
pub struct TaskHistory {
    #[serde(flatten)]
    history: History,
    live: Option<Live>,
}

#[tauri::command(async)]
pub fn task_history(state: State<'_, AppState>, id: i64, task: i64) -> Result<TaskHistory> {
    let store = state.store()?;
    store.task(id, task)?;
    let history = store.history(task)?;
    drop(store);
    Ok(TaskHistory {
        history,
        live: state.control(task).ok().map(|c| c.live()),
    })
}

/// Takes back or repeats what a run changed. `path` limits it to one file.
#[tauri::command(async)]
pub fn undo_run(
    state: State<'_, AppState>,
    id: i64,
    run: i64,
    path: Option<String>,
    again: bool,
) -> Result<Moved> {
    let (task, owner) = state.store()?.run_owner(run)?;
    if owner != id {
        return Err(Error::new(
            ErrorCode::NotFound,
            "That run no longer exists.",
        ));
    }
    let project = state.settled(id, task)?;
    let store = state.store()?;
    let moved = if again {
        changes::redo(&store, &project, run, path.as_deref())
    } else {
        changes::undo(&store, &project, run, path.as_deref())
    }?;
    // What runs may be running other code now.
    state.programs.changed(&project, &moved.files);
    Ok(moved)
}

#[tauri::command(async)]
pub fn allowed_commands(state: State<'_, AppState>, id: i64) -> Result<Vec<String>> {
    state.store()?.allowed_commands(id)
}

#[tauri::command(async)]
pub fn forget_command(state: State<'_, AppState>, id: i64, command: String) -> Result<()> {
    state.store()?.forget_command(id, &command)
}

#[derive(Serialize)]
pub struct ModelView {
    messages: Vec<Message>,
    tools: Vec<String>,
    /// Estimated tokens of each part.
    parts: Parts,
}

/// Exactly what the model is sent for this task.
#[tauri::command(async)]
pub fn model_view(
    state: State<'_, AppState>,
    id: i64,
    task: i64,
    options: Options,
) -> Result<ModelView> {
    let options = options.bounded();
    let chat = state.is_chats(id)?;
    let project = if chat {
        Project::open(&state.chat_room()?)?
    } else {
        state.place(id, task)?
    };
    let (steps, (here, use_file), request, memory) = {
        let store = state.store()?;
        let request = store.task(id, task)?.request;
        let memory = store.memories(id)?.into_iter().map(|m| m.text).collect();
        let steps = branch::current(store.steps(task)?);
        (steps, store.instructions(id)?, request, memory)
    };
    let wishes = Wishes {
        everywhere: options.instructions.clone(),
        here,
        use_file,
        planning: options.mode == agent::policy::Mode::Plan,
        memory,
    };
    let kind = agent::kind(&steps, options.mode);
    let closed = Closed::new(&options.closed);
    let kind = if chat {
        kind.min(agent::intent::Kind::Talk)
    } else {
        kind
    };
    let wish = agent::wish(&steps, &request);
    let mut system = agent::rules(kind, (!chat).then_some(&project), &wishes, &closed, &wish);
    let works = !chat && kind == agent::intent::Kind::Work;
    let hints = if works {
        let store = state.shared()?;
        let look = |words: &str, files: &[String], ask: bool| look_here(&store, words, files, ask);
        let run = (options.mode, options.context);
        agent::tooling::hints(&project, &closed, &steps, &request, run, &look).text
    } else {
        String::new()
    };
    system.push_str(&hints);
    let mut messages = context::messages(&system, &steps);
    if !chat {
        // As it goes to the model: without the project's keys.
        let hidden = envfile::Hidden::of(&project, "");
        for m in &mut messages {
            m.content = hidden.hide(&m.content, false, false);
        }
    }
    let on = agent::skills_for(&project, id, &options);
    let specs = if chat {
        agent::chat_tools(kind, &[])
    } else {
        agent::tools_for(kind, &[], || {
            let mut all = agent::offered(options.mode, options.context, &options, &on, &[]);
            agent::tooling::with_tools(&mut all, &hints, options.context, &wish, options.mode);
            all
        })
    };
    Ok(ModelView {
        parts: context::parts(&messages, &specs),
        messages,
        tools: specs.iter().map(|t| t.name.to_string()).collect(),
    })
}

/// Leaves out older results now, instead of waiting until the context is full.
#[tauri::command(async)]
pub fn make_room(state: State<'_, AppState>, id: i64, task: i64) -> Result<bool> {
    state.resting(task)?;
    let store = state.store()?;
    store.task(id, task)?;
    agent::make_room(&store, task)
}

#[tauri::command(async)]
pub fn label_task(
    state: State<'_, AppState>,
    id: i64,
    task: i64,
    title: String,
    pinned: bool,
) -> Result<Task> {
    state.store()?.label_task(id, task, &title, pinned)
}

#[derive(Serialize)]
pub struct Instructions {
    text: String,
    use_file: bool,
    /// The project's own instruction file, if there is one.
    file: Option<&'static str>,
}

#[tauri::command(async)]
pub fn project_instructions(state: State<'_, AppState>, id: i64) -> Result<Instructions> {
    let (text, use_file) = state.store()?.instructions(id)?;
    let file = state
        .project(id)
        .ok()
        .and_then(|p| context::instruction_file(&p))
        .map(|(name, _)| name);
    Ok(Instructions {
        text,
        use_file,
        file,
    })
}

#[tauri::command(async)]
pub fn save_instructions(
    state: State<'_, AppState>,
    id: i64,
    text: String,
    use_file: bool,
) -> Result<()> {
    state.store()?.set_instructions(id, &text, use_file)
}

#[derive(Serialize)]
pub struct OwnCommands {
    start: String,
    change: String,
    check: String,
    done: String,
    /// What the project's own files suggest as a check.
    idea: Option<String>,
}

/// The user's commands that run by themselves in a project.
#[tauri::command(async)]
pub fn own_commands(state: State<'_, AppState>, id: i64) -> Result<OwnCommands> {
    // On its own line: the lock has to be free again before the project is looked up.
    let [start, change, check, done] = {
        let store = state.store()?;
        let mut all = Vec::new();
        for when in Moment::ALL {
            all.push(store.own_command(id, when)?);
        }
        <[String; 4]>::try_from(all).unwrap_or_default()
    };
    let idea = agent::tools::test_command(&state.project(id)?);
    Ok(OwnCommands {
        start,
        change,
        check,
        done,
        idea,
    })
}

#[tauri::command(async)]
pub fn save_own_command(
    state: State<'_, AppState>,
    id: i64,
    when: Moment,
    command: String,
) -> Result<()> {
    state.store()?.set_own_command(id, when, &command)
}

/// Keeps a picture the user added to a message. Takes base64, returns its name.
#[tauri::command(async)]
pub fn save_picture(state: State<'_, AppState>, data: String) -> Result<String> {
    pictures::save(&state.dir.join("pictures"), &data)
}

/// A kept picture, to show it again.
#[tauri::command(async)]
pub fn picture(state: State<'_, AppState>, name: String) -> Result<String> {
    pictures::data_url(&state.dir.join("pictures"), &name)
}

/// Skills: the app's own, the user's and the open project's.
#[tauri::command(async)]
pub fn skills(state: State<'_, AppState>, id: i64, chosen: Vec<String>) -> Result<Vec<Skill>> {
    let home = skills::home();
    // Without a folder there are only the app's own and the user's.
    let project = if state.is_chats(id)? {
        Project::open(&state.chat_room()?)?
    } else {
        state.project(id)?
    };
    Ok(skills::all(&project, id, home.as_deref(), &chosen))
}

/// Connectors (MCP) the user added.
#[tauri::command(async)]
pub fn list_connectors(state: State<'_, AppState>) -> Result<Vec<Connector>> {
    let mut all = state.store()?.connectors()?;
    connectors::with_keys(&state.keys(), &mut all);
    Ok(all)
}

/// Adds a connector, or changes one. A change starts it afresh when next needed.
#[tauri::command(async)]
pub fn save_connector(
    state: State<'_, AppState>,
    connector: Option<i64>,
    name: String,
    command: String,
    key_name: Option<String>,
    key: Option<String>,
) -> Result<Connector> {
    // Checked before anything is saved, so a wrong name changes nothing.
    if let Some(name) = key_name.as_deref().filter(|_| key.is_some()) {
        connectors::check_key_name(name)?;
    }
    let mut saved = state.store()?.save_connector(connector, &name, &command)?;
    state.connectors.stop(saved.id);
    if let (Some(name), Some(key)) = (key_name, key.filter(|k| !k.trim().is_empty())) {
        connectors::save_key(&state.keys(), &saved, &name, &key)?;
    }
    connectors::with_keys(&state.keys(), std::slice::from_mut(&mut saved));
    Ok(saved)
}

#[tauri::command(async)]
pub fn enable_connector(state: State<'_, AppState>, connector: i64, on: bool) -> Result<()> {
    state.store()?.enable_connector(connector, on)?;
    if !on {
        state.connectors.stop(connector);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn remove_connector(state: State<'_, AppState>, connector: i64) -> Result<()> {
    state.connectors.stop(connector);
    state.store()?.remove_connector(connector)?;
    connectors::forget_key(&state.keys(), connector)
}

const ONLY_HERE: &str =
    "\"Only models on this PC\" is on, so nothing on the internet is asked. Switch it off in Settings to use it.";

/// Asks a connector on the internet whether it needs a sign-in, goes through
/// it in the browser if so, and keeps what comes back.
fn greet(state: &AppState, c: &Connector) -> Result<()> {
    let _one = one_sign_in()?;
    let test = test_origin().is_some();
    let secret = remote::connect(
        &c.name,
        &c.command,
        &mut |page| show_page(page, test),
        &CANCEL_SIGN_IN,
    )?;
    match secret {
        Some(secret) => connectors::save_tokens(&state.keys(), c, &secret),
        None => Ok(()),
    }
}

/// Adds a connector on the internet. It is only kept if connecting works.
#[tauri::command(async)]
pub fn connect_online(
    state: State<'_, AppState>,
    name: String,
    address: String,
    token: Option<String>,
) -> Result<Connector> {
    let address = remote::check(&address)?;
    if !remote::is_on_this_pc(&address) && state.store()?.local_only()? {
        return Err(Error::forbidden(ONLY_HERE));
    }
    let mut saved = state.store()?.save_connector(None, &name, &address)?;
    let token = token.filter(|t| !t.trim().is_empty());
    let done = match &token {
        Some(token) => connectors::save_key(&state.keys(), &saved, "token", token).and_then(|()| {
            // A wrong token is noticed now, not in the middle of a task.
            let keys = Some((state.keys(), connectors::key_id(saved.id)));
            remote::Online::start(&saved.name, &saved.command, keys).map(drop)
        }),
        None => greet(&state, &saved),
    };
    if let Err(e) = done {
        let _ = connectors::forget_key(&state.keys(), saved.id);
        state.store()?.remove_connector(saved.id)?;
        return Err(if token.is_some() && e.message.contains("sign in") {
            Error::new(
                ErrorCode::Invalid,
                format!("{name} did not accept that token. Copy it again."),
            )
        } else {
            e
        });
    }
    connectors::with_keys(&state.keys(), std::slice::from_mut(&mut saved));
    Ok(saved)
}

/// Signs in again to a connector that is already there.
#[tauri::command(async)]
pub fn sign_in_connector(state: State<'_, AppState>, connector: i64) -> Result<Connector> {
    state.quiet()?;
    let mut found = state
        .store()?
        .connectors()?
        .into_iter()
        .find(|c| c.id == connector && c.address)
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "This connector no longer exists."))?;
    if found.online && state.store()?.local_only()? {
        return Err(Error::forbidden(ONLY_HERE));
    }
    greet(&state, &found)?;
    state.connectors.stop(found.id);
    connectors::with_keys(&state.keys(), std::slice::from_mut(&mut found));
    Ok(found)
}

/// Whether the person confirmed what is needed for searching the web.
const SEARCHES: &str = "search_agreed";

fn searching_agreed(store: &Mutex<Store>) -> bool {
    let store = store.lock().unwrap_or_else(|e| e.into_inner());
    store.setting(SEARCHES).ok().flatten().as_deref() == Some("yes")
}

/// Everything is to stay on this PC. Also when that can't be read.
fn private(store: &Mutex<Store>) -> bool {
    let store = store.lock().unwrap_or_else(|e| e.into_inner());
    store.local_only().unwrap_or(true)
}

/// The person is 18, or a parent agreed, and they know where searches go. Said
/// on the card, before the yes that connects it.
#[tauri::command(async)]
pub fn agree_to_search(
    window: WebviewWindow,
    state: State<'_, AppState>,
    confirmed: bool,
) -> Result<()> {
    own_window(&window)?;
    if !confirmed {
        return Err(Error::forbidden("Searching needs this confirmation."));
    }
    state.store()?.set_setting(SEARCHES, "yes")
}

/// Looks what is on this PC. Nothing of it leaves it, except what fits a wish:
/// that goes to the model with the wish.
fn look_here(
    store: &Mutex<Store>,
    words: &str,
    files: &[String],
    ask: bool,
) -> Vec<toolbox::Found> {
    // Not held while it looks: that takes half a second.
    let (pc, projects) = {
        let store = store.lock().unwrap_or_else(|e| e.into_inner());
        (toolbox::this_pc(&store), folders(&store))
    };
    if ask {
        toolbox::look(&pc, words, files, &projects)
    } else {
        pc.all()
    }
}

/// The folders of all projects: nothing in them is started as a tool.
fn folders(store: &Store) -> Vec<PathBuf> {
    let all = store.projects().unwrap_or_default();
    all.into_iter().map(|p| PathBuf::from(p.path)).collect()
}

fn program_link(program: &str) -> Result<&'static toolbox::Link> {
    toolbox::LINKS
        .iter()
        .find(|l| l.thing == program)
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "The app does not know this program."))
}

/// The key of a program that connects by itself, such as GDevelop's. It comes
/// from a field of the app and goes only into the key store.
#[tauri::command(async)]
pub fn save_program_key(state: State<'_, AppState>, program: String, key: String) -> Result<()> {
    let link = program_link(&program)?;
    let id = connectors::save_link_key(&*state.shared()?, &state.keys(), link, &key)?;
    state.connectors.stop(id);
    Ok(())
}

/// The official page of a program in the app's list, in the user's browser. The
/// window only names the program.
#[tauri::command(async)]
pub fn open_program_page(program: String) -> Result<()> {
    let page = toolbox::page_of(&program)
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "The app does not know this program."))?;
    if in_tests() {
        return Ok(());
    }
    browser::open(page)
}

/// The person points to a program that came as a zip. The file comes only from
/// Windows' own dialog. False: they changed their mind.
#[tauri::command(async)]
pub fn point_to_program(
    app: AppHandle,
    state: State<'_, AppState>,
    program: String,
) -> Result<bool> {
    let thing = toolbox::thing(&program)
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "The app does not know this program."))?;
    if in_tests() {
        // The test says what would be chosen; nothing means "cancel".
        let Some(chosen) = std::env::var_os("PATCHBAY_TEST_POINT") else {
            return Ok(false);
        };
        let store = state.store()?;
        toolbox::keep_pointed(&store, thing.id, Path::new(&chosen), &folders(&store))?;
        return Ok(true);
    }
    let mut dialog = app
        .dialog()
        .file()
        .set_title(format!("Where is {}?", thing.name))
        .add_filter("Program", &["exe"]);
    if let Some(main) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&main);
    }
    let Some(chosen) = dialog.blocking_pick_file() else {
        return Ok(false);
    };
    let chosen = chosen
        .into_path()
        .map_err(|_| Error::forbidden("That is not a program on this PC."))?;
    let store = state.store()?;
    toolbox::keep_pointed(&store, thing.id, &chosen, &folders(&store))?;
    Ok(true)
}

#[derive(Serialize)]
pub struct ConnectorTool {
    name: String,
    description: String,
}

/// Starts a connector in the open project and lists its tools, to try it out.
#[tauri::command(async)]
pub fn try_connector(
    state: State<'_, AppState>,
    id: i64,
    connector: i64,
) -> Result<Vec<ConnectorTool>> {
    let project = state.project(id)?;
    let mut found = state
        .store()?
        .connectors()?
        .into_iter()
        .find(|c| c.id == connector)
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "This connector no longer exists."))?;
    connectors::with_keys(&state.keys(), std::slice::from_mut(&mut found));
    if found.online && state.store()?.local_only()? {
        return Err(Error::forbidden(ONLY_HERE));
    }
    let tools = state.connectors.try_out(&found, &project)?;
    Ok(tools
        .into_iter()
        .map(|t| ConnectorTool {
            name: t.name,
            description: t.description,
        })
        .collect())
}

/// The user's own commands: saved in the app, then from the project's folder.
#[tauri::command(async)]
pub fn prompts(state: State<'_, AppState>, id: i64) -> Result<Vec<Prompt>> {
    let mut all = state.store()?.prompts(id)?;
    if let Ok(project) = state.project(id) {
        all.extend(prompts::from_files(&project));
    }
    Ok(all)
}

/// Saves a command, new when `prompt` is None. `everywhere`: for every project.
#[tauri::command(async)]
pub fn save_prompt(
    state: State<'_, AppState>,
    id: i64,
    prompt: Option<i64>,
    everywhere: bool,
    name: String,
    text: String,
) -> Result<Prompt> {
    let project = (!everywhere).then_some(id);
    state.store()?.save_prompt(prompt, project, &name, &text)
}

#[tauri::command(async)]
pub fn remove_prompt(state: State<'_, AppState>, prompt: i64) -> Result<()> {
    state.store()?.remove_prompt(prompt)
}

/// Notes for later tasks in a project, oldest first.
#[tauri::command(async)]
pub fn memories(state: State<'_, AppState>, id: i64) -> Result<Vec<Memory>> {
    state.store()?.memories(id)
}

#[tauri::command(async)]
pub fn add_memory(state: State<'_, AppState>, id: i64, text: String) -> Result<Memory> {
    state.store()?.add_memory(id, &text, Author::User, None)
}

#[tauri::command(async)]
pub fn set_memory(state: State<'_, AppState>, id: i64, note: i64, text: String) -> Result<()> {
    state.store()?.set_memory(id, note, &text)
}

#[tauri::command(async)]
pub fn remove_memory(state: State<'_, AppState>, id: i64, note: i64) -> Result<()> {
    state.store()?.remove_memory(id, note)
}

#[tauri::command(async)]
pub fn usage(state: State<'_, AppState>) -> Result<Vec<UsageRow>> {
    state.store()?.usage()
}

#[tauri::command(async)]
pub fn clear_usage(state: State<'_, AppState>) -> Result<()> {
    state.store()?.clear_usage()
}

#[tauri::command(async)]
pub fn space(state: State<'_, AppState>) -> Result<Space> {
    state.store()?.space()
}

#[tauri::command(async)]
pub fn clear_copies(state: State<'_, AppState>, days: i64) -> Result<usize> {
    if !state.active().is_empty() {
        return Err(Error::new(
            ErrorCode::Invalid,
            "The agent is working. Stop it first.",
        ));
    }
    state.store()?.clear_copies(days)
}

/// Opens the app's own data folder. The interface cannot pass a path.
#[tauri::command(async)]
pub fn open_data_folder(state: State<'_, AppState>) -> Result<()> {
    if in_tests() {
        return Ok(());
    }
    open_folder(&state.dir)
}

fn open_folder(folder: &Path) -> Result<()> {
    let opener = if cfg!(windows) {
        "explorer"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener).arg(folder).spawn()?;
    Ok(())
}

#[tauri::command(async)]
pub fn ollama_alive() -> bool {
    ollama::alive(ollama::local())
}

#[tauri::command(async)]
pub fn loaded_models() -> Vec<ollama::Loaded> {
    ollama::loaded(ollama::local())
}

#[tauri::command(async)]
pub fn unload_model(state: State<'_, AppState>, name: String) -> Result<()> {
    if !state.active().is_empty() {
        return Err(Error::new(
            ErrorCode::Invalid,
            "The agent is using the model. Stop it first.",
        ));
    }
    ollama::unload(ollama::local(), &name);
    Ok(())
}

/// Everything a task changed, one entry for each file.
#[tauri::command(async)]
pub fn task_changes(state: State<'_, AppState>, id: i64, task: i64) -> Result<Vec<Net>> {
    let project = state.place(id, task)?;
    let store = state.store()?;
    store.task(id, task)?;
    changes::net(&store, &project, task)
}

#[tauri::command(async)]
pub fn drop_part(
    state: State<'_, AppState>,
    id: i64,
    task: i64,
    path: String,
    version: String,
    part: usize,
) -> Result<()> {
    let project = state.settled(id, task)?;
    let store = state.store()?;
    changes::drop_part(&store, &project, task, &path, &version, part)
}

/// Puts the project where it was after one of a chat's runs; 0 is before it.
#[tauri::command(async)]
pub fn go_to_version(state: State<'_, AppState>, id: i64, task: i64, run: i64) -> Result<Moved> {
    let project = state.settled(id, task)?;
    let store = state.store()?;
    let moved = changes::go_to(&store, &project, task, run)?;
    state.programs.changed(&project, &moved.files);
    Ok(moved)
}

/// Everything that was made here and has a picture.
#[tauri::command(async)]
pub fn library(state: State<'_, AppState>) -> Result<Vec<agent::looked::Made>> {
    state.store()?.made()
}

/// The name of the picture of how a project looked before a conversation began.
/// Nothing for something new.
#[tauri::command(async)]
pub fn picture_before(state: State<'_, AppState>, id: i64, task: i64) -> Result<Option<String>> {
    state.store()?.picture_before(id, task)
}

#[tauri::command(async)]
pub fn undo_task(
    state: State<'_, AppState>,
    id: i64,
    task: i64,
    path: Option<String>,
) -> Result<Moved> {
    let project = state.settled(id, task)?;
    let store = state.store()?;
    let moved = changes::undo_task(&store, &project, task, path.as_deref())?;
    state.programs.changed(&project, &moved.files);
    Ok(moved)
}

/// Whether this build knows where to look for updates.
#[tauri::command(async)]
pub fn can_update() -> bool {
    updates::source().is_some()
}

fn newer() -> Result<Option<Newer>> {
    let source = updates::source()
        .ok_or_else(|| Error::new(ErrorCode::Invalid, "This build does not look for updates."))?;
    updates::look(source, env!("CARGO_PKG_VERSION"))
}

/// Asks for a newer version. Only when the user clicks.
#[tauri::command(async)]
pub fn look_for_update() -> Result<Option<Newer>> {
    newer()
}

/// Fetches the newer version, starts its installer and closes the app. The
/// window can only name the version it showed, never an address.
#[tauri::command(async)]
pub fn install_update(app: AppHandle, state: State<'_, AppState>, version: String) -> Result<()> {
    state.quiet()?;
    let update = newer()?.filter(|u| u.version == version).ok_or_else(|| {
        Error::new(
            ErrorCode::NotFound,
            "That version is not offered any more. Look for updates again.",
        )
    })?;
    let file = updates::fetch(&update, &state.dir.join("updates"))?;
    // A task may have been started meanwhile.
    state.quiet()?;
    updates::install(&file, &update)?;
    app.exit(0);
    Ok(())
}

#[derive(Serialize)]
pub struct CopyView {
    /// What bringing the changes back would do.
    changed: Vec<copies::Changed>,
    /// Goes back with `bring_back`: exactly this was seen.
    seen: Vec<String>,
}

/// What is different in a task's own copy of the project.
#[tauri::command(async)]
pub fn copy_view(state: State<'_, AppState>, id: i64, task: i64) -> Result<CopyView> {
    let project = state.project(id)?;
    let store = state.store()?;
    store.task(id, task)?;
    let changed = copies::preview(&store, &project, task)?;
    Ok(CopyView {
        seen: changed
            .iter()
            .map(|c| copies::mark(&c.path, c.conflict))
            .collect(),
        changed,
    })
}

/// Brings a copy's changes into the project and removes the copy.
#[tauri::command(async)]
pub fn bring_back(
    state: State<'_, AppState>,
    id: i64,
    task: i64,
    seen: Vec<String>,
    mine: bool,
) -> Result<usize> {
    state.resting(task)?;
    state.idle(id)?;
    let project = state.project(id)?;
    state.store()?.task(id, task)?;
    state.leave_copy(task)?;
    copies::bring_back(&*state.store()?, &project, task, &seen, mine)
}

/// Throws a task's copy away. The project stays as it is.
#[tauri::command(async)]
pub fn discard_copy(state: State<'_, AppState>, id: i64, task: i64) -> Result<()> {
    state.resting(task)?;
    state.store()?.task(id, task)?;
    state.leave_copy(task)?;
    copies::discard(&*state.store()?, task)
}

#[tauri::command(async)]
pub fn list_programs(state: State<'_, AppState>, id: i64) -> Vec<View> {
    state.programs.list(id)
}

#[tauri::command(async)]
pub fn close_program(state: State<'_, AppState>, program: u64) {
    state.programs.close(program);
}

/// Ends the command the agent waits for right now. The agent goes on.
#[tauri::command(async)]
pub fn end_command(state: State<'_, AppState>, id: i64, task: i64) -> Result<bool> {
    Ok(agent::command::enough(&state.page_of(id, Some(task))?))
}

/// Writes a key the person typed into the project's `.env`, and into the one of
/// the task's own copy if it works in one. The key goes in here and never comes
/// out again; the agent is only told that it is there.
#[tauri::command(async)]
pub fn save_project_key(
    window: WebviewWindow,
    state: State<'_, AppState>,
    id: i64,
    task: i64,
    folder: String,
    name: String,
    value: String,
) -> Result<()> {
    own_window(&window)?;
    if state.is_chats(id)? {
        return Err(Error::forbidden(
            "A chat without a folder has no place for a key.",
        ));
    }
    let project = state.project(id)?;
    envfile::save(&project, &folder, &name, &value)?;
    let place = state.page_of(id, Some(task))?;
    if place.root() != project.root() {
        envfile::save(&place, &folder, &name, &value)?;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn stop_programs(state: State<'_, AppState>, id: i64) {
    state.programs.stop(id, None);
    state.terminals.stop(id);
}

/// A terminal runs whatever is typed, so only the app's own window may use one.
fn own_window(window: &WebviewWindow) -> Result<()> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err(Error::forbidden("Only the app's own window can do this."))
    }
}

/// Opens a terminal for the user in the folder of a project the app knows.
/// Output comes as bytes; the end as {"ended": exit code or null}.
#[tauri::command(async)]
pub fn open_terminal(
    window: WebviewWindow,
    state: State<'_, AppState>,
    id: i64,
    columns: u16,
    rows: u16,
    output: Channel<InvokeResponseBody>,
) -> Result<u64> {
    own_window(&window)?;
    let project = state.project(id)?;
    state
        .terminals
        .open(id, &project, columns, rows, move |event| {
            let _ = output.send(match event {
                terminal::Event::Output(bytes) => InvokeResponseBody::Raw(bytes.to_vec()),
                terminal::Event::Ended(code) => {
                    let code = code.map_or("null".into(), |c| c.to_string());
                    InvokeResponseBody::Json(format!("{{\"ended\":{code}}}"))
                }
            });
        })
}

#[tauri::command(async)]
pub fn write_terminal(
    window: WebviewWindow,
    state: State<'_, AppState>,
    terminal: u64,
    text: String,
) -> Result<()> {
    own_window(&window)?;
    state.terminals.write(terminal, &text)
}

#[tauri::command(async)]
pub fn resize_terminal(
    window: WebviewWindow,
    state: State<'_, AppState>,
    terminal: u64,
    columns: u16,
    rows: u16,
) -> Result<()> {
    own_window(&window)?;
    state.terminals.resize(terminal, columns, rows)
}

/// The window has shown this many bytes of output, so more may come.
#[tauri::command(async)]
pub fn seen_terminal(
    window: WebviewWindow,
    state: State<'_, AppState>,
    terminal: u64,
    bytes: usize,
) -> Result<()> {
    own_window(&window)?;
    state.terminals.seen(terminal, bytes)
}

#[tauri::command(async)]
pub fn close_terminal(
    window: WebviewWindow,
    state: State<'_, AppState>,
    terminal: u64,
) -> Result<()> {
    own_window(&window)?;
    state.terminals.close(terminal);
    Ok(())
}

/// A picture file of the project, to look at it.
#[tauri::command(async)]
pub fn project_picture(state: State<'_, AppState>, id: i64, path: String) -> Result<String> {
    pictures::in_project(&state.project(id)?, &path)
}

/// Opens a running program in the browser. The address comes from what the
/// program wrote; it is on this PC, and right now this program answers there.
#[tauri::command(async)]
pub fn open_program(state: State<'_, AppState>, program: u64) -> Result<()> {
    browser::open(&state.programs.opens(program)?)
}

#[tauri::command(async)]
pub fn git_state(state: State<'_, AppState>, id: i64) -> Result<git::State> {
    git::state(&state.project(id)?)
}

#[tauri::command(async)]
pub fn git_change(state: State<'_, AppState>, id: i64, path: String) -> Result<FileDiff> {
    git::change(&state.project(id)?, &path)
}

#[tauri::command(async)]
pub fn git_branches(state: State<'_, AppState>, id: i64) -> Result<Vec<String>> {
    git::branches(&state.project(id)?)
}

/// Switches to a branch, or starts a new one. Never while the agent works.
#[tauri::command(async)]
pub fn git_switch(state: State<'_, AppState>, id: i64, name: String, make: bool) -> Result<()> {
    state.idle(id)?;
    git::switch(&state.project(id)?, &name, make)
}

/// Commits the chosen files on this PC. Nothing is ever uploaded.
#[tauri::command(async)]
pub fn git_commit(
    state: State<'_, AppState>,
    id: i64,
    message: String,
    paths: Vec<String>,
    who: Option<git::Who>,
) -> Result<String> {
    state.idle(id)?;
    let project = state.project(id)?;
    envfile::refuse_files_with_key(&project, &paths)?;
    git::commit(&project, &message, &paths, who.as_ref())
}

/// Where the project would be sent. Nothing leaves this PC for that.
#[tauri::command(async)]
pub fn git_away(state: State<'_, AppState>, id: i64) -> Result<git::Away> {
    git::away(&state.project(id)?)
}

#[tauri::command(async)]
pub fn git_connect(state: State<'_, AppState>, id: i64, address: String) -> Result<()> {
    git::connect(&state.project(id)?, &address)
}

/// Sends the commits of this branch, after a click, to the address on the screen.
#[tauri::command(async)]
pub fn git_push(state: State<'_, AppState>, id: i64, address: String) -> Result<git::Away> {
    state.idle(id)?;
    git::push(&state.project(id)?, &address)
}

#[tauri::command(async)]
pub fn git_init(state: State<'_, AppState>, id: i64) -> Result<()> {
    state.idle(id)?;
    git::init(&state.project(id)?)
}

#[derive(Serialize)]
pub struct Services {
    connected: Vec<providers::View>,
    /// Facts about the services the app knows.
    known: &'static [Known],
    local_only: bool,
}

#[tauri::command(async)]
pub fn list_services(state: State<'_, AppState>) -> Result<Services> {
    let store = state.store()?;
    Ok(Services {
        connected: store.providers()?,
        known: providers::known(),
        local_only: store.local_only()?,
    })
}

/// Tests what was entered and saves it only if it works. The key goes in here
/// and never comes out again.
#[tauri::command(async)]
pub fn connect_service(state: State<'_, AppState>, setup: Setup) -> Result<providers::View> {
    // A new one is in nobody's way. One that is in use is not changed under a task.
    if let Some(id) = &setup.id {
        state.unused(id)?;
    }
    providers::connect(&*state.shared()?, &state.keys(), setup)
}

#[tauri::command(async)]
pub fn refresh_service(state: State<'_, AppState>, service: String) -> Result<providers::View> {
    providers::refresh(&*state.shared()?, &state.keys(), &service)
}

#[tauri::command(async)]
pub fn service_rules(
    state: State<'_, AppState>,
    service: String,
    paid: bool,
    training: bool,
) -> Result<providers::View> {
    // Loosening a rule is in nobody's way. Tightening one has to wait, because
    // the task at work would go on under the old one.
    let stricter = state
        .store()?
        .providers()?
        .iter()
        .any(|v| v.id == service && ((v.paid && !paid) || (v.training && !training)));
    if stricter {
        state.quiet()?;
    }
    providers::set_rules(&*state.store()?, &state.keys(), &service, paid, training)
}

#[tauri::command(async)]
pub fn service_account(state: State<'_, AppState>, service: String) -> Result<Account> {
    let account = providers::account(&*state.shared()?, &state.keys(), &service)?;
    state.store()?.set_account(&service, &account)?;
    Ok(account)
}

#[tauri::command(async)]
pub fn usage_today(state: State<'_, AppState>) -> Result<Vec<Today>> {
    state.store()?.today()
}

#[tauri::command(async)]
pub fn model_records(state: State<'_, AppState>) -> Result<Vec<ModelRecord>> {
    state.store()?.model_records()
}

#[tauri::command(async)]
pub fn usage_tasks(state: State<'_, AppState>, days: i64) -> Result<Vec<TaskUse>> {
    state.store()?.task_usage(days)
}

#[tauri::command(async)]
pub fn remove_service(state: State<'_, AppState>, service: String) -> Result<Removed> {
    state.quiet()?;
    let signed_out = providers::sign_out(&*state.shared()?, &state.keys(), &service)?;
    providers::remove(&*state.store()?, &state.keys(), &service)?;
    Ok(Removed { signed_out })
}

#[derive(Serialize)]
pub struct Removed {
    /// Only for services with a sign-in. False: it is gone from this PC, but the
    /// service did not confirm that it ended, so the user should look there.
    signed_out: Option<bool>,
}

#[tauri::command(async)]
pub fn set_local_only(state: State<'_, AppState>, on: bool) -> Result<()> {
    if on {
        state.quiet()?;
    }
    state.store()?.set_local_only(on)?;
    if on {
        // A sign-in that waits for the browser would go online afterwards.
        cancel_sign_in();
    }
    Ok(())
}

/// Puts the launcher for protected commands in place, unless it is there. Until
/// it is, every command waits; if it can't be done, every command is refused.
fn ensure_protection(dir: &Path) -> Result<()> {
    use patchbay_core::agent::command::{
        is_protected, label, prepare_protection, protect, protection_failed, Protection,
    };
    if !cfg!(windows) {
        return Err(Error::new(
            ErrorCode::Invalid,
            "Protected commands work on Windows only.",
        ));
    }
    prepare_protection();
    let _one = PROTECTING.lock().unwrap_or_else(|e| e.into_inner());
    if is_protected() {
        return Ok(());
    }
    // Switching it off may have come between.
    prepare_protection();
    let set_up = || -> Result<Protection> {
        let place = dir.join("protected");
        std::fs::create_dir_all(&place)?;
        let launcher = place.join("patchbay-launcher.exe");
        let me = std::env::current_exe()?;
        let same = std::fs::metadata(&launcher)
            .ok()
            .zip(std::fs::metadata(&me).ok())
            .is_some_and(|(a, b)| a.len() == b.len() && a.modified().ok() >= b.modified().ok());
        if !same {
            std::fs::copy(&me, &launcher)?;
        }
        label(&place, true)?;
        Ok(Protection {
            launcher,
            scratch: place,
        })
    };
    match set_up() {
        Ok(p) => {
            protect(Some(p));
            Ok(())
        }
        Err(e) => {
            protection_failed();
            Err(e)
        }
    }
}

static PROTECTING: Mutex<()> = Mutex::new(());

/// Protected commands on or off. On: a copy of this app, labelled Low, starts
/// every command, so commands can't change anything outside the project. Off:
/// projects labelled before are made normal again. See "Command Isolation.md".
#[tauri::command(async)]
pub fn set_protected_commands(state: State<'_, AppState>, on: bool) -> Result<()> {
    use patchbay_core::agent::command::{is_protected, label, protect};
    if on {
        return ensure_protection(&state.dir);
    }
    let _one = PROTECTING.lock().unwrap_or_else(|e| e.into_inner());
    let list = state.dir.join("protected").join("projects.txt");
    let was = is_protected();
    protect(None);
    if was || list.exists() {
        for root in std::fs::read_to_string(&list).unwrap_or_default().lines() {
            let _ = label(Path::new(root), false);
        }
        let _ = std::fs::remove_file(&list);
    }
    Ok(())
}

/// One sign-in at a time, and the way to cancel it.
static SIGNING_IN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static CANCEL_SIGN_IN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Only one sign-in waits for the browser at a time. Ends with this value.
struct OneSignIn;

fn one_sign_in() -> Result<OneSignIn> {
    use std::sync::atomic::Ordering;
    if SIGNING_IN.swap(true, Ordering::SeqCst) {
        return Err(Error::new(
            ErrorCode::Conflict,
            "A sign-in is already waiting in the browser.",
        ));
    }
    CANCEL_SIGN_IN.store(false, Ordering::SeqCst);
    Ok(OneSignIn)
}

impl Drop for OneSignIn {
    fn drop(&mut self) {
        SIGNING_IN.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

/// Tests point the app at a stand-in on this PC, which plays the browser too.
fn test_origin() -> Option<String> {
    std::env::var("PATCHBAY_TEST_ORIGIN")
        .ok()
        .filter(|o| o.starts_with("http://127.0.0.1") || o.starts_with("http://localhost"))
}

/// Shows a sign-in page in the user's browser. The core has checked the address.
fn show_page(page: &str, test: bool) -> Result<()> {
    if test {
        let page = page.to_string();
        std::thread::spawn(move || signin::play_browser(&page));
        return Ok(());
    }
    browser::open(page)
}

/// Signs in to the user's own OpenRouter account in the browser and connects
/// it, so nobody has to copy a key. `agreed`: the user confirmed the age rule
/// and the terms in the window first.
#[tauri::command(async)]
pub fn sign_in_openrouter(
    state: State<'_, AppState>,
    agreed: bool,
    training: bool,
) -> Result<providers::View> {
    state.unused(providers::ROUTER)?;
    if !agreed {
        return Err(Error::new(
            ErrorCode::Invalid,
            "Confirm first that you are 18 or older and accept OpenRouter's terms.",
        ));
    }
    // First, so that switching that on from now on cancels this sign-in.
    let one = one_sign_in()?;
    if state.store()?.local_only()? {
        return Err(Error::forbidden(
            "\"Only models on this PC\" is on. Switch it off in Settings to use a service.",
        ));
    }
    let test = test_origin();
    let (site, api) = match &test {
        Some(origin) => (origin.clone(), format!("{origin}/api/v1")),
        None => (signin::SITE.to_string(), signin::API.to_string()),
    };
    let mut open = |page: &str| show_page(page, test.is_some());
    let key = signin::sign_in(&site, &api, &mut open, &CANCEL_SIGN_IN);
    drop(one);
    let setup = Setup {
        id: Some(providers::ROUTER.to_string()),
        key: Some(key?),
        agreed: true,
        training,
        ..Setup::default()
    };
    providers::connect(&*state.shared()?, &state.keys(), setup)
}

/// Signs in with ChatGPT in the browser and connects the user's own plan.
/// `agreed`: they confirmed the age rule and the terms in the window first.
/// `another`: with an account that was not used here before.
#[tauri::command(async)]
pub fn sign_in_chatgpt(
    state: State<'_, AppState>,
    agreed: bool,
    another: bool,
) -> Result<providers::View> {
    state.unused(chatgpt::ID)?;
    let _one = one_sign_in()?;
    let test = test_origin().is_some();
    let mut open = |page: &str| show_page(page, test);
    providers::connect_chatgpt(
        &*state.shared()?,
        &state.keys(),
        agreed,
        another,
        &mut open,
        &CANCEL_SIGN_IN,
    )
}

/// The ChatGPT account that is signed in, or nothing. Never a token.
#[tauri::command(async)]
pub fn chatgpt_account(state: State<'_, AppState>) -> Result<Option<chatgpt::SignedIn>> {
    Ok(providers::chatgpt_account(&*state.shared()?, &state.keys()))
}

#[tauri::command(async)]
pub fn cancel_sign_in() {
    CANCEL_SIGN_IN.store(true, std::sync::atomic::Ordering::SeqCst);
}

/// Opens a known service's page for keys or terms. The interface names the
/// service; the address comes from the app's own list.
#[tauri::command(async)]
pub fn open_service_page(service: String, terms: bool) -> Result<()> {
    let page = providers::known()
        .iter()
        .find(|k| k.id == service)
        .and_then(|k| {
            if terms {
                Some(&k.terms_url)
            } else {
                k.key_url.as_ref()
            }
        })
        .filter(|page| page.starts_with("https://"))
        .ok_or_else(|| Error::new(ErrorCode::NotFound, "There is no page for that."))?;
    browser::open(page)
}

/// Gives a thing in "My things" a name of its own. The folder keeps its name.
#[tauri::command(async)]
pub fn rename_thing(state: State<'_, AppState>, id: i64, name: String) -> Result<String> {
    state.store()?.rename_thing(id, &name)
}

/// The same thing once more, in a folder beside it. `name` is what to call it.
#[tauri::command(async)]
pub fn copy_thing(state: State<'_, AppState>, id: i64, name: String) -> Result<OpenedProject> {
    state.idle(id)?;
    let project = state.project(id)?;
    let folder = sample::copy_beside(project.root())?;
    let opened = open(&state, &folder)?;
    state.store()?.rename_thing(opened.id, &name)?;
    Ok(opened)
}

/// Whether this thing can be deleted from here, or only taken off the list.
#[tauri::command(async)]
pub fn can_delete_thing(app: AppHandle, state: State<'_, AppState>, id: i64) -> Result<bool> {
    let path = state.store()?.project_path(id)?;
    let home = new_home(&app, &state)?;
    Ok(!state.is_chats(id)? && sample::removable(&home, &path).is_ok())
}

/// Moves a thing from the app's own home to the Recycle Bin and forgets it.
/// The interface gives a number, never a place.
#[tauri::command(async)]
pub fn delete_thing(app: AppHandle, state: State<'_, AppState>, id: i64) -> Result<()> {
    if state.active().iter().any(|a| a.project == id) {
        return Err(Error::new(
            ErrorCode::Invalid,
            "The agent is working in this project. Stop it first.",
        ));
    }
    let project = state.project(id)?;
    let listed = state.store()?.project_path(id)?;
    let home = new_home(&app, &state)?;
    let folder = sample::removable(&home, &listed)?;
    // What runs there holds the folder.
    state.programs.stop(id, None);
    state.terminals.stop(id);
    state.connectors.stop_in(&project);
    let tasks: Vec<i64> = {
        let all = state.store()?.tasks(id)?;
        all.into_iter().filter(|t| t.copy).map(|t| t.id).collect()
    };
    for task in tasks {
        state.leave_copy(task)?;
    }
    let scores = state.previews.kept.place_of(&folder);
    copies::throw_away(
        &*state.store()?,
        id,
        &folder,
        &mut patchbay_core::files::recycle,
    )?;
    if let Some(scores) = scores {
        state.previews.kept.forget(&scores);
    }
    state.store()?.forget_project(id)
}
