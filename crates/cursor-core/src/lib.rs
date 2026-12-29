#![no_std]
//! Pure `no_std` + `alloc` cross-platform cursor binary codecs (`.cur`, `.ani`, `Install.inf`,
//! Store `.zip`, Linux `Xcur`, POSIX `ustar` `.tar`). Zero C deps, zero panics.

extern crate alloc;

use alloc::string::{String, ToString};
use alloc::vec::Vec;
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub mod linux;
pub mod win;

/// Structured codec error codes (never panics in library code).
#[derive(Debug, Error, PartialEq, Eq)]
pub enum CursorError {
    #[error("[E_CURSOR_INVALID_SIZE] cursor size must be 1..=256, got {0}")]
    InvalidSize(u16),
    #[error("[E_CURSOR_PIXEL_LEN] expected {expected} RGBA bytes, got {actual}")]
    PixelLengthMismatch { expected: usize, actual: usize },
    #[error("[E_CURSOR_EMPTY_FRAMES] at least one cursor frame is required")]
    EmptyFrames,
    #[error("[E_CURSOR_EMPTY_PACK] at least one cursor slot is required")]
    EmptyPack,
}

/// Supported Windows + Linux logical cursor roles.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CursorRole {
    Arrow,
    Hand,
    IBeam,
    Wait,
    AppStarting,
    Unavailable,
}

impl CursorRole {
    /// Windows filename stem (ASCII-safe for CP936 setupapi).
    pub const fn win_file_base(self) -> &'static str {
        match self {
            Self::Arrow => "Normal",
            Self::Hand => "Link",
            Self::IBeam => "Text",
            Self::Wait => "Busy",
            Self::AppStarting => "AppStarting",
            Self::Unavailable => "Unavailable",
        }
    }

    /// Windows 15-slot `Control Panel\Cursors\Schemes` index.
    pub const fn win_scheme_index(self) -> usize {
        match self {
            Self::Arrow => 0,
            Self::AppStarting => 2,
            Self::Wait => 3,
            Self::IBeam => 5,
            Self::Unavailable => 7,
            Self::Hand => 14,
        }
    }

    /// Windows `HKCU\Control Panel\Cursors` value name.
    pub const fn win_reg_value(self) -> &'static str {
        match self {
            Self::Arrow => "Arrow",
            Self::Hand => "Hand",
            Self::IBeam => "IBeam",
            Self::Wait => "Wait",
            Self::AppStarting => "AppStarting",
            Self::Unavailable => "No",
        }
    }

    /// Primary Xcursor filename under `cursors/`.
    pub const fn xcur_primary(self) -> &'static str {
        match self {
            Self::Arrow => "default",
            Self::Hand => "pointer",
            Self::IBeam => "text",
            Self::Wait => "wait",
            Self::AppStarting => "progress",
            Self::Unavailable => "not-allowed",
        }
    }

    /// Standard KDE/GNOME/GTK/Qt/X11 cursor alias symlink targets.
    pub const fn xcur_aliases(self) -> &'static [&'static str] {
        match self {
            Self::Arrow => &[
                "left_ptr",
                "arrow",
                "top_left_arrow",
                "dnd-none",
                "dnd-move",
            ],
            Self::Hand => &[
                "hand2",
                "hand1",
                "pointing_hand",
                "openhand",
                "9d800788f1b08800ae810202380a0822",
                "e29285e634086352946a0e7090d73106",
            ],
            Self::IBeam => &["xterm", "ibeam", "vertical-text"],
            Self::Wait => &["watch", "clock"],
            Self::AppStarting => &[
                "left_ptr_watch",
                "half-busy",
                "08e8e1c95fe2fc01f976f1e063a24ccd",
                "3ecb610c1bf2410f44200f48c40d3599",
            ],
            Self::Unavailable => &[
                "no-drop",
                "forbidden",
                "crossed_circle",
                "circle",
                "dnd-no-drop",
                "03b6e0fcb3499374a867c041f52298f0",
            ],
        }
    }
}

/// Click hotspot coordinate inside a frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Hotspot {
    pub x: u16,
    pub y: u16,
}

/// Single RGBA frame at a specific nominal square size (<= 4 fields).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CursorFrame {
    pub size: u16,
    pub hotspot: Hotspot,
    pub delay_ms: u32,
    pub rgba: Vec<u8>,
}

impl CursorFrame {
    /// Validate dimensions and RGBA byte length before encoding.
    pub fn validate(&self) -> Result<(), CursorError> {
        if self.size == 0 || self.size > 256 {
            return Err(CursorError::InvalidSize(self.size));
        }
        let expected = (self.size as usize) * (self.size as usize) * 4;
        if self.rgba.len() != expected {
            return Err(CursorError::PixelLengthMismatch {
                expected,
                actual: self.rgba.len(),
            });
        }
        Ok(())
    }
}

/// One logical cursor slot with one or more animation steps (each step may hold multi-DPI variants).
#[derive(Debug, Clone)]
pub struct SlotBundle {
    pub role: CursorRole,
    pub steps: Vec<Vec<CursorFrame>>,
}

/// Named binary entry inside a generated archive.
#[derive(Debug, Clone)]
pub struct PackEntry {
    pub name: String,
    pub data: Vec<u8>,
}

/// Sanitize a theme name to pure ASCII safe for Chinese Windows CP936 `Install.inf` and Xcursor dirs.
pub fn sanitize_theme_name(raw: &str, fallback: &str, max_len: usize) -> String {
    let mut out = String::new();
    let mut prev_sep = false;
    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch);
            prev_sep = false;
        } else if ch.is_ascii_whitespace() && !prev_sep && !out.is_empty() {
            out.push('_');
            prev_sep = true;
        }
        if out.len() >= max_len {
            break;
        }
    }
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    fn solid_frame(size: u16, hot: Hotspot, delay_ms: u32, rgba4: [u8; 4]) -> CursorFrame {
        let mut rgba = Vec::with_capacity((size as usize) * (size as usize) * 4);
        for _ in 0..((size as usize) * (size as usize)) {
            rgba.extend_from_slice(&rgba4);
        }
        CursorFrame {
            size,
            hotspot: hot,
            delay_ms,
            rgba,
        }
    }

    #[test]
    fn encodes_valid_cur_ani_zip_xcur_and_tar() {
        let f32 = solid_frame(32, Hotspot { x: 2, y: 3 }, 250, [255, 180, 40, 255]);
        let f64 = solid_frame(64, Hotspot { x: 4, y: 6 }, 350, [120, 200, 255, 255]);

        let cur = win::encode_cur(&[f32.clone(), f64.clone()]).expect("cur");
        assert_eq!(&cur[0..4], &[0, 0, 2, 0]);
        assert_eq!(u16::from_le_bytes([cur[4], cur[5]]), 2);
        assert_eq!(u16::from_le_bytes([cur[10], cur[11]]), 2);
        assert_eq!(u16::from_le_bytes([cur[12], cur[13]]), 3);

        let ani = win::encode_ani(&[vec![f32.clone()], vec![f64.clone()]]).expect("ani");
        assert_eq!(&ani[0..4], b"RIFF");
        assert_eq!(&ani[8..12], b"ACON");
        assert_eq!(&ani[12..16], b"anih");

        let xcur = linux::encode_xcursor(&[f32, f64]).expect("xcur");
        assert_eq!(&xcur[0..4], b"Xcur");
        assert_eq!(
            u32::from_le_bytes([xcur[12], xcur[13], xcur[14], xcur[15]]),
            2
        );

        let inf = win::build_install_inf(
            "橘猫测试",
            &[(CursorRole::Arrow, "Normal.cur")],
            "0x00020000",
        );
        assert!(inf.contains("Cursors\\LilycoPetCursor"));
        assert!(inf.contains("0x00020000"));

        let zip = win::build_store_zip(&[PackEntry {
            name: "Normal.cur".to_string(),
            data: cur,
        }]);
        assert_eq!(&zip[0..4], &[0x50, 0x4b, 0x03, 0x04]);

        let tar = linux::build_linux_theme_tar(
            "LilycoPetCat",
            &[(CursorRole::Arrow, xcur)],
            "breeze_cursors,Adwaita,default",
            "https://lilyco42.top/tools/?tool=cursor",
        );
        assert!(tar.len() >= 1536);
        assert_eq!(&tar[257..263], b"ustar\0");
    }

    #[test]
    fn rejects_invalid_inputs_with_coded_errors() {
        assert_eq!(win::encode_cur(&[]), Err(CursorError::EmptyFrames));
        assert_eq!(win::encode_ani(&[]), Err(CursorError::EmptyFrames));
        assert_eq!(linux::encode_xcursor(&[]), Err(CursorError::EmptyFrames));
        let bad = CursorFrame {
            size: 0,
            hotspot: Hotspot { x: 0, y: 0 },
            delay_ms: 50,
            rgba: vec![],
        };
        assert_eq!(win::encode_cur(&[bad]), Err(CursorError::InvalidSize(0)));
    }
}
