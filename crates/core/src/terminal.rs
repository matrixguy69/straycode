//! A terminal for the user, in the project's folder. The agent never uses it
//! and never sees it: nothing here is given to a model or written down.
//!
//! It is the user's own shell with the user's own rights, so "Protected
//! commands" do not count here. What is kept to: only a project the app knows,
//! a few terminals at a time, input and sizes within limits, output only as
//! fast as the window reads it, and everything ends with the terminal or the app.

use crate::{Error, ErrorCode, Project, Result};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, Mutex, MutexGuard,
};

/// Terminals open at the same time.
pub const MOST: usize = 4;
/// Bytes typed or pasted in one go. The window sends longer text in parts.
pub const MOST_INPUT: usize = 64 * 1024;
/// Output on its way to the window. More waits until some of it was shown.
const MOST_UNSEEN: usize = 1024 * 1024;

pub enum Event<'a> {
    Output(&'a [u8]),
    /// The shell ended, with its exit code.
    Ended(Option<u32>),
}

struct Terminal {
    id: u64,
    project: i64,
    shell: os::Shell,
}

#[derive(Default)]
pub struct Terminals {
    all: Arc<Mutex<Vec<Terminal>>>,
    last: AtomicU64,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

fn size(columns: u16, rows: u16) -> (i16, i16) {
    (columns.clamp(2, 500) as i16, rows.clamp(1, 300) as i16)
}

fn lock<T>(what: &Mutex<T>) -> MutexGuard<'_, T> {
    what.lock().unwrap_or_else(|e| e.into_inner())
}

impl Terminals {
    /// Starts a shell in the project's folder. `on` hears everything it writes.
    pub fn open(
        &self,
        id: i64,
        project: &Project,
        columns: u16,
        rows: u16,
        on: impl FnMut(Event) + Send + 'static,
    ) -> Result<u64> {
        let mut all = lock(&self.all);
        if all.len() >= MOST {
            return Err(invalid(format!(
                "{MOST} terminals can be open at once. Close one first."
            )));
        }
        let number = self.last.fetch_add(1, Ordering::Relaxed) + 1;
        let list = Arc::downgrade(&self.all);
        let gone = move || {
            if let Some(list) = list.upgrade() {
                lock(&list).retain(|t| t.id != number);
            }
        };
        let shell = os::Shell::start(project, size(columns, rows), on, gone)?;
        all.push(Terminal {
            id: number,
            project: id,
            shell,
        });
        Ok(number)
    }

    fn with<T>(&self, id: u64, what: impl FnOnce(&os::Shell) -> Result<T>) -> Result<T> {
        let all = lock(&self.all);
        let found = all.iter().find(|t| t.id == id);
        what(
            &found
                .ok_or_else(|| Error::new(ErrorCode::NotFound, "This terminal is closed."))?
                .shell,
        )
    }

    /// Types into it.
    pub fn write(&self, id: u64, text: &str) -> Result<()> {
        if text.len() > MOST_INPUT {
            return Err(invalid("That is too much text at once."));
        }
        self.with(id, |shell| shell.write(text))
    }

    pub fn resize(&self, id: u64, columns: u16, rows: u16) -> Result<()> {
        self.with(id, |shell| {
            shell.resize(size(columns, rows));
            Ok(())
        })
    }

    /// The window has shown this many bytes, so as many more may come.
    pub fn seen(&self, id: u64, bytes: usize) -> Result<()> {
        self.with(id, |shell| {
            shell.seen(bytes);
            Ok(())
        })
    }

    /// Ends it, with everything that was started in it.
    pub fn close(&self, id: u64) {
        lock(&self.all).retain(|t| t.id != id);
    }

    /// Ends every terminal of a project.
    pub fn stop(&self, project: i64) {
        lock(&self.all).retain(|t| t.project != project);
    }
}

#[cfg(not(windows))]
mod os {
    use super::{invalid, Event};
    use crate::{Project, Result};

    pub struct Shell;

    impl Shell {
        pub fn start(
            _: &Project,
            _: (i16, i16),
            _: impl FnMut(Event) + Send + 'static,
            _: impl FnOnce() + Send + 'static,
        ) -> Result<Self> {
            Err(invalid("The terminal works on Windows only."))
        }
        pub fn write(&self, _: &str) -> Result<()> {
            Ok(())
        }
        pub fn resize(&self, _: (i16, i16)) {}
        pub fn seen(&self, _: usize) {}
    }
}

/// Windows' own pseudo console (ConPTY).
#[cfg(windows)]
mod os {
    use super::{invalid, lock, Event, MOST_UNSEEN};
    use crate::{Error, ErrorCode, Project, Result};
    use std::{
        ffi::OsStr,
        fs::File,
        io::{Read, Write},
        os::windows::{
            ffi::OsStrExt,
            io::{AsRawHandle, FromRawHandle, OwnedHandle},
        },
        path::PathBuf,
        ptr::{null, null_mut},
        sync::{
            mpsc::{sync_channel, SyncSender},
            Arc, Condvar, Mutex,
        },
    };
    use windows_sys::Win32::{
        Foundation::HANDLE,
        System::{
            Console::{ClosePseudoConsole, CreatePseudoConsole, ResizePseudoConsole, COORD, HPCON},
            JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
                SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            },
            Pipes::CreatePipe,
            Threading::{
                CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess,
                InitializeProcThreadAttributeList, ResumeThread, TerminateProcess,
                UpdateProcThreadAttribute, WaitForSingleObject, CREATE_SUSPENDED,
                CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, INFINITE,
                PROCESS_INFORMATION, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, STARTF_USESTDHANDLES,
                STARTUPINFOEXW,
            },
        },
    };

    #[derive(Default)]
    struct Flow {
        unseen: usize,
        closed: bool,
    }

    struct Shared {
        console: Mutex<Option<HPCON>>,
        flow: Mutex<Flow>,
        changed: Condvar,
        process: OwnedHandle,
        /// Dropping it ends the shell and everything it started.
        job: Mutex<Option<OwnedHandle>>,
    }

    impl Shared {
        fn close_console(&self) {
            let console = lock(&self.console).take();
            if let Some(console) = console {
                // SAFETY: a console made by CreatePseudoConsole, closed once.
                unsafe { ClosePseudoConsole(console) };
            }
        }

        fn end(&self) {
            // First let the reader go on, so the console can empty itself.
            lock(&self.flow).closed = true;
            self.changed.notify_all();
            drop(lock(&self.job).take());
        }

        /// Waits while too much output is on its way. False once it is closed.
        fn may_send(&self, bytes: usize) -> bool {
            let mut flow = lock(&self.flow);
            while flow.unseen > MOST_UNSEEN && !flow.closed {
                flow = self.changed.wait(flow).unwrap_or_else(|e| e.into_inner());
            }
            flow.unseen += bytes;
            !flow.closed
        }
    }

    pub struct Shell {
        typed: SyncSender<Vec<u8>>,
        shared: Arc<Shared>,
    }

    impl Drop for Shell {
        fn drop(&mut self) {
            self.shared.end();
        }
    }

    fn wide(text: &OsStr) -> Vec<u16> {
        text.encode_wide().chain(Some(0)).collect()
    }

    /// PowerShell 7 if it is installed, or the one that is part of Windows.
    /// Never one that lies in the project.
    fn program(project: &Project) -> Result<PathBuf> {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let newer = std::env::split_paths(&path)
            .filter(|dir| dir.is_absolute() && !dir.starts_with(project.root()))
            .map(|dir| dir.join("pwsh.exe"))
            .find(|p| p.is_file());
        if let Some(found) = newer {
            return Ok(found);
        }
        std::env::var_os("SystemRoot")
            .map(|root| PathBuf::from(root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
            .filter(|p| p.is_file())
            .ok_or_else(|| Error::new(ErrorCode::NotFound, "PowerShell was not found on this PC."))
    }

    fn failed(what: &str) -> Error {
        let why = std::io::Error::last_os_error();
        Error::new(
            ErrorCode::Io,
            format!("The terminal could not start ({what}): {why}"),
        )
    }

    fn pipe() -> Result<(OwnedHandle, OwnedHandle)> {
        let (mut read, mut write): (HANDLE, HANDLE) = (null_mut(), null_mut());
        // SAFETY: both handles are written only on success, and then owned once.
        unsafe {
            if CreatePipe(&mut read, &mut write, null(), 0) == 0 {
                return Err(failed("pipe"));
            }
            Ok((
                OwnedHandle::from_raw_handle(read),
                OwnedHandle::from_raw_handle(write),
            ))
        }
    }

    /// A group that ends with this handle, so also when the app ends or crashes.
    fn job() -> Result<OwnedHandle> {
        // SAFETY: plain Windows calls with a valid handle and a correctly sized struct.
        unsafe {
            let job = CreateJobObjectW(null(), null());
            if job.is_null() {
                return Err(failed("group"));
            }
            let job = OwnedHandle::from_raw_handle(job);
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let set = SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of_val(&limits) as u32,
            );
            if set == 0 {
                return Err(failed("group"));
            }
            Ok(job)
        }
    }

    /// Starts the shell inside the console and the group.
    fn spawn(project: &Project, console: HPCON) -> Result<(OwnedHandle, OwnedHandle)> {
        let program = program(project)?;
        let name = wide(program.as_os_str());
        let mut line = wide(OsStr::new(&format!("\"{}\" -NoLogo", program.display())));
        let folder = wide(project.root().as_os_str());
        let group = job()?;
        // SAFETY: the attribute list lives in `room`, which is as large as
        // Windows asked for and outlives the call that uses it. All strings end
        // with a zero. Handles that come back have one owner each.
        unsafe {
            let mut bytes = 0;
            InitializeProcThreadAttributeList(null_mut(), 1, 0, &mut bytes);
            let mut room = vec![0usize; bytes.div_ceil(size_of::<usize>()).max(1)];
            let list = room.as_mut_ptr().cast();
            if InitializeProcThreadAttributeList(list, 1, 0, &mut bytes) == 0 {
                return Err(failed("console"));
            }
            let mut about: STARTUPINFOEXW = std::mem::zeroed();
            about.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
            // Otherwise the shell could take over the app's own output.
            about.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
            about.lpAttributeList = list;
            let mut made: PROCESS_INFORMATION = std::mem::zeroed();
            let started = UpdateProcThreadAttribute(
                list,
                0,
                PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
                console as *const _,
                size_of::<HPCON>(),
                null_mut(),
                null(),
            ) != 0
                && CreateProcessW(
                    name.as_ptr(),
                    line.as_mut_ptr(),
                    null(),
                    null(),
                    0,
                    // Frozen, so it can't start others before it is in the group.
                    EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_SUSPENDED,
                    null(),
                    folder.as_ptr(),
                    &about.StartupInfo,
                    &mut made,
                ) != 0;
            let problem = (!started).then(|| failed("shell"));
            DeleteProcThreadAttributeList(list);
            if let Some(problem) = problem {
                return Err(problem);
            }
            let process = OwnedHandle::from_raw_handle(made.hProcess);
            let thread = OwnedHandle::from_raw_handle(made.hThread);
            if AssignProcessToJobObject(group.as_raw_handle(), process.as_raw_handle()) == 0
                || ResumeThread(thread.as_raw_handle()) == u32::MAX
            {
                let problem = failed("group");
                TerminateProcess(process.as_raw_handle(), 1);
                return Err(problem);
            }
            Ok((process, group))
        }
    }

    impl Shell {
        pub fn start(
            project: &Project,
            (x, y): (i16, i16),
            mut on: impl FnMut(Event) + Send + 'static,
            gone: impl FnOnce() + Send + 'static,
        ) -> Result<Self> {
            let (input, typing) = pipe()?;
            let (output, writing) = pipe()?;
            let mut console: HPCON = 0;
            // SAFETY: the handles are valid; the console keeps copies of its own.
            let made = unsafe {
                CreatePseudoConsole(
                    COORD { X: x, Y: y },
                    input.as_raw_handle(),
                    writing.as_raw_handle(),
                    0,
                    &mut console,
                )
            };
            if made < 0 {
                return Err(failed("console"));
            }
            // Only the console may hold these ends, or reading would never end.
            drop((input, writing));
            let (process, group) = match spawn(project, console) {
                Ok(started) => started,
                Err(e) => {
                    drop(output);
                    // SAFETY: made above, used by nobody else.
                    unsafe { ClosePseudoConsole(console) };
                    return Err(e);
                }
            };
            let shared = Arc::new(Shared {
                console: Mutex::new(Some(console)),
                flow: Mutex::default(),
                changed: Condvar::new(),
                process,
                job: Mutex::new(Some(group)),
            });

            let (typed, line) = sync_channel::<Vec<u8>>(64);
            let mut typing = File::from(typing);
            std::thread::spawn(move || {
                for text in line {
                    if typing.write_all(&text).is_err() {
                        break;
                    }
                }
            });

            let reading = shared.clone();
            let mut output = File::from(output);
            std::thread::spawn(move || {
                let mut part = vec![0; 32 * 1024];
                while let Ok(n @ 1..) = output.read(&mut part) {
                    if reading.may_send(n) {
                        on(Event::Output(&part[..n]));
                    }
                }
                let mut code = 0;
                // SAFETY: the handle is owned by `reading`.
                let known =
                    unsafe { GetExitCodeProcess(reading.process.as_raw_handle(), &mut code) } != 0;
                on(Event::Ended(known.then_some(code)));
            });

            let waiting = shared.clone();
            std::thread::spawn(move || {
                // SAFETY: the handle is owned by `waiting`.
                unsafe { WaitForSingleObject(waiting.process.as_raw_handle(), INFINITE) };
                // The shell is gone: end what it left running, then let the
                // console empty itself, which ends the reader.
                drop(lock(&waiting.job).take());
                waiting.close_console();
                gone();
            });
            Ok(Self { typed, shared })
        }

        pub fn write(&self, text: &str) -> Result<()> {
            self.typed
                .try_send(text.as_bytes().to_vec())
                .map_err(|_| invalid("The terminal does not take more text right now."))
        }

        pub fn resize(&self, (x, y): (i16, i16)) {
            let console = lock(&self.shared.console);
            if let Some(console) = *console {
                // SAFETY: still open, because closing takes it out of the lock first.
                unsafe { ResizePseudoConsole(console, COORD { X: x, Y: y }) };
            }
        }

        pub fn seen(&self, bytes: usize) {
            let mut flow = lock(&self.shared.flow);
            flow.unseen = flow.unseen.saturating_sub(bytes);
            self.shared.changed.notify_all();
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::{
        sync::mpsc::{channel, Receiver},
        time::{Duration, Instant},
    };

    enum Heard {
        Text(String),
        Ended,
    }

    fn listener() -> (impl FnMut(Event) + Send + 'static, Receiver<Heard>) {
        let (tell, heard) = channel();
        let on = move |e: Event| {
            let _ = tell.send(match e {
                Event::Output(bytes) => Heard::Text(String::from_utf8_lossy(bytes).into_owned()),
                Event::Ended(_) => Heard::Ended,
            });
        };
        (on, heard)
    }

    /// Everything heard until `done` says it is enough.
    fn until(heard: &Receiver<Heard>, done: impl Fn(&str) -> bool) -> String {
        let end = Instant::now() + Duration::from_secs(40);
        let mut all = String::new();
        while !done(&all) {
            let left = end.saturating_duration_since(Instant::now());
            match heard.recv_timeout(left) {
                Ok(Heard::Text(text)) => all.push_str(&text),
                Ok(Heard::Ended) => panic!("it ended early: {all}"),
                Err(_) => panic!("nothing more came: {all}"),
            }
        }
        all
    }

    /// The number between "PID=" and "=".
    fn number(text: &str) -> Option<u32> {
        text.split("PID=").skip(1).find_map(|rest| {
            let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
            (rest[digits.len()..].starts_with('=')).then(|| digits.parse().ok())?
        })
    }

    fn alive(pid: u32) -> bool {
        use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
        use windows_sys::Win32::System::Threading::{
            OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE,
        };
        // SAFETY: the handle is checked and owned once.
        unsafe {
            let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
            if process.is_null() {
                return false;
            }
            let process = OwnedHandle::from_raw_handle(process);
            WaitForSingleObject(process.as_raw_handle(), 0) != 0
        }
    }

    #[test]
    fn works_in_the_project_and_everything_ends_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let project = Project::open(dir.path()).unwrap();
        let all = Terminals::default();
        let (on, heard) = listener();
        let id = all.open(7, &project, 200, 30, on).unwrap();
        all.write(
            id,
            "Set-Content made.txt ok; $p = Start-Process ping -ArgumentList '-n','90','127.0.0.1' -WindowStyle Hidden -PassThru; \"PID=$($p.Id)=\"\r",
        )
        .unwrap();
        let text = until(&heard, |t| number(t).is_some());
        let child = number(&text).unwrap();
        assert!(dir.path().join("made.txt").is_file(), "the wrong folder");
        assert!(alive(child));
        all.resize(id, 0, u16::MAX).unwrap();
        // The app going away drops the list, which is what this does.
        drop(all);
        let end = Instant::now() + Duration::from_secs(10);
        while alive(child) {
            assert!(Instant::now() < end, "it went on after the app");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn a_shell_that_ends_is_gone_and_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let project = Project::open(dir.path()).unwrap();
        let all = Terminals::default();
        let (on, heard) = listener();
        let id = all.open(1, &project, 80, 24, on).unwrap();
        all.write(id, "exit\r").unwrap();
        let end = Instant::now() + Duration::from_secs(40);
        while !matches!(
            heard
                .recv_timeout(end.saturating_duration_since(Instant::now()))
                .unwrap(),
            Heard::Ended
        ) {}
        while all.write(id, "x").is_ok() {
            assert!(Instant::now() < end);
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn keeps_to_its_limits() {
        let dir = tempfile::tempdir().unwrap();
        let project = Project::open(dir.path()).unwrap();
        let all = Terminals::default();
        // Numbers nobody gave out.
        for id in [0, 1, u64::MAX] {
            assert_eq!(all.write(id, "x").unwrap_err().code, ErrorCode::NotFound);
            assert!(all.resize(id, 80, 24).is_err() && all.seen(id, 1).is_err());
            all.close(id);
        }
        let ids: Vec<u64> = (0..MOST)
            .map(|n| all.open(n as i64 % 2, &project, 80, 24, |_| {}).unwrap())
            .collect();
        assert!(
            all.open(1, &project, 80, 24, |_| {}).is_err(),
            "one too many"
        );
        let giant = "x".repeat(MOST_INPUT + 1);
        assert_eq!(
            all.write(ids[0], &giant).unwrap_err().code,
            ErrorCode::Invalid
        );
        // A closed one is closed, and its number is not used again.
        all.close(ids[0]);
        assert!(all.write(ids[0], "x").is_err());
        all.stop(1);
        assert!(all.write(ids[1], "x").is_err() && all.write(ids[2], "x").is_ok());
        assert!(all.open(1, &project, 80, 24, |_| {}).unwrap() > ids[MOST - 1]);
    }

    #[test]
    fn a_flood_waits_for_the_window() {
        let dir = tempfile::tempdir().unwrap();
        let project = Project::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("big.txt"), "abcdefghi\n".repeat(400_000)).unwrap();
        let all = Terminals::default();
        let (on, heard) = listener();
        let id = all.open(1, &project, 80, 24, on).unwrap();
        all.write(id, "cmd /c type big.txt\r").unwrap();
        let mut got = 0;
        let took = |wait| match heard.recv_timeout(Duration::from_secs(wait)) {
            Ok(Heard::Text(t)) => Some(t.len()),
            _ => None,
        };
        // Nothing is said to be shown, so it stops by itself.
        while got <= MOST_UNSEEN {
            got += took(40).expect("too little came");
        }
        while let Some(n) = took(2) {
            got += n;
        }
        assert!(got < MOST_UNSEEN * 2, "{got} bytes came without waiting");
        all.seen(id, got).unwrap();
        assert!(took(20).is_some(), "it did not go on");
        // Closing must not hang on what is still waiting.
        let begun = Instant::now();
        all.close(id);
        assert!(begun.elapsed() < Duration::from_secs(5));
    }
}
