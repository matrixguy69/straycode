//! What a page saved with `localStorage`, and how its games went.
//!
//! The preview has a new address at every start, so a browser forgets both.
//! Here they stay, one file for each project in the app's own data folder: not
//! in the project, not in Git, not in what is sent to a friend. Everything in it
//! was said by a page and is only ever given back to pages of the same project,
//! or shown as a number.
//!
//! A project and the copies of its tasks share one file but have an address, and
//! so a browser's own storage, each. So it is remembered what each address had
//! (`Known`) and when something changed: that tells what is new from what is
//! only old.

use crate::{files, Error, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, VecDeque},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

/// Names and values of one project together.
const MOST: usize = 1024 * 1024;
const MOST_ENTRIES: usize = 1000;
/// Bytes in the name of an entry.
const MOST_NAME: usize = 1024;
const MOST_FILE: u64 = 8 * 1024 * 1024;
/// Coming back after this long counts as another time.
const AWAY: i64 = 10 * 60 * 1000;
const MOST_SCORE: f64 = 1e12;

/// One file at a time, also for two pages of the same project.
static ONE: Mutex<()> = Mutex::new(());

type Entries = BTreeMap<String, String>;

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    kept: Entries,
    best: Option<f64>,
    last: Option<f64>,
    unit: String,
    /// Under which name the page keeps its best score.
    key: Option<String>,
    rounds: u32,
    opened: u32,
    played: Option<i64>,
}

/// What a page says has changed.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(crate) struct Change {
    set: Vec<(String, String)>,
    gone: Vec<String>,
    notes: Vec<Note>,
    used: bool,
    /// The page has what it was given at this loading.
    load: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "state", rename_all = "lowercase")]
enum Note {
    Playing,
    Over {
        score: Option<f64>,
        #[serde(default)]
        unit: String,
        key: Option<String>,
    },
}

/// How the games of a project went. What is not known is empty, never guessed.
#[derive(Debug, Default, Clone, PartialEq, Serialize)]
pub struct Plays {
    pub best: Option<f64>,
    pub last: Option<f64>,
    /// "points", "m", "$" or "%". Empty when the page did not say it.
    pub unit: String,
    /// Games begun. 0 for a page that does not tell.
    pub rounds: u32,
    /// How often somebody came and did something on the page.
    pub opened: u32,
    /// When that was last, in milliseconds since 1970.
    pub played: Option<i64>,
}

/// How much a page may still have written: a good deal at once, little for long.
pub(crate) struct Pace(Mutex<(f64, Instant)>);

impl Default for Pace {
    fn default() -> Self {
        Self(Mutex::new((Self::MOST, Instant::now())))
    }
}

impl Pace {
    const MOST: f64 = 2.0 * 1024.0 * 1024.0;
    const A_SECOND: f64 = 64.0 * 1024.0;
    const EACH: usize = 4096;

    /// Whether it may send so much now. Asking costs a little as well.
    pub(crate) fn may(&self, bytes: usize) -> bool {
        let mut it = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let gained = it.1.elapsed().as_secs_f64() * Self::A_SECOND;
        *it = ((it.0 + gained).min(Self::MOST), Instant::now());
        let may = it.0 > 0.0;
        if may {
            it.0 -= (Self::EACH + bytes) as f64;
        }
        may
    }

    fn wrote(&self, bytes: usize) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).0 -= bytes as f64;
    }
}

/// What the browser has at one address, as far as it is known here.
#[derive(Default)]
pub(crate) struct Known(Mutex<Knowing>);

#[derive(Default)]
struct Knowing {
    /// `None` for what the page took away. A name that is not here: not known.
    had: BTreeMap<String, Option<String>>,
    /// The last few loadings and what was given then.
    given: VecDeque<(u64, Arc<Entries>)>,
    loads: u64,
}

impl Knowing {
    /// The page has what it was given. Without that being known any more,
    /// nothing is known.
    fn took(&mut self, load: u64) {
        let given = self.given.iter().find(|(n, _)| *n == load);
        self.had = given.map_or_else(BTreeMap::new, |(_, all)| {
            all.iter()
                .map(|(k, v)| (k.clone(), Some(v.clone())))
                .collect()
        });
    }

    /// The address had this already, so it is nothing new. A second window
    /// that slept says so, long after another address changed it.
    fn stale(&self, name: &str, value: Option<&str>) -> bool {
        self.had
            .get(name)
            .is_some_and(|had| had.as_deref() == value)
    }

    /// Not without an end. What is forgotten is only not known.
    fn tidy(&mut self) {
        let size: usize = self.had.values().flatten().map(String::len).sum();
        if size > 4 * MOST || self.had.len() > 4 * MOST_ENTRIES {
            self.had.clear();
        }
    }
}

/// What a page gets when it begins.
#[derive(Debug, Serialize)]
struct Given<'a> {
    kept: Vec<(&'a String, &'a String)>,
    /// Where this address had something else, or may have: the name, what it
    /// had, and when that changed.
    old: Vec<(&'a String, Option<&'a String>, i64)>,
    load: u64,
}

/// When which entry changed since the app was started, for each file.
type Times = BTreeMap<PathBuf, BTreeMap<String, i64>>;

/// The folder all of this is in.
#[derive(Clone)]
pub struct Kept {
    folder: PathBuf,
    when: Arc<Mutex<Times>>,
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO)
        .as_millis() as i64
}

fn one() -> MutexGuard<'static, ()> {
    ONE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Only a file that is not there is an empty one. One that can't be read now is
/// an error, or it would be written over; one that makes no sense is set aside.
fn read(file: &Path) -> Result<Saved> {
    let mut tries = 0;
    let bytes = loop {
        // One of ours is never so large.
        let huge = fs::metadata(file).is_ok_and(|m| m.is_file() && m.len() > MOST_FILE);
        match if huge { Ok(Vec::new()) } else { fs::read(file) } {
            Ok(bytes) => break bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Saved::default()),
            // A virus scanner may be looking at it.
            Err(_) if tries < 3 => {
                tries += 1;
                std::thread::sleep(Duration::from_millis(30));
            }
            Err(e) => return Err(e.into()),
        }
    };
    if let Ok(saved) = serde_json::from_slice(&bytes) {
        return Ok(saved);
    }
    fs::rename(file, file.with_extension(format!("broken-{}", now())))?;
    Ok(Saved::default())
}

/// A name for the folder itself, not for its place: it stays when the folder is
/// moved, and a new folder at the same place has another one. `None` where the
/// disk knows no such name.
#[cfg(windows)]
fn identity(folder: &Path) -> Option<Vec<u8>> {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::{
        FileIdInfo, GetFileInformationByHandleEx, FILE_FLAG_BACKUP_SEMANTICS, FILE_ID_INFO,
        FILE_READ_ATTRIBUTES,
    };
    let folder = fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
        .open(folder)
        .ok()?;
    // SAFETY: plain numbers, for which all zeros are fine.
    let mut info: FILE_ID_INFO = unsafe { std::mem::zeroed() };
    // SAFETY: the handle is open, and the size is that of what is written to.
    let done = unsafe {
        GetFileInformationByHandleEx(
            folder.as_raw_handle(),
            FileIdInfo,
            (&raw mut info).cast(),
            std::mem::size_of::<FILE_ID_INFO>() as u32,
        )
    };
    let id = info.FileId.Identifier;
    let real = done != 0 && id != [0; 16] && id != [0xff; 16];
    real.then(|| [&info.VolumeSerialNumber.to_le_bytes()[..], &id].concat())
}

#[cfg(unix)]
fn identity(folder: &Path) -> Option<Vec<u8>> {
    use std::os::unix::fs::MetadataExt;
    let meta = fs::metadata(folder).ok()?;
    Some([meta.dev().to_le_bytes(), meta.ino().to_le_bytes()].concat())
}

fn write(file: &Path, saved: &Saved) -> Result<usize> {
    let bytes = serde_json::to_vec(saved).map_err(|e| Error::from(std::io::Error::from(e)))?;
    files::replace_file(file, &bytes)?;
    Ok(bytes.len())
}

/// The name of a best score, as people and models write it: "snake-best",
/// "highScore", "best_score".
fn names_best(name: &str) -> bool {
    let plain: String = name
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>()
        .to_lowercase();
    let score = ["bestscore", "highscore", "hiscore", "topscore"];
    let own_word = |rest: &str| rest.is_empty() || rest.ends_with(['-', '_', '.', ':', ' ']);
    score.iter().any(|s| plain.ends_with(s))
        || name.strip_suffix("best").is_some_and(own_word)
        || name.ends_with("Best")
}

/// The best score a page keeps without telling us, and its name there. Only when
/// there is no doubt: one single name speaks of it, and it is a plain number.
fn certain(kept: &Entries) -> Option<(&String, f64)> {
    let speaks = |name: &&String| {
        let low = name.to_lowercase().replace(['-', '_', '.', ':', ' '], "");
        ["best", "highscore", "hiscore", "topscore", "record"]
            .iter()
            .any(|w| low.contains(w))
    };
    let mut all = kept.keys().filter(speaks);
    let (Some(name), None) = (all.next(), all.next()) else {
        return None;
    };
    let value = &kept[name];
    let plain = !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit() || b == b'.');
    let score = value.parse::<f64>().ok()?;
    (names_best(name) && plain && score > 0.0 && score <= MOST_SCORE).then_some((name, score))
}

/// A score as a page writes it down, and not a whole saved game.
fn is_number(value: &str) -> bool {
    let sign = |b: u8| b.is_ascii_digit() || b == b'.' || b == b'-';
    value.bytes().all(sign) && value.parse::<f64>().is_ok()
}

impl Saved {
    fn take(&mut self, change: Change, now: i64) {
        for name in &change.gone {
            self.kept.remove(name);
        }
        let mut size: usize = self.kept.iter().map(|(k, v)| k.len() + v.len()).sum();
        for (name, value) in change.set {
            let old = self.kept.get(&name).map_or(0, |v| name.len() + v.len());
            let new = size - old + name.len() + value.len();
            // What does not fit is left out, the rest is kept all the same.
            let many = self.kept.len() >= MOST_ENTRIES && !self.kept.contains_key(&name);
            if new > MOST || name.len() > MOST_NAME || many {
                continue;
            }
            size = new;
            self.kept.insert(name, value);
        }
        let again = self.played.is_none_or(|then| (now - then).abs() > AWAY);
        if change.used && again {
            self.opened = self.opened.saturating_add(1);
        }
        if change.used || !change.notes.is_empty() {
            self.played = Some(now);
        }
        for note in change.notes.into_iter().take(20) {
            match note {
                Note::Playing => self.rounds = self.rounds.saturating_add(1),
                Note::Over { score, unit, key } => self.ended(score, &unit, key),
            }
        }
    }

    fn ended(&mut self, score: Option<f64>, unit: &str, key: Option<String>) {
        let Some(score) = score.filter(|s| s.is_finite() && s.abs() <= MOST_SCORE) else {
            return;
        };
        let unit: String = unit.chars().filter(|c| !c.is_control()).take(12).collect();
        // Metres can't be better than points.
        if unit != self.unit {
            (self.best, self.unit) = (None, unit);
        }
        self.last = Some(score);
        // Nothing reached is no best score.
        if score > self.best.unwrap_or(0.0) {
            self.best = Some(score);
        }
        self.key = key.filter(|k| k.len() <= 800);
    }

    fn plays(&self) -> Plays {
        let found = certain(&self.kept).map(|(_, score)| score);
        Plays {
            best: self.best.or(found),
            last: self.last,
            unit: self.unit.clone(),
            rounds: self.rounds,
            opened: self.opened,
            played: self.played,
        }
    }

    /// Forgets the scores, here and where the page keeps its own. True if there were any.
    fn clear(&mut self) -> bool {
        let before = self.clone();
        // Under its key there may be more than the score, such as the level.
        if let Some(key) = self.key.take() {
            if self.kept.get(&key).is_some_and(|v| is_number(v)) {
                self.kept.remove(&key);
            }
        }
        if let Some(name) = certain(&self.kept).map(|(name, _)| name.clone()) {
            self.kept.remove(&name);
        }
        (self.best, self.last) = (None, None);
        *self != before
    }
}

impl Kept {
    pub fn new(folder: PathBuf) -> Self {
        Self {
            folder,
            when: Arc::default(),
        }
    }

    fn named(&self, what: impl AsRef<[u8]>) -> PathBuf {
        let name: String = Sha256::digest(what)
            .iter()
            .take(16)
            .map(|b| format!("{b:02x}"))
            .collect();
        self.folder.join(format!("{name}.json"))
    }

    /// The file of a project. It is named after the folder itself: not after its
    /// number in the list, which may belong to another project one day, and not
    /// after its place, where another folder may be one day.
    fn file(&self, home: &Path) -> Result<PathBuf> {
        let home = dunce::canonicalize(home).unwrap_or_else(|_| home.to_path_buf());
        let place = home.to_string_lossy();
        let Some(id) = identity(&home) else {
            return Ok(self.named(place.as_bytes()));
        };
        let file = self.named(id);
        // The first version named it after the place in small letters. What was
        // written before this folder was made is of an earlier one.
        let first = self.named(place.to_lowercase());
        if let (false, Ok(old)) = (file.exists(), fs::metadata(&first)) {
            let made = fs::metadata(&home).and_then(|m| m.created()).ok();
            if made.is_none_or(|made| old.modified().is_ok_and(|wrote| wrote >= made)) {
                fs::rename(first, &file)?;
            }
        }
        Ok(file)
    }

    /// Where a project's things are kept. Asked for while its folder is there.
    pub fn place_of(&self, home: &Path) -> Option<PathBuf> {
        let _one = one();
        self.file(home).ok()
    }

    /// Forgets all that is kept for a folder that is gone, see `place_of`.
    pub fn forget(&self, place: &Path) {
        let _one = one();
        if place.parent() == Some(self.folder.as_path()) {
            let _ = fs::remove_file(place);
            self.times().remove(place);
        }
    }

    fn times(&self) -> MutexGuard<'_, Times> {
        self.when.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// What a page gets when it begins, as JSON a script can hold.
    pub(crate) fn give(&self, home: &Path, known: &Known) -> Result<String> {
        let _one = one();
        let file = self.file(home)?;
        let kept = Arc::new(read(&file)?.kept);
        let times = self.times();
        let when = times.get(&file);
        let at = |name: &String| when.and_then(|w| w.get(name)).copied().unwrap_or(0);

        let mut known = known.0.lock().unwrap_or_else(|e| e.into_inner());
        known.loads += 1;
        let load = known.loads;
        let names = when.into_iter().flat_map(BTreeMap::keys);
        let mut names: Vec<_> = names.chain(kept.keys()).chain(known.had.keys()).collect();
        names.sort();
        names.dedup();
        let old = names
            .into_iter()
            .filter(|name| known.had.get(*name) != Some(&kept.get(*name).cloned()))
            .map(|name| {
                let had = known.had.get(name).and_then(Option::as_ref);
                (name, had, at(name))
            })
            .collect();
        let given = Given {
            kept: kept.iter().collect(),
            old,
            load,
        };
        let json = serde_json::to_string(&given).map_err(std::io::Error::from)?;
        known.given.push_back((load, kept.clone()));
        if known.given.len() > 4 {
            known.given.pop_front();
        }
        // Older engines end a line at these two.
        Ok(json
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029"))
    }

    /// Writes down what a page said. Nothing more once its preview is `over`.
    pub(crate) fn change(
        &self,
        home: &Path,
        mut change: Change,
        pace: &Pace,
        known: &Known,
        over: &AtomicBool,
    ) -> Result<()> {
        let _one = one();
        if over.load(Ordering::SeqCst) {
            return Err(Error::forbidden("This preview is over."));
        }
        let file = self.file(home)?;
        let old = read(&file)?;
        let mut known = known.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(load) = change.load {
            known.took(load);
        }
        change.set.retain(|(k, v)| !known.stale(k, Some(v)));
        change.gone.retain(|k| !known.stale(k, None));
        let set = change.set.clone();
        let gone = change.gone.clone();

        let now = now();
        let mut new = old.clone();
        new.take(change, now);
        if new != old {
            fs::create_dir_all(&self.folder)?;
            pace.wrote(write(&file, &new)?);
        }
        // Only what is really kept counts as known.
        let mut times = self.times();
        let when = times.entry(file).or_default();
        for (name, value) in set {
            if new.kept.get(&name) == Some(&value) {
                if old.kept.get(&name) != Some(&value) {
                    when.insert(name.clone(), now);
                }
                known.had.insert(name, Some(value));
            }
        }
        for name in gone.into_iter().filter(|n| n.len() <= MOST_NAME) {
            if !new.kept.contains_key(&name) {
                if old.kept.contains_key(&name) {
                    when.insert(name.clone(), now);
                }
                known.had.insert(name, None);
            }
        }
        if when.len() > 4 * MOST_ENTRIES {
            when.clear();
        }
        known.tidy();
        Ok(())
    }

    /// `None` when nobody did anything there yet, or it can't be read now.
    pub fn plays(&self, home: &Path) -> Option<Plays> {
        let _one = one();
        let saved = read(&self.file(home).ok()?).ok()?;
        Some(saved.plays()).filter(|p| *p != Plays::default())
    }

    /// Forgets the best and last scores of all projects and leaves everything
    /// else. Says how many projects had one. Open pages must be over before.
    pub(crate) fn clear_scores(&self) -> Result<usize> {
        let _one = one();
        let entries = match fs::read_dir(&self.folder) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
            entries => entries?,
        };
        let (mut cleared, mut failed) = (0, None);
        for entry in entries.flatten() {
            let file = entry.path();
            if file.extension().is_none_or(|e| e != "json") {
                continue;
            }
            // One that can't be read now does not keep the others from it.
            let clear = || {
                let mut saved = read(&file)?;
                let any = saved.clear();
                if any {
                    write(&file, &saved)?;
                }
                Ok(any)
            };
            match clear() {
                Ok(any) => cleared += usize::from(any),
                Err(e) => failed = Some(e),
            }
        }
        failed.map_or(Ok(cleared), Err)
    }
}

/// How much is in a folder.
#[derive(Debug, Default, Clone, Copy, PartialEq, Serialize)]
pub struct Size {
    pub bytes: u64,
    pub files: u64,
    /// False when it was too much to count: then it is more than this.
    pub whole: bool,
}

/// Counts what is in a folder, without following links out of it.
pub fn size_of(folder: &Path) -> Size {
    const MOST_FILES: u64 = 200_000;
    let mut size = Size {
        whole: true,
        ..Size::default()
    };
    let mut seen = 0;
    let mut open = vec![folder.to_path_buf()];
    while let Some(folder) = open.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            seen += 1;
            if seen > MOST_FILES {
                size.whole = false;
                return size;
            }
            // Of the entry itself: a link is neither a folder nor a file here.
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_dir() {
                open.push(entry.path());
            } else if meta.is_file() {
                size.files += 1;
                size.bytes += meta.len();
            }
        }
    }
    size
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn change(what: serde_json::Value) -> Change {
        serde_json::from_value(what).unwrap()
    }

    fn put(kept: &Kept, home: &str, what: serde_json::Value) {
        let over = AtomicBool::new(false);
        let (pace, known) = (Pace::default(), Known::default());
        kept.change(Path::new(home), change(what), &pace, &known, &over)
            .unwrap();
    }

    fn given(kept: &Kept, home: &Path, known: &Known) -> serde_json::Value {
        serde_json::from_str(&kept.give(home, known).unwrap()).unwrap()
    }

    fn pairs(kept: &Kept, home: &str) -> serde_json::Value {
        given(kept, Path::new(home), &Known::default())["kept"].clone()
    }

    /// Two addresses of one project, such as a task's copy and the project.
    #[test]
    fn what_an_address_had_tells_new_from_old() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        let home = Path::new("a");
        let (one, two) = (Known::default(), Known::default());
        let say = |known: &Known, what: serde_json::Value| {
            kept.change(
                home,
                change(what),
                &Pace::default(),
                known,
                &AtomicBool::new(false),
            )
            .unwrap();
        };
        let load = |known: &Known| given(&kept, home, known);
        assert_eq!(load(&one), json!({ "kept": [], "old": [], "load": 1 }));
        say(
            &one,
            json!({ "load": 1, "set": [["best", "5"], ["gone", "1"]] }),
        );
        // The first address has it already. The second has nothing yet.
        assert_eq!(load(&one)["old"], json!([]));
        let first = load(&two);
        assert_eq!(first["old"][0][0], "best");
        assert_eq!(first["old"][0][1], json!(null));
        // Until it says that it took it, that is not known.
        assert_eq!(load(&two)["old"], first["old"]);
        say(
            &two,
            json!({ "load": 2, "set": [["best", "20"]], "gone": ["gone"] }),
        );
        assert_eq!(load(&two)["old"], json!([]));

        let again = load(&one);
        assert_eq!(again["kept"], json!([["best", "20"]]));
        assert_eq!(
            (&again["old"][0][0], &again["old"][0][1]),
            (&json!("best"), &json!("5"))
        );
        assert_eq!(
            (&again["old"][1][0], &again["old"][1][1]),
            (&json!("gone"), &json!("1"))
        );
        assert!(again["old"][1][2].as_i64().unwrap() > 1_700_000_000_000);

        // A second window of the first address says late what was new long ago.
        say(&one, json!({ "set": [["best", "5"], ["gone", "1"]] }));
        assert_eq!(pairs(&kept, "a"), json!([["best", "20"]]));
        // What is really new there counts, also back to an old value.
        say(&one, json!({ "set": [["best", "6"]] }));
        say(&one, json!({ "set": [["best", "5"]] }));
        assert_eq!(pairs(&kept, "a"), json!([["best", "5"]]));
        // An answer to a loading nobody remembers: nothing is taken for old.
        say(&one, json!({ "load": 99, "gone": ["best"] }));
        assert_eq!(pairs(&kept, "a"), json!([]));
    }

    #[test]
    fn what_did_not_fit_is_not_taken_for_kept() {
        let t = tempfile::tempdir().unwrap();
        let (kept, known) = (Kept::new(t.path().join("play")), Known::default());
        let what = json!({ "set": [["a", "x".repeat(MOST + 1)], ["n".repeat(MOST_NAME + 1), ""]] });
        kept.change(
            Path::new("a"),
            change(what),
            &Pace::default(),
            &known,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert!(known.0.lock().unwrap().had.is_empty());
        assert_eq!(pairs(&kept, "a"), json!([]));
    }

    #[test]
    fn a_project_is_its_folder_and_not_its_place() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        let home = t.path().join("Snake");
        let at = |home: &Path| given(&kept, home, &Known::default())["kept"].clone();
        let best = json!([["best", "9"]]);
        fs::create_dir(&home).unwrap();
        put(&kept, home.to_str().unwrap(), json!({ "set": best }));
        assert_eq!(at(&home), best);
        // However it is written, and wherever it is moved.
        assert_eq!(at(&t.path().join(".").join("Snake")), best);
        let moved = t.path().join("My snake");
        fs::rename(&home, &moved).unwrap();
        assert_eq!(at(&moved), best);
        assert_eq!(kept.plays(&moved).unwrap().best, Some(9.0));
        // A new folder at the old place, made at once, is another project.
        fs::create_dir(&home).unwrap();
        assert_eq!(at(&home), json!([]));
        assert_eq!(kept.plays(&home), None);
        fs::remove_dir(&moved).unwrap();
        fs::remove_dir(&home).unwrap();
        fs::create_dir(&home).unwrap();
        assert_eq!(at(&home), json!([]));
    }

    #[test]
    fn what_the_first_version_saved_is_found() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        let home = t.path().join("Snake");
        fs::create_dir(&home).unwrap();
        let place = dunce::canonicalize(&home).unwrap();
        let first = kept.named(place.to_string_lossy().to_lowercase());
        fs::create_dir(t.path().join("play")).unwrap();
        fs::write(&first, r#"{"kept":{"a":"1"}}"#).unwrap();
        let at = || given(&kept, &home, &Known::default())["kept"].clone();
        assert_eq!(at(), json!([["a", "1"]]));
        assert!(!first.exists());
        assert_eq!(at(), json!([["a", "1"]]));

        // Written before the folder was made: it belonged to an earlier one.
        let other = t.path().join("Other");
        fs::create_dir(&other).unwrap();
        let place = dunce::canonicalize(&other).unwrap();
        let first = kept.named(place.to_string_lossy().to_lowercase());
        fs::write(&first, r#"{"kept":{"a":"1"}}"#).unwrap();
        let long_ago = SystemTime::now() - Duration::from_secs(86_400);
        let file = fs::OpenOptions::new().write(true).open(&first).unwrap();
        file.set_modified(long_ago).unwrap();
        drop(file);
        assert_eq!(given(&kept, &other, &Known::default())["kept"], json!([]));
        assert!(first.exists());
    }

    #[cfg(windows)]
    #[test]
    fn a_file_that_cannot_be_read_now_is_not_written_over() {
        use std::os::windows::fs::OpenOptionsExt;
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        put(&kept, "a", json!({ "set": [["best", "20"]] }));
        put(&kept, "b", json!({ "set": [["best", "3"]] }));
        let file = kept.file(Path::new("a")).unwrap();
        // As a virus scanner or a backup holds it.
        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&file)
            .unwrap();
        assert!(kept.give(Path::new("a"), &Known::default()).is_err());
        let late = kept.change(
            Path::new("a"),
            change(json!({ "set": [["best", "1"]] })),
            &Pace::default(),
            &Known::default(),
            &AtomicBool::new(false),
        );
        assert!(late.is_err());
        assert_eq!(kept.plays(Path::new("a")), None);
        assert!(kept.clear_scores().is_err(), "and it says so");
        assert_eq!(pairs(&kept, "b"), json!([]), "the others are cleared");
        drop(held);
        assert_eq!(pairs(&kept, "a"), json!([["best", "20"]]));
    }

    #[test]
    fn each_project_has_its_own() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        assert_eq!(pairs(&kept, "C:/a"), json!([]));
        assert_eq!(kept.plays(Path::new("C:/a")), None);
        put(
            &kept,
            "C:/a",
            json!({ "set": [["b", "2"], ["a", "\u{2028}</script>"]] }),
        );
        put(&kept, "C:/b", json!({ "set": [["b", "other"]] }));
        put(
            &kept,
            "C:/a",
            json!({ "set": [["c", "3"]], "gone": ["b", "nobody"] }),
        );
        assert_eq!(
            pairs(&kept, "C:/a"),
            json!([["a", "\u{2028}</script>"], ["c", "3"]])
        );
        let json = kept.give(Path::new("C:/a"), &Known::default()).unwrap();
        assert!(!json.contains('\u{2028}'));
        assert_eq!(pairs(&kept, "C:/b"), json!([["b", "other"]]));
    }

    #[test]
    fn too_much_is_left_out_and_the_rest_is_kept() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        let big = "x".repeat(MOST - 100);
        put(
            &kept,
            "a",
            json!({ "set": [["big", big], ["more", "y".repeat(200)], ["best", "7"]] }),
        );
        let names = |home| {
            let all = pairs(&kept, home);
            let all = all.as_array().unwrap().iter();
            all.map(|p| p[0].as_str().unwrap().to_string())
                .collect::<Vec<_>>()
        };
        assert_eq!(names("a"), ["best", "big"]);
        // What is there may still change, and what goes makes room.
        put(
            &kept,
            "a",
            json!({ "gone": ["big"], "set": [["best", "8"], ["more", "y"]] }),
        );
        assert_eq!(names("a"), ["best", "more"]);
        let many: Vec<_> = (0..MOST_ENTRIES + 50)
            .map(|i| json!([i.to_string(), ""]))
            .collect();
        put(&kept, "b", json!({ "set": many }));
        assert_eq!(names("b").len(), MOST_ENTRIES);
    }

    #[test]
    fn endless_writing_is_slowed_down() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        let (pace, over) = (Pace::default(), AtomicBool::new(false));
        let mut wrote = 0;
        for i in 0..200 {
            if !pace.may(500_000) {
                break;
            }
            wrote += 1;
            let value = format!("{i}{}", "x".repeat(500_000));
            kept.change(
                Path::new("a"),
                change(json!({ "set": [["a", value]] })),
                &pace,
                &Known::default(),
                &over,
            )
            .unwrap();
        }
        assert!((2..6).contains(&wrote), "{wrote}");
        // Sent and never written: that costs as well.
        let pace = Pace::default();
        assert!((0..10).any(|_| !pace.may(MOST)));
        // An ordinary page: a small change every second for a long time.
        let pace = Pace::default();
        assert!((0..400).all(|_| pace.may(100)));
    }

    #[test]
    fn a_broken_file_is_an_empty_one() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        put(&kept, "a", json!({ "set": [["a", "1"]] }));
        let file = kept.file(Path::new("a")).unwrap();
        let aside = || {
            let all = fs::read_dir(t.path().join("play")).unwrap().flatten();
            let broken = all.filter(|e| e.file_name().to_string_lossy().contains(".broken-"));
            broken
                .map(|e| fs::read(e.path()).unwrap())
                .collect::<Vec<_>>()
        };
        for broken in ["", "{", "[1]", "{\"kept\":[1]}", "\u{0}\u{0}", "null"] {
            fs::write(&file, broken).unwrap();
            assert_eq!(pairs(&kept, "a"), json!([]), "{broken}");
            assert!(aside().contains(&broken.as_bytes().to_vec()), "{broken}");
            assert_eq!(kept.clear_scores().unwrap(), 0);
            put(&kept, "a", json!({ "set": [["a", "2"]] }));
            assert_eq!(pairs(&kept, "a"), json!([["a", "2"]]));
        }
        // From a later version: what is not known here does no harm.
        fs::write(&file, r#"{"kept":{"a":"3"},"new":{"x":1}}"#).unwrap();
        assert_eq!(pairs(&kept, "a"), json!([["a", "3"]]));
    }

    #[test]
    fn games_are_counted_and_the_best_one_stays() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        let game = |score: serde_json::Value, unit: &str| {
            let over =
                json!({ "state": "over", "score": score, "unit": unit, "key": "snake-best" });
            put(
                &kept,
                "a",
                json!({ "used": true, "notes": [{ "state": "playing" }, over] }),
            );
            kept.plays(Path::new("a")).unwrap()
        };
        let first = game(json!(0), "points");
        assert_eq!((first.best, first.last), (None, Some(0.0)));
        game(json!(12), "points");
        let p = game(json!(5), "points");
        assert_eq!((p.best, p.last, p.rounds), (Some(12.0), Some(5.0), 3));
        assert_eq!((p.opened, p.unit.as_str()), (1, "points"));
        assert!(p.played.unwrap() > 1_700_000_000_000);
        // Not a number, or one nobody can reach: as if it had not said it.
        for odd in [json!(null), json!(1e300), json!(-1e300)] {
            assert_eq!(game(odd, "m").best, Some(12.0));
        }
        let metres = game(json!(3), "m\u{7}etres and much more");
        assert_eq!(metres.best, Some(3.0), "points and metres don't compare");
        assert_eq!(metres.unit, "metres and m");
        assert!(
            serde_json::from_value::<Change>(json!({ "notes": [{ "state": "won" }] })).is_err()
        );
    }

    #[test]
    fn a_best_score_is_only_read_where_it_is_certain() {
        let best = |all: &[(&str, &str)]| {
            let kept = all
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect();
            certain(&kept).map(|(_, score)| score)
        };
        for name in [
            "best",
            "snake-best",
            "snake_best",
            "snakeBest",
            "highScore",
            "high-score",
            "bestScore",
            "HIGH_SCORE",
            "my.game.hiscore",
        ] {
            assert_eq!(best(&[(name, "42"), ("level", "3")]), Some(42.0), "{name}");
        }
        for (name, value) in [
            ("bestTime", "12.5"),
            ("best-player", "42"),
            ("bestScoreName", "42"),
            ("asbest", "42"),
            ("score", "42"),
            ("best", "0"),
            ("best", ""),
            ("best", "Tom"),
            ("best", "-4"),
            ("best", "1e9"),
            ("best", "NaN"),
            ("best", "9999999999999999"),
            ("best", "{\"score\":42}"),
        ] {
            assert_eq!(best(&[(name, value)]), None, "{name} {value}");
        }
        assert_eq!(best(&[("best-easy", "4"), ("best", "9")]), None);
        assert_eq!(best(&[("bestScore", "4"), ("highScore", "9")]), None);
        assert_eq!(best(&[("bestScore", "4"), ("record", "9")]), None);
    }

    #[test]
    fn clearing_scores_leaves_everything_else() {
        let t = tempfile::tempdir().unwrap();
        let kept = Kept::new(t.path().join("play"));
        assert_eq!(kept.clear_scores().unwrap(), 0);
        put(
            &kept,
            "told",
            json!({ "set": [["points", "12"], ["cards", "[1]"]], "notes": [
                { "state": "playing" },
                { "state": "over", "score": 12, "unit": "points", "key": "points" }
            ] }),
        );
        put(
            &kept,
            "read",
            json!({ "set": [["highScore", "9"], ["name", "Sam"]] }),
        );
        put(&kept, "habits", json!({ "set": [["habits", "[]"]] }));
        // One entry for the whole game: the level is not ours to forget.
        let whole = json!([["game", "{\"best\":9,\"level\":7}"]]);
        put(
            &kept,
            "whole",
            json!({ "set": whole, "notes": [
                { "state": "playing" },
                { "state": "over", "score": 9, "key": "game" }
            ] }),
        );
        assert_eq!(kept.clear_scores().unwrap(), 3);
        assert_eq!(pairs(&kept, "whole"), whole);
        assert_eq!(kept.plays(Path::new("whole")).unwrap().best, None);
        assert_eq!(pairs(&kept, "told"), json!([["cards", "[1]"]]));
        assert_eq!(pairs(&kept, "read"), json!([["name", "Sam"]]));
        assert_eq!(pairs(&kept, "habits"), json!([["habits", "[]"]]));
        let told = kept.plays(Path::new("told")).unwrap();
        assert_eq!((told.best, told.last, told.rounds), (None, None, 1));
        assert_eq!(kept.clear_scores().unwrap(), 0);
        // A page whose preview is over can't bring it back.
        let over = AtomicBool::new(true);
        let late = change(json!({ "set": [["points", "12"]] }));
        let (pace, known) = (Pace::default(), Known::default());
        let late = kept.change(Path::new("told"), late, &pace, &known, &over);
        assert!(late.is_err(), "nor is it told that it could");
        assert_eq!(pairs(&kept, "told"), json!([["cards", "[1]"]]));
    }

    #[test]
    fn a_folder_is_measured() {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir_all(t.path().join("a/b")).unwrap();
        fs::write(t.path().join("a/b/c.txt"), "12345").unwrap();
        fs::write(t.path().join("d.txt"), "1").unwrap();
        let size = size_of(t.path());
        assert_eq!((size.bytes, size.files, size.whole), (6, 2, true));
        assert_eq!(size_of(&t.path().join("nothing")).files, 0);
    }
}
