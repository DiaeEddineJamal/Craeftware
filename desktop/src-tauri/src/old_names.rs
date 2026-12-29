//! What the app kept under its name from before Craeftware (DECISIONS.md D218), brought to the new one before
//! anything opens it: the platform's data (~/.frescokit) and the window's own (its language, theme, drafts).

use std::path::{Path, PathBuf};

/// The platform's data folder. The same rule as `homeIn` in apps/platform/server/home.ts: moved once, a link left
/// under the old name, used where it is while something holds it.
pub fn home_in(user: &Path) -> PathBuf {
    let (home, old) = (user.join(".craeftware"), user.join(".frescokit"));
    if home.exists() || !is_folder(&old) {
        return home;
    }
    if std::fs::rename(&old, &home).is_err() {
        return old;
    }
    link(&old, &home);
    home
}

/// The window's data, in each folder that may hold it; before the window exists, as it locks them.
pub fn move_window_data(folders: &[Option<PathBuf>]) {
    for dir in folders.iter().flatten() {
        let (new, old) = (dir.join("dev.craeftware.platform"), dir.join("dev.frescokit.platform"));
        if !new.exists() && is_folder(&old) {
            let _ = std::fs::rename(old, new);
        }
    }
}

/// A folder of its own, not a link.
fn is_folder(p: &Path) -> bool {
    p.symlink_metadata().map(|m| m.is_dir()).unwrap_or(false)
}

/// A junction, which needs no right of its own, unlike Windows's symbolic links.
#[cfg(windows)]
fn link(at: &Path, to: &Path) {
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(at)
        .arg(to)
        .creation_flags(0x0800_0000) // no console window
        .output();
}
#[cfg(not(windows))]
fn link(at: &Path, to: &Path) {
    let _ = std::os::unix::fs::symlink(to, at);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("craeftware {name} {}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn moves_the_data_once_and_leaves_a_link() {
        let user = folder("home");
        assert_eq!(home_in(&user), user.join(".craeftware"));
        fs::create_dir(user.join(".frescokit")).unwrap();
        fs::write(user.join(".frescokit/platform.json"), "{}").unwrap();
        assert_eq!(home_in(&user), user.join(".craeftware"));
        assert!(user.join(".craeftware/platform.json").exists());
        assert!(user.join(".frescokit/platform.json").exists(), "the old address still works");
        assert_eq!(home_in(&user), user.join(".craeftware"));
        let _ = fs::remove_dir_all(&user);
    }

    #[test]
    fn moves_the_windows_data_but_never_over_newer_data() {
        let dir = folder("window");
        fs::create_dir(dir.join("dev.frescokit.platform")).unwrap();
        fs::write(dir.join("dev.frescokit.platform/a"), "old").unwrap();
        move_window_data(&[None, Some(dir.clone())]);
        assert_eq!(fs::read_to_string(dir.join("dev.craeftware.platform/a")).unwrap(), "old");
        fs::create_dir(dir.join("dev.frescokit.platform")).unwrap();
        move_window_data(&[Some(dir.clone())]);
        assert!(dir.join("dev.craeftware.platform/a").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
