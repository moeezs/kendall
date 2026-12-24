//! The Kendall home folder and the file operations inside it.
//!
//! The webview names the home once, at startup. Rust checks it, remembers it for
//! the life of the process and refuses to switch, so no later call can point
//! file operations somewhere else.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};
use tauri_plugin_fs::FsExt;

#[derive(Default)]
pub struct HomeState(Mutex<Option<Home>>);

#[derive(Clone, Debug)]
struct Home {
    /// As configured. Returned paths use this form so they match the paths the app builds.
    configured: PathBuf,
    /// With symlinks resolved. All checks and file operations use this form.
    real: PathBuf,
}

/// Folders of the home that files are never sorted into (see RESERVED_FOLDERS in names.ts).
const RESERVED: [&str; 3] = ["dump", "projects", "kendall"];

const SYSTEM_DIRS: [&str; 14] = [
    "/System",
    "/Library",
    "/Applications",
    "/Network",
    "/private",
    "/usr",
    "/bin",
    "/sbin",
    "/opt",
    "/dev",
    "/cores",
    "/etc",
    "/var",
    "/tmp",
];

// ── Commands ──

#[tauri::command(async)]
pub fn allow_kendall_home(
    app: AppHandle,
    state: State<'_, HomeState>,
    home: Option<String>,
) -> Result<(), String> {
    let user_home = app.path().home_dir().map_err(|e| e.to_string())?;
    let path = match home.filter(|h| !h.is_empty()) {
        Some(h) => PathBuf::from(h),
        None => app
            .path()
            .desktop_dir()
            .map_err(|e| e.to_string())?
            .join("kendall"),
    };
    let mut slot = state.0.lock().unwrap_or_else(|e| e.into_inner());
    let registered = register_home(slot.as_ref(), &path, &user_home, &SYSTEM_DIRS)?;
    // Both forms: paths that don't exist yet are compared exactly as they are written.
    for dir in [&registered.configured, &registered.real] {
        app.fs_scope()
            .allow_directory(dir, true)
            .map_err(|e| e.to_string())?;
    }
    *slot = Some(registered);
    Ok(())
}

#[tauri::command(async)]
pub fn move_into_folder(
    state: State<'_, HomeState>,
    source: String,
    folder: String,
) -> Result<String, String> {
    let moved = move_from_dump(&state.get()?, Path::new(&source), &folder)?;
    Ok(moved.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn trash_project(state: State<'_, HomeState>, name: String) -> Result<(), String> {
    match project_dir(&state.get()?, &name)? {
        Some(dir) => move_to_trash(&dir),
        None => Ok(()),
    }
}

impl HomeState {
    fn get(&self) -> Result<Home, String> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
            .ok_or_else(|| "The Kendall home folder isn't set up yet.".into())
    }
}

// ── Choosing the home ──

fn register_home(
    current: Option<&Home>,
    path: &Path,
    user_home: &Path,
    system_dirs: &[&str],
) -> Result<Home, String> {
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return Err("The Kendall home must be a full path.".into());
    }
    let user_home = fs::canonicalize(user_home).map_err(|e| e.to_string())?;
    let real = resolve(path).map_err(|e| format!("Can't open {}: {e}", path.display()))?;

    // Checked before anything is created on disk.
    if current.is_some_and(|c| c.real != real) {
        return Err("Restart Kendall to use a different home folder.".into());
    }
    if let Some(problem) = home_problem(&real, &user_home, system_dirs) {
        return Err(problem.into());
    }

    fs::create_dir_all(&real).map_err(|e| format!("Can't create {}: {e}", path.display()))?;
    if fs::canonicalize(&real).map_err(|e| e.to_string())? != real {
        return Err("The Kendall home changed while it was being set up. Try again.".into());
    }
    Ok(Home {
        configured: path.components().collect(),
        real,
    })
}

/// Resolves symlinks in the part of the path that exists and keeps the rest as it is.
fn resolve(path: &Path) -> io::Result<PathBuf> {
    let mut missing = Vec::new();
    let mut existing = path;
    loop {
        match fs::symlink_metadata(existing) {
            Ok(_) => {
                let mut real = fs::canonicalize(existing)?;
                real.extend(missing.iter().rev());
                return Ok(real);
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let (Some(name), Some(parent)) = (existing.file_name(), existing.parent()) else {
                    return Err(e);
                };
                missing.push(name);
                existing = parent;
            }
            Err(e) => return Err(e),
        }
    }
}

/// Why a resolved path can't be the Kendall home, or None if it can.
fn home_problem(real: &Path, user_home: &Path, system_dirs: &[&str]) -> Option<&'static str> {
    // macOS volumes usually ignore case, so the comparison does too.
    let lower = |p: &Path| PathBuf::from(p.to_string_lossy().to_lowercase());
    let (real, user_home) = (lower(real), lower(user_home));

    if user_home.starts_with(&real) {
        return Some("Choose a folder inside your home folder, not the home folder itself.");
    }
    if real == Path::new("/volumes")
        || system_dirs
            .iter()
            .any(|dir| real.starts_with(lower(Path::new(dir))))
    {
        return Some("That folder belongs to the system. Choose another one.");
    }
    if let Ok(inside) = real.strip_prefix(&user_home) {
        let cloud = ["library/mobile documents", "library/cloudstorage"]
            .iter()
            .any(|dir| inside.starts_with(dir) && inside != Path::new(dir));
        let hidden = inside.to_string_lossy().starts_with('.');
        if hidden || (inside.starts_with("library") && !cloud) {
            return Some("That folder holds app data. Choose another one.");
        }
    }
    None
}

// ── Working inside the home ──

fn check_name(name: &str) -> Result<(), String> {
    let bad = name.trim().is_empty()
        || name.starts_with('.')
        || name
            .chars()
            .any(|c| matches!(c, '/' | '\\' | ':') || c.is_control());
    if bad {
        return Err(format!("\"{name}\" isn't a valid folder name."));
    }
    Ok(())
}

/// True if `path` is a folder, false if nothing is there. A symlink or a file is an error.
fn is_plain_dir(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => Ok(true),
        Ok(_) => Err(format!("{} isn't a regular folder.", path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!("Can't open {}: {e}", path.display())),
    }
}

fn move_from_dump(home: &Home, source: &Path, folder: &str) -> Result<PathBuf, String> {
    check_name(folder)?;
    if RESERVED.contains(&folder.trim().to_lowercase().as_str()) {
        return Err(format!("Files can't be sorted into {folder}."));
    }

    let not_in_dump = || format!("{} isn't a file in the Dump folder.", source.display());
    let (Some(name), Some(parent)) = (source.file_name(), source.parent()) else {
        return Err(not_in_dump());
    };
    let dump = home.real.join("Dump");
    if !source.is_absolute() || !is_plain_dir(&dump)? {
        return Err(not_in_dump());
    }
    let same_dir = match (fs::canonicalize(parent), fs::canonicalize(&dump)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    };
    let from = dump.join(name);
    if !same_dir || !fs::symlink_metadata(&from).is_ok_and(|m| m.is_file()) {
        return Err(not_in_dump());
    }

    let target = home.real.join(folder);
    if !is_plain_dir(&target)? {
        match fs::create_dir(&target) {
            Err(e) if e.kind() != io::ErrorKind::AlreadyExists => {
                return Err(format!("Can't create {folder}: {e}"));
            }
            _ => {}
        }
        if !is_plain_dir(&target)? {
            return Err(format!("Can't create {folder}."));
        }
    }

    let stem = Path::new(name).file_stem().unwrap_or(name).to_string_lossy();
    let extension = Path::new(name)
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for n in 1..10_000 {
        let candidate = if n == 1 {
            name.to_owned()
        } else {
            format!("{stem} ({n}){extension}").into()
        };
        match rename_exclusive(&from, &target.join(&candidate)) {
            Ok(()) => return Ok(home.configured.join(folder).join(candidate)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Can't move {}: {e}", name.to_string_lossy())),
        }
    }
    Err(format!(
        "{folder} already has too many files named {}.",
        name.to_string_lossy()
    ))
}

/// Renames without ever replacing: fails with AlreadyExists if `to` is taken.
#[cfg(target_os = "macos")]
fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};

    let from_c = CString::new(from.as_os_str().as_bytes())?;
    let to_c = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both arguments are valid NUL-terminated strings that outlive the call.
    if unsafe { libc::renamex_np(from_c.as_ptr(), to_c.as_ptr(), libc::RENAME_EXCL) } == 0 {
        return Ok(());
    }
    let err = io::Error::last_os_error();
    if err.raw_os_error() == Some(libc::ENOTSUP) {
        // Some external and network drives can't do an exclusive rename.
        return copy_exclusive(from, to);
    }
    Err(err)
}

#[cfg(not(target_os = "macos"))]
fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    copy_exclusive(from, to)
}

/// Copies into a file that must not exist yet, then removes the original.
fn copy_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    let mut input = fs::File::open(from)?;
    let mut output = fs::File::create_new(to)?;
    let copied = (|| {
        io::copy(&mut input, &mut output)?;
        if let Ok(modified) = input.metadata().and_then(|m| m.modified()) {
            let _ = output.set_modified(modified);
        }
        output.sync_all()?;
        fs::remove_file(from)
    })();
    if copied.is_err() {
        // `to` is the file created above, never one that was there before.
        let _ = fs::remove_file(to);
    }
    copied
}

/// The folder of a project, or None if it doesn't exist.
fn project_dir(home: &Home, name: &str) -> Result<Option<PathBuf>, String> {
    check_name(name)?;
    let projects = home.real.join("Projects");
    if !is_plain_dir(&projects)? {
        return Ok(None);
    }
    let dir = projects.join(name);
    Ok(is_plain_dir(&dir)?.then_some(dir))
}

#[cfg(target_os = "macos")]
fn move_to_trash(path: &Path) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| {
            format!(
                "Couldn't move the folder to the Trash: {}",
                e.localizedDescription()
            )
        })
}

#[cfg(not(target_os = "macos"))]
fn move_to_trash(_path: &Path) -> Result<(), String> {
    Err("Moving to the Trash only works on macOS.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    use tempfile::TempDir;

    fn setup() -> (TempDir, Home) {
        let tmp = TempDir::new().unwrap();
        let real = fs::canonicalize(tmp.path()).unwrap().join("kendall");
        fs::create_dir_all(real.join("Dump")).unwrap();
        fs::create_dir_all(real.join("Projects")).unwrap();
        let home = Home {
            configured: real.clone(),
            real,
        };
        (tmp, home)
    }

    fn dump(home: &Home, name: &str, content: &str) -> PathBuf {
        let path = home.real.join("Dump").join(name);
        fs::write(&path, content).unwrap();
        path
    }

    #[test]
    fn moves_and_creates_the_folder() {
        let (_tmp, home) = setup();
        let source = dump(&home, "a.pdf", "a");
        let moved = move_from_dump(&home, &source, "Taxes").unwrap();
        assert_eq!(moved, home.real.join("Taxes/a.pdf"));
        assert_eq!(fs::read_to_string(moved).unwrap(), "a");
        assert!(!source.exists());
    }

    #[test]
    fn numbers_clashes_and_keeps_every_file() {
        let (_tmp, home) = setup();
        for (name, expected) in [
            ("a.pdf", "a.pdf"),
            ("a.pdf", "a (2).pdf"),
            ("a.pdf", "a (3).pdf"),
            ("README", "README"),
            ("README", "README (2)"),
        ] {
            let source = dump(&home, name, expected);
            let moved = move_from_dump(&home, &source, "Work").unwrap();
            assert_eq!(moved.file_name().unwrap(), expected);
        }
        for name in ["a.pdf", "a (2).pdf", "a (3).pdf", "README", "README (2)"] {
            let kept = fs::read_to_string(home.real.join("Work").join(name)).unwrap();
            assert_eq!(kept, name);
        }
    }

    #[test]
    fn racing_moves_never_lose_a_file() {
        let (_tmp, home) = setup();
        fs::create_dir(home.real.join("Work")).unwrap();
        std::thread::scope(|s| {
            for i in 0..16 {
                let home = &home;
                let source = home.real.join("Dump").join(format!("{i}.txt"));
                fs::write(&source, i.to_string()).unwrap();
                s.spawn(move || {
                    let work = home.real.join("Work");
                    (1..).find(|n| {
                        rename_exclusive(&source, &work.join(format!("same {n}"))).is_ok()
                    })
                });
            }
        });
        let mut contents: Vec<u32> = fs::read_dir(home.real.join("Work"))
            .unwrap()
            .map(|e| fs::read_to_string(e.unwrap().path()).unwrap().parse().unwrap())
            .collect();
        contents.sort();
        assert_eq!(contents, (0..16).collect::<Vec<_>>());
    }

    #[test]
    fn copy_fallback_never_replaces() {
        let (_tmp, home) = setup();
        let source = dump(&home, "a.txt", "new");
        let taken = home.real.join("a.txt");
        fs::write(&taken, "old").unwrap();
        let err = copy_exclusive(&source, &taken).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(&taken).unwrap(), "old");
        assert!(source.exists());

        let free = home.real.join("b.txt");
        copy_exclusive(&source, &free).unwrap();
        assert_eq!(fs::read_to_string(&free).unwrap(), "new");
        assert!(!source.exists());
    }

    #[test]
    fn refuses_bad_folders() {
        let (_tmp, home) = setup();
        let source = dump(&home, "a.pdf", "a");
        for folder in [
            "", " ", ".", "..", "../x", "a/b", "/tmp", "a\\b", "a:b", ".hidden", "a\0b", "Dump",
            "projects", "Kendall",
        ] {
            assert!(move_from_dump(&home, &source, folder).is_err(), "{folder:?}");
        }
        assert!(source.exists());
    }

    #[test]
    fn refuses_sources_outside_dump() {
        let (tmp, home) = setup();
        let outside = tmp.path().join("secret.txt");
        fs::write(&outside, "s").unwrap();
        let nested = home.real.join("Dump/sub");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("n.txt"), "n").unwrap();
        symlink(&outside, home.real.join("Dump/link.txt")).unwrap();
        for source in [
            outside.clone(),
            home.real.join("Dump/../../secret.txt"),
            nested.join("n.txt"),
            nested.clone(),
            home.real.join("Dump/link.txt"),
            home.real.join("Dump/missing.txt"),
            home.real.join("Dump/.."),
            PathBuf::from("Dump/a.pdf"),
        ] {
            assert!(move_from_dump(&home, &source, "Work").is_err(), "{source:?}");
        }
        assert!(outside.exists());
    }

    #[test]
    fn refuses_a_target_that_is_a_symlink() {
        let (tmp, home) = setup();
        let source = dump(&home, "a.pdf", "a");
        symlink(tmp.path(), home.real.join("Work")).unwrap();
        assert!(move_from_dump(&home, &source, "Work").is_err());
        assert!(source.exists());
    }

    #[test]
    fn project_dir_only_accepts_direct_children() {
        let (tmp, home) = setup();
        let projects = home.real.join("Projects");
        fs::create_dir(projects.join("Thesis")).unwrap();
        fs::write(projects.join("file"), "").unwrap();
        symlink(tmp.path(), projects.join("escape")).unwrap();

        assert_eq!(
            project_dir(&home, "Thesis").unwrap(),
            Some(projects.join("Thesis"))
        );
        assert_eq!(project_dir(&home, "Gone").unwrap(), None);
        for name in [
            "", " ", ".", "..", "../Dump", "Thesis/..", "/tmp", "a\\b", "escape", "file",
        ] {
            assert!(project_dir(&home, name).is_err(), "{name:?}");
        }
    }

    #[test]
    fn projects_folder_itself_may_not_be_a_symlink() {
        let (tmp, home) = setup();
        let elsewhere = tmp.path().join("elsewhere");
        fs::create_dir_all(elsewhere.join("Thesis")).unwrap();
        fs::remove_dir(home.real.join("Projects")).unwrap();
        symlink(&elsewhere, home.real.join("Projects")).unwrap();
        assert!(project_dir(&home, "Thesis").is_err());
    }

    #[test]
    fn home_rules() {
        let user = Path::new("/Users/sam");
        let ok = |p: &str| home_problem(Path::new(p), user, &SYSTEM_DIRS).is_none();
        for path in [
            "/Users/sam/Desktop/kendall",
            "/Users/sam/Documents",
            "/Users/Shared/kendall",
            "/Volumes/Backup/kendall",
            "/Users/sam/Library/Mobile Documents/com~apple~CloudDocs/kendall",
        ] {
            assert!(ok(path), "{path}");
        }
        for path in [
            "/",
            "/Users",
            "/Users/sam",
            "/users/SAM",
            "/Volumes",
            "/System/x",
            "/library",
            "/private/etc",
            "/usr/local/kendall",
            "/Users/sam/Library",
            "/Users/sam/Library/Mobile Documents",
            "/Users/sam/Library/Application Support/x",
            "/Users/sam/.ssh",
        ] {
            assert!(!ok(path), "{path}");
        }
    }

    #[test]
    fn registers_once_and_creates_the_folder() {
        let tmp = TempDir::new().unwrap();
        let user = tmp.path();
        let path = user.join("Docs/kendall");
        let home = register_home(None, &path, user, &[]).unwrap();
        assert!(path.is_dir());
        assert_eq!(home.configured, path);

        assert!(register_home(Some(&home), &path, user, &[]).is_ok());
        let other = user.join("other");
        assert!(register_home(Some(&home), &other, user, &[]).is_err());
        assert!(!other.exists());
    }

    #[test]
    fn rejects_unsafe_homes_before_creating_anything() {
        let tmp = TempDir::new().unwrap();
        let user = tmp.path().join("me");
        fs::create_dir(&user).unwrap();
        let system = fs::canonicalize(tmp.path()).unwrap().join("system");
        fs::create_dir(&system).unwrap();
        symlink(&system, user.join("shortcut")).unwrap();
        symlink(&user, user.join("loop")).unwrap();
        let dirs = [system.to_str().unwrap()];

        for path in [
            PathBuf::from("kendall"),
            user.join("a/../../b"),
            user.clone(),
            user.join("loop"),
            user.join("shortcut/new"),
        ] {
            assert!(register_home(None, &path, &user, &dirs).is_err(), "{path:?}");
        }
        assert!(!system.join("new").exists());
    }

    /// Puts one empty folder in the real Trash, so it only runs on request:
    /// cargo test -- --ignored
    #[test]
    #[ignore]
    #[cfg(target_os = "macos")]
    fn moves_to_the_real_trash() {
        let (_tmp, home) = setup();
        let dir = home.real.join("Projects/kendall-trash-test");
        fs::create_dir(&dir).unwrap();
        move_to_trash(&dir).unwrap();
        assert!(!dir.exists());
    }
}
