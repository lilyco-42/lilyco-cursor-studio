//! Cross-platform 1-click Start Menu & Desktop shortcut registration
//! for Linux (XDG `.desktop` + hicolor 256px icon + `~/.local/bin` symlink),
//! Windows (Desktop + Start Menu `.lnk` via WScript.Shell), and macOS (`~/Applications/*.app`).

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::SysCursorError;

/// Embedded 256×256 PNG application icon (zero runtime asset dependency).
#[cfg(target_os = "linux")]
const APP_ICON_PNG: &[u8] = include_bytes!("../../../config/linux/icon-256.png");

/// Cross-platform shortcut registration status (<= 4 fields).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShortcutStatus {
    pub installed: bool,
    pub menu_path: String,
    pub desktop_path: String,
    pub target_exec: String,
}

/// Resolve the launchable executable path (prefers `$APPIMAGE` when running inside a Linux AppImage).
pub fn resolve_launch_target() -> Result<PathBuf, SysCursorError> {
    if let Some(appimage) = std::env::var_os("APPIMAGE") {
        let p = PathBuf::from(appimage);
        if p.is_file() {
            return Ok(p);
        }
    }
    std::env::current_exe().map_err(SysCursorError::Io)
}

/// Query whether Start Menu / Desktop shortcuts are currently registered.
pub fn inspect_shortcut() -> ShortcutStatus {
    #[cfg(target_os = "linux")]
    {
        linux_sc::inspect()
    }
    #[cfg(target_os = "windows")]
    {
        windows_sc::inspect()
    }
    #[cfg(target_os = "macos")]
    {
        macos_sc::inspect()
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
    {
        ShortcutStatus {
            installed: false,
            menu_path: String::new(),
            desktop_path: String::new(),
            target_exec: String::new(),
        }
    }
}

/// Install Start Menu + Desktop shortcuts (and icon / CLI symlink on Linux).
pub fn install_shortcut() -> Result<ShortcutStatus, SysCursorError> {
    let target = resolve_launch_target()?;
    #[cfg(target_os = "linux")]
    {
        linux_sc::install(&target)
    }
    #[cfg(target_os = "windows")]
    {
        windows_sc::install(&target)
    }
    #[cfg(target_os = "macos")]
    {
        macos_sc::install(&target)
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
    {
        let _ = target;
        Err(SysCursorError::CommandFailed {
            tool: "shortcut",
            detail: "unsupported OS".to_string(),
        })
    }
}

/// Remove registered Start Menu & Desktop shortcuts cleanly.
pub fn uninstall_shortcut() -> Result<ShortcutStatus, SysCursorError> {
    #[cfg(target_os = "linux")]
    {
        linux_sc::uninstall()
    }
    #[cfg(target_os = "windows")]
    {
        windows_sc::uninstall()
    }
    #[cfg(target_os = "macos")]
    {
        macos_sc::uninstall()
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
    {
        Ok(inspect_shortcut())
    }
}

#[cfg(target_os = "linux")]
mod linux_sc {
    use super::*;
    use std::fs;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use std::path::Path;
    use std::process::Command;

    const DESKTOP_ID: &str = "lilyco-cursor-studio.desktop";
    const DESKTOP_SHORTCUT_NAME: &str = "LilycoCursorStudio.desktop";
    const ICON_NAME: &str = "lilyco-cursor-studio";

    fn home_dir() -> PathBuf {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/tmp"))
    }

    fn detect_desktop_dir(home: &Path) -> Option<PathBuf> {
        if let Ok(out) = Command::new("xdg-user-dir").arg("DESKTOP").output() {
            if out.status.success() {
                let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !raw.is_empty() {
                    let p = PathBuf::from(&raw);
                    if p != home && p.is_dir() {
                        return Some(p);
                    }
                }
            }
        }
        for name in ["桌面", "Desktop"] {
            let p = home.join(name);
            if p.is_dir() {
                return Some(p);
            }
        }
        None
    }

    fn quote_desktop_exec(p: &Path) -> String {
        let s = p.display().to_string();
        if s.contains(' ') || s.contains('"') {
            format!("\"{}\"", s.replace('"', "\\\""))
        } else {
            s
        }
    }

    fn desktop_entry_content(exec_path: &Path) -> String {
        let exec_cmd = quote_desktop_exec(exec_path);
        format!(
            "[Desktop Entry]\n\
             Version=1.0\n\
             Type=Application\n\
             Name=Lilyco Cursor Studio\n\
             Name[zh_CN]=Lilyco 鼠标工坊\n\
             GenericName=Mouse Cursor Studio\n\
             GenericName[zh_CN]=动态鼠标皮肤桌面工坊\n\
             Comment=Pet, Anime & Honor of Kings Animated Mouse Cursor Studio\n\
             Comment[zh_CN]=萌宠、二次元与王者荣耀全英雄动态鼠标皮肤一键换肤工坊\n\
             Exec={exec_cmd}\n\
             TryExec={exec_cmd}\n\
             Icon={ICON_NAME}\n\
             Categories=Utility;Graphics;\n\
             Keywords=cursor;mouse;theme;lilyco;鼠标;光标;皮肤;\n\
             StartupNotify=true\n\
             Terminal=false\n"
        )
    }

    pub fn inspect() -> ShortcutStatus {
        let home = home_dir();
        let menu = home.join(".local/share/applications").join(DESKTOP_ID);
        let desktop = detect_desktop_dir(&home)
            .map(|d| d.join(DESKTOP_SHORTCUT_NAME))
            .unwrap_or_default();
        let target = resolve_launch_target()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        ShortcutStatus {
            installed: menu.is_file(),
            menu_path: menu.display().to_string(),
            desktop_path: if desktop.as_os_str().is_empty() {
                String::new()
            } else {
                desktop.display().to_string()
            },
            target_exec: target,
        }
    }

    pub fn install(target: &Path) -> Result<ShortcutStatus, SysCursorError> {
        let home = home_dir();
        let icon_dir = home.join(".local/share/icons/hicolor/256x256/apps");
        fs::create_dir_all(&icon_dir)?;
        fs::write(icon_dir.join(format!("{ICON_NAME}.png")), APP_ICON_PNG)?;

        let apps_dir = home.join(".local/share/applications");
        fs::create_dir_all(&apps_dir)?;
        let menu_path = apps_dir.join(DESKTOP_ID);
        let content = desktop_entry_content(target);
        fs::write(&menu_path, &content)?;
        let _ = fs::set_permissions(&menu_path, fs::Permissions::from_mode(0o755));

        let mut desktop_out = String::new();
        if let Some(desk_dir) = detect_desktop_dir(&home) {
            let desk_file = desk_dir.join(DESKTOP_SHORTCUT_NAME);
            fs::write(&desk_file, &content)?;
            let _ = fs::set_permissions(&desk_file, fs::Permissions::from_mode(0o755));
            let _ = Command::new("gio")
                .args([
                    "set",
                    &desk_file.display().to_string(),
                    "metadata::trusted",
                    "true",
                ])
                .output();
            desktop_out = desk_file.display().to_string();
        }

        let bin_dir = home.join(".local/bin");
        if fs::create_dir_all(&bin_dir).is_ok() {
            let link = bin_dir.join("lilyco-cursor-studio");
            if link.symlink_metadata().is_ok() {
                let _ = fs::remove_file(&link);
            }
            let _ = symlink(target, &link);
        }

        // Best-effort refresh of XDG / KDE / GTK icon & menu caches
        let _ = Command::new("update-desktop-database")
            .arg(&apps_dir)
            .output();
        let _ = Command::new("gtk-update-icon-cache")
            .args([
                "-q",
                "-t",
                "-f",
                &home
                    .join(".local/share/icons/hicolor")
                    .display()
                    .to_string(),
            ])
            .output();
        let _ = Command::new("kbuildsycoca6").output();
        let _ = Command::new("kbuildsycoca5").output();

        Ok(ShortcutStatus {
            installed: true,
            menu_path: menu_path.display().to_string(),
            desktop_path: desktop_out,
            target_exec: target.display().to_string(),
        })
    }

    pub fn uninstall() -> Result<ShortcutStatus, SysCursorError> {
        let home = home_dir();
        let menu_path = home.join(".local/share/applications").join(DESKTOP_ID);
        let _ = fs::remove_file(&menu_path);
        if let Some(desk_dir) = detect_desktop_dir(&home) {
            let _ = fs::remove_file(desk_dir.join(DESKTOP_SHORTCUT_NAME));
        }
        let _ = fs::remove_file(home.join(".local/bin/lilyco-cursor-studio"));
        let _ = Command::new("update-desktop-database")
            .arg(home.join(".local/share/applications"))
            .output();
        Ok(inspect())
    }
}

#[cfg(target_os = "windows")]
mod windows_sc {
    use super::*;
    use std::path::Path;
    use std::process::Command;

    fn shortcut_paths() -> (PathBuf, PathBuf) {
        let appdata = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        let profile = std::env::var_os("USERPROFILE")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        let menu = appdata
            .join("Microsoft\\Windows\\Start Menu\\Programs\\Lilyco Cursor Studio\\Lilyco Cursor Studio.lnk");
        let desktop = profile.join("Desktop\\Lilyco Cursor Studio.lnk");
        (menu, desktop)
    }

    fn ps_escape(s: &str) -> String {
        s.replace('\'', "''")
    }

    pub fn inspect() -> ShortcutStatus {
        let (menu, desktop) = shortcut_paths();
        let target = resolve_launch_target()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        ShortcutStatus {
            installed: menu.is_file() || desktop.is_file(),
            menu_path: menu.display().to_string(),
            desktop_path: desktop.display().to_string(),
            target_exec: target,
        }
    }

    pub fn install(target: &Path) -> Result<ShortcutStatus, SysCursorError> {
        let (menu, desktop) = shortcut_paths();
        if let Some(parent) = menu.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let work_dir = target
            .parent()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        let script = format!(
            "$ws = New-Object -ComObject WScript.Shell; \
             foreach ($lnk in @('{}','{}')) {{ \
               $s = $ws.CreateShortcut($lnk); \
               $s.TargetPath = '{}'; \
               $s.WorkingDirectory = '{}'; \
               $s.Description = 'Lilyco Cursor Studio - Animated Mouse Cursor Switcher'; \
               $s.Save(); \
             }}",
            ps_escape(&menu.display().to_string()),
            ps_escape(&desktop.display().to_string()),
            ps_escape(&target.display().to_string()),
            ps_escape(&work_dir),
        );
        let out = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .output()?;
        if !out.status.success() {
            return Err(SysCursorError::CommandFailed {
                tool: "powershell",
                detail: String::from_utf8_lossy(&out.stderr).trim().to_string(),
            });
        }
        Ok(ShortcutStatus {
            installed: true,
            menu_path: menu.display().to_string(),
            desktop_path: desktop.display().to_string(),
            target_exec: target.display().to_string(),
        })
    }

    pub fn uninstall() -> Result<ShortcutStatus, SysCursorError> {
        let (menu, desktop) = shortcut_paths();
        let _ = std::fs::remove_file(&menu);
        let _ = std::fs::remove_file(&desktop);
        Ok(inspect())
    }
}

#[cfg(target_os = "macos")]
mod macos_sc {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::Path;

    fn bundle_path() -> PathBuf {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/tmp"))
            .join("Applications/Lilyco Cursor Studio.app")
    }

    pub fn inspect() -> ShortcutStatus {
        let app = bundle_path();
        let target = resolve_launch_target()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        ShortcutStatus {
            installed: app.is_dir(),
            menu_path: app.display().to_string(),
            desktop_path: String::new(),
            target_exec: target,
        }
    }

    pub fn install(target: &Path) -> Result<ShortcutStatus, SysCursorError> {
        let app = bundle_path();
        let macos_dir = app.join("Contents/MacOS");
        fs::create_dir_all(&macos_dir)?;
        let plist = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
            <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
            <plist version=\"1.0\"><dict>\n\
            <key>CFBundleName</key><string>Lilyco Cursor Studio</string>\n\
            <key>CFBundleIdentifier</key><string>top.lilyco42.cursor-studio</string>\n\
            <key>CFBundleExecutable</key><string>launcher</string>\n\
            <key>CFBundlePackageType</key><string>APPL</string>\n\
            </dict></plist>\n";
        fs::write(app.join("Contents/Info.plist"), plist)?;
        let launcher = macos_dir.join("launcher");
        fs::write(
            &launcher,
            format!(
                "#!/usr/bin/env bash\nexec \"{}\" \"$@\"\n",
                target.display()
            ),
        )?;
        let _ = fs::set_permissions(&launcher, fs::Permissions::from_mode(0o755));
        Ok(ShortcutStatus {
            installed: true,
            menu_path: app.display().to_string(),
            desktop_path: String::new(),
            target_exec: target.display().to_string(),
        })
    }

    pub fn uninstall() -> Result<ShortcutStatus, SysCursorError> {
        let _ = fs::remove_dir_all(bundle_path());
        Ok(inspect())
    }
}
