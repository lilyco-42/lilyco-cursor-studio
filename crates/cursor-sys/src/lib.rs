//! Native OS cursor theme installer and live 1-click switcher for Linux (KDE / GNOME / Hyprland)
//! and Windows 10/11 (`HKCU\Control Panel\Cursors` + `SystemParametersInfoW(SPI_SETCURSORS)`).

use std::collections::BTreeSet;
use std::path::PathBuf;

#[cfg(target_os = "windows")]
use cursor_core::CursorRole;
use cursor_core::{sanitize_theme_name, CursorError, SlotBundle};
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Structured OS cursor operation error.
#[derive(Debug, Error)]
pub enum SysCursorError {
    #[error("[E_SYS_CODEC] {0}")]
    Codec(#[from] CursorError),
    #[error("[E_SYS_IO] {0}")]
    Io(#[from] std::io::Error),
    #[error("[E_SYS_CMD] {tool} failed: {detail}")]
    CommandFailed { tool: &'static str, detail: String },
    #[error("[E_SYS_INVALID_THEME] invalid theme name: {0}")]
    InvalidTheme(String),
}

/// Live OS cursor status snapshot (<= 4 fields).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OsCursorStatus {
    pub os: String,
    pub desktop: String,
    pub active_theme: String,
    pub installed_themes: Vec<String>,
}

/// Result of installing and switching a theme (<= 4 fields).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyResult {
    pub theme_name: String,
    pub install_dir: String,
    pub switched: bool,
    pub note: String,
}

/// Query current OS, desktop environment, active cursor theme, and installed themes.
pub fn inspect_status() -> OsCursorStatus {
    #[cfg(target_os = "linux")]
    {
        linux_impl::inspect_status()
    }
    #[cfg(target_os = "windows")]
    {
        windows_impl::inspect_status()
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        OsCursorStatus {
            os: std::env::consts::OS.to_string(),
            desktop: "unsupported".to_string(),
            active_theme: "default".to_string(),
            installed_themes: Vec::new(),
        }
    }
}

/// Install encoded cursor slots into user OS directory and switch active cursor immediately.
pub fn install_and_switch(
    theme_name: &str,
    slots: &[SlotBundle],
    inherits: &str,
    site_url: &str,
) -> Result<ApplyResult, SysCursorError> {
    if slots.is_empty() {
        return Err(SysCursorError::Codec(CursorError::EmptyPack));
    }
    let safe = sanitize_theme_name(theme_name, "LilycoPetCursor", 36);
    #[cfg(target_os = "linux")]
    {
        linux_impl::install_and_switch(&safe, slots, inherits, site_url)
    }
    #[cfg(target_os = "windows")]
    {
        let _ = (inherits, site_url);
        windows_impl::install_and_switch(&safe, slots)
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        let _ = (safe, inherits, site_url);
        Err(SysCursorError::CommandFailed {
            tool: "os-cursor",
            detail: "live cursor switching is supported on Linux and Windows".to_string(),
        })
    }
}

/// Switch live OS cursor to an already-installed theme name.
pub fn switch_theme(theme_name: &str) -> Result<ApplyResult, SysCursorError> {
    let trimmed = theme_name.trim();
    if trimmed.is_empty()
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == ' ')
    {
        return Err(SysCursorError::InvalidTheme(trimmed.to_string()));
    }
    #[cfg(target_os = "linux")]
    {
        linux_impl::switch_theme(trimmed)
    }
    #[cfg(target_os = "windows")]
    {
        windows_impl::switch_theme(trimmed)
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        Err(SysCursorError::CommandFailed {
            tool: "os-cursor",
            detail: "unsupported OS".to_string(),
        })
    }
}

/// Restore OS default cursor theme (`breeze_cursors` / `Adwaita` / Windows Default).
pub fn restore_default() -> Result<ApplyResult, SysCursorError> {
    #[cfg(target_os = "linux")]
    {
        linux_impl::restore_default()
    }
    #[cfg(target_os = "windows")]
    {
        windows_impl::restore_default()
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        Err(SysCursorError::CommandFailed {
            tool: "os-cursor",
            detail: "unsupported OS".to_string(),
        })
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::*;
    use cursor_core::linux::{build_index_theme, encode_xcursor};
    use std::fs;
    use std::os::unix::fs::symlink;
    use std::process::Command;

    fn home_dir() -> PathBuf {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/tmp"))
    }

    fn detect_desktop() -> String {
        std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_else(|_| "Linux".to_string())
    }

    fn list_kde_themes() -> (String, Vec<String>) {
        let out = Command::new("plasma-apply-cursortheme")
            .arg("--list-themes")
            .output();
        let Ok(o) = out else {
            return (String::new(), Vec::new());
        };
        let text = String::from_utf8_lossy(&o.stdout);
        let mut active = String::new();
        let mut themes = Vec::new();
        for line in text.lines() {
            let Some(start) = line.find('[') else {
                continue;
            };
            let Some(end) = line[start + 1..].find(']') else {
                continue;
            };
            let id = line[start + 1..start + 1 + end].trim().to_string();
            if id.is_empty() {
                continue;
            }
            if line.contains("当前") || line.to_ascii_lowercase().contains("current") {
                active = id.clone();
            }
            themes.push(id);
        }
        (active, themes)
    }

    fn scan_icon_dirs() -> Vec<String> {
        let mut found = BTreeSet::new();
        let home = home_dir();
        let roots = [
            home.join(".icons"),
            home.join(".local/share/icons"),
            PathBuf::from("/usr/share/icons"),
        ];
        for root in roots {
            let Ok(entries) = fs::read_dir(root) else {
                continue;
            };
            for entry in entries.flatten() {
                let p = entry.path();
                if p.join("cursors").is_dir() {
                    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                        found.insert(name.to_string());
                    }
                }
            }
        }
        found.into_iter().collect()
    }

    pub fn inspect_status() -> OsCursorStatus {
        let desktop = detect_desktop();
        let (mut active, mut themes) = list_kde_themes();
        if themes.is_empty() {
            themes = scan_icon_dirs();
        }
        if active.is_empty() {
            if let Ok(out) = Command::new("gsettings")
                .args(["get", "org.gnome.desktop.interface", "cursor-theme"])
                .output()
            {
                active = String::from_utf8_lossy(&out.stdout)
                    .trim()
                    .trim_matches('\'')
                    .to_string();
            }
        }
        if active.is_empty() {
            active = "default".to_string();
        }
        OsCursorStatus {
            os: "linux".to_string(),
            desktop,
            active_theme: active,
            installed_themes: themes,
        }
    }

    pub fn install_and_switch(
        safe: &str,
        slots: &[SlotBundle],
        inherits: &str,
        site_url: &str,
    ) -> Result<ApplyResult, SysCursorError> {
        let home = home_dir();
        let local_dir = home.join(".local/share/icons").join(safe);
        let cursors_dir = local_dir.join("cursors");
        if local_dir.exists() {
            fs::remove_dir_all(&local_dir)?;
        }
        fs::create_dir_all(&cursors_dir)?;
        fs::write(
            local_dir.join("index.theme"),
            build_index_theme(safe, inherits, site_url),
        )?;

        let mut used = BTreeSet::<&str>::new();
        for slot in slots {
            let flat_frames: Vec<_> = slot.steps.iter().flatten().cloned().collect();
            if flat_frames.is_empty() {
                continue;
            }
            let xcur = encode_xcursor(&flat_frames)?;
            let primary = slot.role.xcur_primary();
            used.insert(primary);
            fs::write(cursors_dir.join(primary), xcur)?;
            for &alias in slot.role.xcur_aliases() {
                if used.insert(alias) {
                    let link_path = cursors_dir.join(alias);
                    let _ = fs::remove_file(&link_path);
                    symlink(primary, link_path)?;
                }
            }
        }

        // KDE Plasma 6 plasma-apply-cursortheme discovers themes under ~/.icons/
        let legacy_icons = home.join(".icons");
        fs::create_dir_all(&legacy_icons)?;
        let link_dst = legacy_icons.join(safe);
        if link_dst.symlink_metadata().is_ok() {
            let _ = fs::remove_file(&link_dst).or_else(|_| fs::remove_dir_all(&link_dst));
        }
        symlink(&local_dir, &link_dst)?;

        let mut res = switch_theme(safe)?;
        res.install_dir = local_dir.display().to_string();
        Ok(res)
    }

    pub fn switch_theme(theme_name: &str) -> Result<ApplyResult, SysCursorError> {
        let desktop = detect_desktop().to_ascii_lowercase();
        let mut switched = false;
        let note;

        if desktop.contains("kde")
            || Command::new("plasma-apply-cursortheme")
                .arg("--version")
                .output()
                .is_ok()
        {
            let out = Command::new("plasma-apply-cursortheme")
                .arg(theme_name)
                .output()?;
            if !out.status.success() {
                return Err(SysCursorError::CommandFailed {
                    tool: "plasma-apply-cursortheme",
                    detail: String::from_utf8_lossy(&out.stderr).trim().to_string(),
                });
            }
            switched = true;
            note = String::from_utf8_lossy(&out.stdout).trim().to_string();
        } else if desktop.contains("gnome") || desktop.contains("cinnamon") {
            let out = Command::new("gsettings")
                .args([
                    "set",
                    "org.gnome.desktop.interface",
                    "cursor-theme",
                    theme_name,
                ])
                .output()?;
            switched = out.status.success();
            note = format!("Applied GNOME cursor-theme={theme_name}");
        } else if desktop.contains("hyprland") {
            let out = Command::new("hyprctl")
                .args(["setcursor", theme_name, "32"])
                .output()?;
            switched = out.status.success();
            note = format!("Applied Hyprland cursor {theme_name}");
        } else {
            note = format!("Installed {theme_name} to ~/.local/share/icons and ~/.icons");
        }

        Ok(ApplyResult {
            theme_name: theme_name.to_string(),
            install_dir: home_dir()
                .join(".local/share/icons")
                .join(theme_name)
                .display()
                .to_string(),
            switched,
            note,
        })
    }

    pub fn restore_default() -> Result<ApplyResult, SysCursorError> {
        let status = inspect_status();
        let candidates = ["breeze_cursors", "Adwaita", "DMZ-White", "default"];
        for c in candidates {
            if status.installed_themes.iter().any(|t| t == c) {
                return switch_theme(c);
            }
        }
        switch_theme("breeze_cursors")
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::*;
    use cursor_core::win::{encode_ani, encode_cur};
    use std::ffi::OsStr;
    use std::fs;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Registry::{
        RegCreateKeyExW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
        REG_EXPAND_SZ, REG_SZ,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETCURSORS,
    };

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn base_dir() -> PathBuf {
        std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("C:\\Users\\Public"))
            .join("LilycoCursors")
    }

    fn set_reg_str(
        subkey: &str,
        name: &str,
        value: &str,
        reg_type: u32,
    ) -> Result<(), SysCursorError> {
        let mut hkey: HKEY = std::ptr::null_mut();
        let sub = wide(subkey);
        let status = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                sub.as_ptr(),
                0,
                std::ptr::null_mut(),
                0,
                KEY_WRITE,
                std::ptr::null(),
                &mut hkey,
                std::ptr::null_mut(),
            )
        };
        if status != 0 {
            return Err(SysCursorError::CommandFailed {
                tool: "RegCreateKeyExW",
                detail: format!("win32 error {status}"),
            });
        }
        let wname = wide(name);
        let wval = wide(value);
        let bytes_len = (wval.len() * 2) as u32;
        let res = unsafe {
            RegSetValueExW(
                hkey,
                wname.as_ptr(),
                0,
                reg_type,
                wval.as_ptr() as *const u8,
                bytes_len,
            )
        };
        if res != 0 {
            return Err(SysCursorError::CommandFailed {
                tool: "RegSetValueExW",
                detail: format!("win32 error {res}"),
            });
        }
        Ok(())
    }

    fn reload_win32_cursors() {
        unsafe {
            SystemParametersInfoW(
                SPI_SETCURSORS,
                0,
                std::ptr::null_mut(),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
        }
    }

    pub fn inspect_status() -> OsCursorStatus {
        let mut themes = Vec::new();
        if let Ok(entries) = fs::read_dir(base_dir()) {
            for e in entries.flatten() {
                if e.path().is_dir() {
                    if let Some(n) = e.file_name().to_str() {
                        themes.push(n.to_string());
                    }
                }
            }
        }
        OsCursorStatus {
            os: "windows".to_string(),
            desktop: "Windows".to_string(),
            active_theme: "Windows".to_string(),
            installed_themes: themes,
        }
    }

    pub fn install_and_switch(
        safe: &str,
        slots: &[SlotBundle],
    ) -> Result<ApplyResult, SysCursorError> {
        let dir = base_dir().join(safe);
        fs::create_dir_all(&dir)?;
        let mut scheme_slots: [String; 15] = Default::default();

        for slot in slots {
            if slot.steps.is_empty() {
                continue;
            }
            let (fname, bytes) = if slot.steps.len() > 1 {
                (
                    format!("{}.ani", slot.role.win_file_base()),
                    encode_ani(&slot.steps)?,
                )
            } else {
                (
                    format!("{}.cur", slot.role.win_file_base()),
                    encode_cur(&slot.steps[0])?,
                )
            };
            let full = dir.join(&fname);
            fs::write(&full, bytes)?;
            let full_str = full.display().to_string();
            set_reg_str(
                "Control Panel\\Cursors",
                slot.role.win_reg_value(),
                &full_str,
                REG_EXPAND_SZ,
            )?;
            scheme_slots[slot.role.win_scheme_index()] = full_str;
        }
        set_reg_str("Control Panel\\Cursors", "", safe, REG_SZ)?;
        set_reg_str(
            "Control Panel\\Cursors\\Schemes",
            safe,
            &scheme_slots.join(","),
            REG_EXPAND_SZ,
        )?;
        reload_win32_cursors();

        Ok(ApplyResult {
            theme_name: safe.to_string(),
            install_dir: dir.display().to_string(),
            switched: true,
            note: "Applied live via Win32 SystemParametersInfoW(SPI_SETCURSORS)".to_string(),
        })
    }

    pub fn switch_theme(theme_name: &str) -> Result<ApplyResult, SysCursorError> {
        let dir = base_dir().join(theme_name);
        if !dir.is_dir() {
            return Err(SysCursorError::InvalidTheme(theme_name.to_string()));
        }
        let roles = [
            CursorRole::Arrow,
            CursorRole::Hand,
            CursorRole::IBeam,
            CursorRole::Wait,
            CursorRole::AppStarting,
            CursorRole::Unavailable,
        ];
        for role in roles {
            let ani = dir.join(format!("{}.ani", role.win_file_base()));
            let cur = dir.join(format!("{}.cur", role.win_file_base()));
            let path = if ani.exists() {
                ani
            } else if cur.exists() {
                cur
            } else {
                continue;
            };
            set_reg_str(
                "Control Panel\\Cursors",
                role.win_reg_value(),
                &path.display().to_string(),
                REG_EXPAND_SZ,
            )?;
        }
        set_reg_str("Control Panel\\Cursors", "", theme_name, REG_SZ)?;
        reload_win32_cursors();
        Ok(ApplyResult {
            theme_name: theme_name.to_string(),
            install_dir: dir.display().to_string(),
            switched: true,
            note: "Switched active Windows cursor theme".to_string(),
        })
    }

    pub fn restore_default() -> Result<ApplyResult, SysCursorError> {
        let _ = RegOpenKeyExW;
        for role in [
            CursorRole::Arrow,
            CursorRole::Hand,
            CursorRole::IBeam,
            CursorRole::Wait,
            CursorRole::AppStarting,
            CursorRole::Unavailable,
        ] {
            set_reg_str(
                "Control Panel\\Cursors",
                role.win_reg_value(),
                "",
                REG_EXPAND_SZ,
            )?;
        }
        set_reg_str("Control Panel\\Cursors", "", "", REG_SZ)?;
        reload_win32_cursors();
        Ok(ApplyResult {
            theme_name: "Windows Default".to_string(),
            install_dir: String::new(),
            switched: true,
            note: "Restored Windows default cursors".to_string(),
        })
    }
}
