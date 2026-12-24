//! File operations on the Kendall folder. They never overwrite or permanently delete a file.

use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use objc2_foundation::{NSFileManager, NSString, NSURL};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_fs::FsExt;

#[derive(Default)]
pub struct KendallHome(Mutex<Option<PathBuf>>);

impl KendallHome {
    fn get(&self) -> Result<PathBuf, String> {
        let home = self.0.lock().unwrap().clone();
        home.ok_or("The Kendall folder isn't set up yet.".into())
    }
}

#[tauri::command(async)]
pub fn allow_kendall_home(
    app: AppHandle,
    state: State<KendallHome>,
    home: String,
) -> Result<(), String> {
    let paths = app.path();
    let path = if home.is_empty() {
        paths
            .desktop_dir()
            .map_err(|e| e.to_string())?
            .join("kendall")
    } else {
        PathBuf::from(home)
    };
    create_home(&path, &paths.home_dir().map_err(|e| e.to_string())?)?;

    app.fs_scope()
        .allow_directory(&path, true)
        .map_err(|e| e.to_string())?;
    *state.0.lock().unwrap() = Some(path);
    Ok(())
}

#[tauri::command(async)]
pub fn move_into_folder(
    state: State<KendallHome>,
    source: PathBuf,
    folder: String,
) -> Result<PathBuf, String> {
    move_from_dump(&state.get()?, &source, &folder)
}

#[tauri::command(async)]
pub fn copy_into_dump(state: State<KendallHome>, source: PathBuf) -> Result<PathBuf, String> {
    copy_to_dump(&state.get()?, &source)
}

#[tauri::command(async)]
pub fn return_to_dump(state: State<KendallHome>, source: PathBuf) -> Result<PathBuf, String> {
    move_back_to_dump(&state.get()?, &source)
}

#[tauri::command(async)]
pub fn move_kendall_home(
    app: AppHandle,
    state: State<KendallHome>,
    parent: PathBuf,
) -> Result<PathBuf, String> {
    let old = state.get()?;
    let new = move_home(&old, &parent)?;
    if let Err(e) = app.fs_scope().allow_directory(&new, true) {
        fs::rename(&new, &old).map_err(|_| {
            format!("Your files are now in {}, but Kendall can't open them.", new.display())
        })?;
        return Err(format!("Kendall can't use that place, so nothing was moved. {e}"));
    }
    *state.0.lock().unwrap() = Some(new.clone());
    Ok(new)
}

#[tauri::command(async)]
pub fn trash_project(state: State<KendallHome>, name: String) -> Result<(), String> {
    check_name(&name)?;
    let folder = state.get()?.join("Projects").join(name);
    if folder.exists() {
        move_to_trash(&folder)?;
    }
    Ok(())
}

fn create_home(path: &Path, user_home: &Path) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|e| format!("Can't create {}: {e}", path.display()))?;
    let real_path = fs::canonicalize(path).map_err(|e| e.to_string())?;
    let real_user_home = fs::canonicalize(user_home).map_err(|e| e.to_string())?;
    if real_user_home.starts_with(real_path) {
        return Err("Choose a folder inside your home folder, not the home folder itself.".into());
    }
    Ok(())
}

fn check_name(name: &str) -> Result<(), String> {
    if name.trim().is_empty() || name.starts_with('.') || name.contains(['/', '\\', ':']) {
        return Err(format!("\"{name}\" isn't a valid folder name."));
    }
    Ok(())
}

fn move_from_dump(home: &Path, source: &Path, folder: &str) -> Result<PathBuf, String> {
    check_name(folder)?;
    if source.parent() != Some(&home.join("Dump")) || !source.is_file() {
        return Err(format!("{} isn't a file in Dump.", source.display()));
    }
    let target = home.join(folder);
    fs::create_dir_all(&target).map_err(|e| format!("Can't create {folder}: {e}"))?;
    move_to_free_name(source, &target, source).map_err(|e| e.to_string())
}

/// Moves `source` into `folder`, naming it after `named` or a numbered version of that name.
fn move_to_free_name(source: &Path, folder: &Path, named: &Path) -> io::Result<PathBuf> {
    let destination = reserve_path(folder, named)?;
    if let Err(e) = fs::rename(source, &destination) {
        let _ = fs::remove_file(&destination);
        return Err(e);
    }
    Ok(destination)
}

fn copy_to_dump(home: &Path, source: &Path) -> Result<PathBuf, String> {
    let name = source.file_name().unwrap_or_default().to_string_lossy();
    let failed = |e: io::Error| format!("Couldn't add {name}. {e}");
    if !fs::symlink_metadata(source).map_err(failed)?.is_file() {
        return Err(format!("{name} isn't a file, so it can't be added."));
    }
    if name.starts_with('.') {
        return Err(format!("{name} is a hidden file, so it can't be added."));
    }
    let dump = home.join("Dump");
    let real_dump = fs::canonicalize(&dump).map_err(failed)?;
    if fs::canonicalize(source).map_err(failed)?.starts_with(real_dump) {
        return Err(format!("{name} is already in Dump."));
    }

    // The sorter ignores hidden names, so it never reads a half-copied file.
    let hidden = reserve_path(&dump, Path::new(&format!(".{name}"))).map_err(failed)?;
    let copied = fs::copy(source, &hidden).and_then(|_| move_to_free_name(&hidden, &dump, source));
    if copied.is_err() {
        let _ = fs::remove_file(&hidden);
    }
    copied.map_err(failed)
}

fn move_back_to_dump(home: &Path, source: &Path) -> Result<PathBuf, String> {
    let is_filed = source.parent().is_some_and(|folder| {
        folder.parent() == Some(home)
            && folder
                .file_name()
                .is_some_and(|name| !name.eq_ignore_ascii_case("Dump"))
    });
    let name = source.file_name().unwrap_or_default().to_string_lossy();
    if !is_filed || !source.is_file() {
        return Err(format!("{name} is no longer where Kendall filed it."));
    }
    let dump = home.join("Dump");
    fs::create_dir_all(&dump)
        .and_then(|_| move_to_free_name(source, &dump, source))
        .map_err(|e| format!("Couldn't move {name} back to Dump. {e}"))
}

fn move_home(old: &Path, parent: &Path) -> Result<PathBuf, String> {
    let name = old.file_name().ok_or("The Kendall folder can't be moved.")?;
    let new = parent.join(name);
    let failed = |e: io::Error| format!("Couldn't move the Kendall folder, so nothing changed. {e}");
    let real_old = fs::canonicalize(old).map_err(failed)?;
    if fs::canonicalize(parent).map_err(failed)?.starts_with(real_old) {
        return Err("Choose a place outside the Kendall folder.".into());
    }
    if new.symlink_metadata().is_ok() {
        return Err(format!(
            "There is already something called {} there. Choose another place.",
            name.to_string_lossy()
        ));
    }
    fs::rename(old, &new).map_err(|e| {
        if e.kind() == io::ErrorKind::CrossesDevices {
            "That place is on another disk. Choose one on the same disk.".into()
        } else {
            failed(e)
        }
    })?;
    Ok(new)
}

/// "bill.pdf" becomes "bill (2).pdf" if the folder already has a "bill.pdf". An empty file holds the
/// name, because a rename would silently replace a file that appeared after a simple check.
fn reserve_path(folder: &Path, source: &Path) -> io::Result<PathBuf> {
    let text = |part: Option<&OsStr>| part.unwrap_or_default().to_string_lossy().into_owned();
    let name = text(source.file_name());
    let stem = text(source.file_stem());
    let extension = &name[stem.len()..];

    let mut path = folder.join(&name);
    let mut number = 2;
    while let Err(e) = fs::File::create_new(&path) {
        if e.kind() != io::ErrorKind::AlreadyExists {
            return Err(e);
        }
        path = folder.join(format!("{stem} ({number}){extension}"));
        number += 1;
    }
    Ok(path)
}

fn move_to_trash(path: &Path) -> Result<(), String> {
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| {
            let reason = e.localizedDescription();
            format!("Couldn't move the folder to the Trash: {reason}")
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn setup() -> TempDir {
        let home = TempDir::new().unwrap();
        fs::create_dir(home.path().join("Dump")).unwrap();
        home
    }

    fn drop_file(home: &TempDir, name: &str, content: &str) -> PathBuf {
        let path = home.path().join("Dump").join(name);
        fs::write(&path, content).unwrap();
        path
    }

    #[test]
    fn numbers_clashes_and_keeps_every_file() {
        let home = setup();
        for (name, expected) in [
            ("a.pdf", "a.pdf"),
            ("a.pdf", "a (2).pdf"),
            ("a.pdf", "a (3).pdf"),
            ("README", "README"),
            ("README", "README (2)"),
        ] {
            let source = drop_file(&home, name, expected);
            let moved = move_from_dump(home.path(), &source, "Work").unwrap();
            assert_eq!(moved, home.path().join("Work").join(expected));
            assert!(!source.exists());
        }
        for name in ["a.pdf", "a (2).pdf", "a (3).pdf", "README", "README (2)"] {
            let content = fs::read_to_string(home.path().join("Work").join(name)).unwrap();
            assert_eq!(content, name);
        }
    }

    #[test]
    fn moves_at_the_same_time_never_replace_each_other() {
        let home = setup();
        std::thread::scope(|scope| {
            for i in 0..16 {
                let folder = home.path().join("Dump").join(i.to_string());
                fs::create_dir(&folder).unwrap();
                let source = folder.join("same.txt");
                fs::write(&source, i.to_string()).unwrap();
                let work = home.path().join("Work");
                fs::create_dir_all(&work).unwrap();
                scope.spawn(move || {
                    let destination = reserve_path(&work, &source).unwrap();
                    fs::rename(source, destination).unwrap();
                });
            }
        });
        let mut contents: Vec<u32> = fs::read_dir(home.path().join("Work"))
            .unwrap()
            .map(|entry| fs::read_to_string(entry.unwrap().path()).unwrap().parse().unwrap())
            .collect();
        contents.sort();
        assert_eq!(contents, (0..16).collect::<Vec<_>>());
    }

    #[test]
    fn works_when_the_home_is_a_symlink_but_not_to_the_user_folder() {
        let home = setup();
        let user = TempDir::new().unwrap();
        let link = user.path().join("kendall");
        std::os::unix::fs::symlink(home.path(), &link).unwrap();
        create_home(&link, user.path()).unwrap();
        drop_file(&home, "a.pdf", "a");
        let moved = move_from_dump(&link, &link.join("Dump/a.pdf"), "Work").unwrap();
        assert_eq!(moved, link.join("Work/a.pdf"));

        let loop_link = home.path().join("loop");
        std::os::unix::fs::symlink(user.path(), &loop_link).unwrap();
        assert!(create_home(&loop_link, user.path()).is_err());
    }

    #[test]
    fn refuses_bad_folder_names() {
        let home = setup();
        let source = drop_file(&home, "a.pdf", "a");
        for folder in ["", " ", ".", "..", "../x", "a/b", "/tmp", "a\\b", "a:b", ".hidden"] {
            assert!(move_from_dump(home.path(), &source, folder).is_err(), "{folder:?}");
        }
        assert!(source.exists());
    }

    #[test]
    fn only_moves_files_directly_inside_dump() {
        let home = setup();
        let outside = home.path().join("secret.txt");
        fs::write(&outside, "s").unwrap();
        for source in [
            outside.clone(),
            home.path().join("Dump/../secret.txt"),
            home.path().join("Dump/missing.txt"),
            home.path().join("Dump"),
        ] {
            assert!(move_from_dump(home.path(), &source, "Work").is_err(), "{source:?}");
        }
        assert!(outside.exists());
    }

    #[test]
    fn refuses_the_user_folder_and_anything_above_it() {
        let root = TempDir::new().unwrap();
        let user = root.path().join("me");
        fs::create_dir(&user).unwrap();
        assert!(create_home(&user.join("Desktop/kendall"), &user).is_ok());
        assert!(create_home(&user, &user).is_err());
        assert!(create_home(root.path(), &user).is_err());
        assert!(create_home(Path::new("/"), &user).is_err());
    }

    #[test]
    fn copies_into_dump_without_replacing_or_taking_the_original() {
        let home = setup();
        let outside = TempDir::new().unwrap();
        let source = outside.path().join("a.pdf");
        fs::write(&source, "new").unwrap();
        drop_file(&home, "a.pdf", "old");

        let copy = copy_to_dump(home.path(), &source).unwrap();
        assert_eq!(copy, home.path().join("Dump/a (2).pdf"));
        assert_eq!(fs::read_to_string(&copy).unwrap(), "new");
        assert_eq!(fs::read_to_string(home.path().join("Dump/a.pdf")).unwrap(), "old");
        assert_eq!(fs::read_to_string(&source).unwrap(), "new");
        assert_eq!(fs::read_dir(home.path().join("Dump")).unwrap().count(), 2);
    }

    #[test]
    fn only_copies_regular_files_from_outside_dump() {
        let home = setup();
        let outside = TempDir::new().unwrap();
        let real = outside.path().join("real.txt");
        fs::write(&real, "r").unwrap();
        fs::write(outside.path().join(".secret"), "s").unwrap();
        std::os::unix::fs::symlink(&real, outside.path().join("link.txt")).unwrap();
        let inside = drop_file(&home, "in.txt", "i");
        for source in [
            outside.path().to_path_buf(),
            outside.path().join("missing.txt"),
            outside.path().join("link.txt"),
            outside.path().join(".secret"),
            inside,
        ] {
            assert!(copy_to_dump(home.path(), &source).is_err(), "{source:?}");
        }
        assert_eq!(fs::read_dir(home.path().join("Dump")).unwrap().count(), 1);
    }

    #[test]
    fn returns_filed_files_to_dump() {
        let home = setup();
        drop_file(&home, "a.pdf", "waiting");
        let work = home.path().join("Work");
        fs::create_dir(&work).unwrap();
        fs::write(work.join("a.pdf"), "filed").unwrap();

        let back = move_back_to_dump(home.path(), &work.join("a.pdf")).unwrap();
        assert_eq!(back, home.path().join("Dump/a (2).pdf"));
        assert_eq!(fs::read_to_string(back).unwrap(), "filed");
        assert!(!work.join("a.pdf").exists());
    }

    #[test]
    fn only_returns_files_directly_inside_a_folder() {
        let home = setup();
        let deep = home.path().join("Projects/x");
        fs::create_dir_all(&deep).unwrap();
        fs::write(deep.join("a.txt"), "a").unwrap();
        fs::write(home.path().join("root.txt"), "r").unwrap();
        for source in [
            drop_file(&home, "d.txt", "d"),
            deep.join("a.txt"),
            home.path().join("root.txt"),
            home.path().join("Projects/../root.txt"),
            home.path().join("Projects"),
        ] {
            assert!(move_back_to_dump(home.path(), &source).is_err(), "{source:?}");
            assert!(source.exists());
        }
    }

    #[test]
    fn moves_the_whole_home_keeping_its_name() {
        let root = TempDir::new().unwrap();
        let old = root.path().join("kendall");
        let parent = root.path().join("Documents");
        fs::create_dir_all(old.join("Work")).unwrap();
        fs::create_dir(&parent).unwrap();
        fs::write(old.join("Work/a.txt"), "a").unwrap();

        let new = move_home(&old, &parent).unwrap();
        assert_eq!(new, parent.join("kendall"));
        assert_eq!(fs::read_to_string(new.join("Work/a.txt")).unwrap(), "a");
        assert!(!old.exists());
    }

    #[test]
    fn refuses_to_move_the_home_onto_something_or_into_itself() {
        let root = TempDir::new().unwrap();
        let old = root.path().join("kendall");
        fs::create_dir_all(old.join("Work")).unwrap();
        let taken = root.path().join("taken");
        fs::create_dir_all(taken.join("kendall")).unwrap();
        for parent in [
            old.clone(),
            old.join("Work"),
            taken,
            root.path().to_path_buf(),
            root.path().join("missing"),
        ] {
            assert!(move_home(&old, &parent).is_err(), "{parent:?}");
            assert!(old.join("Work").exists());
        }
    }
}
