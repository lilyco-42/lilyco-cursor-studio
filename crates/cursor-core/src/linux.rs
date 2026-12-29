//! Linux Xcursor (`Xcur` v1.0, premultiplied ARGB LE) and POSIX `ustar` `.tar` archive builder.

use alloc::collections::BTreeSet;
use alloc::format;
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;

use crate::{sanitize_theme_name, CursorError, CursorFrame, CursorRole};

/// Encode RGBA frames into a Linux Xcursor (`Xcur`) binary (multi-DPI + multi-frame animation).
pub fn encode_xcursor(frames: &[CursorFrame]) -> Result<Vec<u8>, CursorError> {
    if frames.is_empty() {
        return Err(CursorError::EmptyFrames);
    }
    let mut sorted: Vec<&CursorFrame> = frames.iter().collect();
    sorted.sort_by_key(|f| f.size);
    for f in &sorted {
        f.validate()?;
    }

    let ntoc = sorted.len();
    let mut offset = 16 + ntoc * 12;
    let mut offsets = Vec::with_capacity(ntoc);
    for f in &sorted {
        offsets.push(offset as u32);
        offset += 36 + (f.size as usize) * (f.size as usize) * 4;
    }

    let mut out = Vec::with_capacity(offset);
    out.extend_from_slice(b"Xcur");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&0x0001_0000u32.to_le_bytes());
    out.extend_from_slice(&(ntoc as u32).to_le_bytes());

    for (f, off) in sorted.iter().zip(offsets.iter()) {
        out.extend_from_slice(&0xfffd_0002u32.to_le_bytes());
        out.extend_from_slice(&(f.size as u32).to_le_bytes());
        out.extend_from_slice(&off.to_le_bytes());
    }

    for f in sorted {
        let max_hot = f.size.saturating_sub(1);
        out.extend_from_slice(&36u32.to_le_bytes());
        out.extend_from_slice(&0xfffd_0002u32.to_le_bytes());
        out.extend_from_slice(&(f.size as u32).to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes());
        out.extend_from_slice(&(f.size as u32).to_le_bytes());
        out.extend_from_slice(&(f.size as u32).to_le_bytes());
        out.extend_from_slice(&(f.hotspot.x.min(max_hot) as u32).to_le_bytes());
        out.extend_from_slice(&(f.hotspot.y.min(max_hot) as u32).to_le_bytes());
        out.extend_from_slice(&f.delay_ms.max(10).to_le_bytes());

        for px in f.rgba.as_chunks::<4>().0 {
            let a = px[3] as u32;
            let pr = if a == 255 {
                px[0] as u32
            } else {
                ((px[0] as u32 * a) + 127) / 255
            };
            let pg = if a == 255 {
                px[1] as u32
            } else {
                ((px[1] as u32 * a) + 127) / 255
            };
            let pb = if a == 255 {
                px[2] as u32
            } else {
                ((px[2] as u32 * a) + 127) / 255
            };
            out.extend_from_slice(&((a << 24) | (pr << 16) | (pg << 8) | pb).to_le_bytes());
        }
    }
    Ok(out)
}

fn write_tar_str(hdr: &mut [u8; 512], off: usize, max_len: usize, text: &str) {
    let bytes = text.as_bytes();
    let n = bytes.len().min(max_len);
    hdr[off..off + n].copy_from_slice(&bytes[..n]);
}

fn write_tar_oct(hdr: &mut [u8; 512], off: usize, len: usize, val: u64) {
    let s = format!("{:0width$o}\0", val, width = len - 1);
    write_tar_str(hdr, off, len, &s);
}

fn push_tar_header(out: &mut Vec<u8>, name: &str, kind: u8, mode: u32, size: usize, link: &str) {
    let mut hdr = [0u8; 512];
    write_tar_str(&mut hdr, 0, 100, name);
    write_tar_oct(&mut hdr, 100, 8, mode as u64);
    write_tar_oct(&mut hdr, 108, 8, 0);
    write_tar_oct(&mut hdr, 116, 8, 0);
    write_tar_oct(&mut hdr, 124, 12, size as u64);
    write_tar_oct(&mut hdr, 136, 12, 1_767_000_000);
    hdr[148..156].fill(b' ');
    hdr[156] = kind;
    if !link.is_empty() {
        write_tar_str(&mut hdr, 157, 100, link);
    }
    write_tar_str(&mut hdr, 257, 6, "ustar\0");
    write_tar_str(&mut hdr, 263, 2, "00");
    write_tar_str(&mut hdr, 265, 32, "root");
    write_tar_str(&mut hdr, 297, 32, "root");
    let sum: u64 = hdr.iter().map(|&b| b as u64).sum();
    write_tar_oct(&mut hdr, 148, 8, sum);
    out.extend_from_slice(&hdr);
}

fn push_tar_file(out: &mut Vec<u8>, name: &str, mode: u32, data: &[u8]) {
    push_tar_header(out, name, b'0', mode, data.len(), "");
    out.extend_from_slice(data);
    let rem = data.len() % 512;
    if rem != 0 {
        out.resize(out.len() + (512 - rem), 0);
    }
}

/// Build a POSIX `ustar` `.tar` Linux Xcursor theme compatible with KDE/GNOME/Hyprland.
pub fn build_linux_theme_tar(
    theme_name: &str,
    roles: &[(CursorRole, Vec<u8>)],
    inherits: &str,
    site_url: &str,
) -> Vec<u8> {
    let safe = sanitize_theme_name(theme_name, "LilycoPetCursor", 36);
    let mut out = Vec::new();
    push_tar_header(&mut out, &format!("{safe}/"), b'5', 0o755, 0, "");
    push_tar_header(&mut out, &format!("{safe}/cursors/"), b'5', 0o755, 0, "");

    let index = format!(
        "[Icon Theme]\nName={safe}\nComment=Created with Lilyco Cursor Studio ({site_url})\nInherits={inherits}\n"
    );
    push_tar_file(
        &mut out,
        &format!("{safe}/index.theme"),
        0o644,
        index.as_bytes(),
    );

    let mut used = BTreeSet::<&str>::new();
    for (role, bytes) in roles {
        let primary = role.xcur_primary();
        used.insert(primary);
        push_tar_file(&mut out, &format!("{safe}/cursors/{primary}"), 0o644, bytes);
        for &alias in role.xcur_aliases() {
            if used.insert(alias) {
                push_tar_header(
                    &mut out,
                    &format!("{safe}/cursors/{alias}"),
                    b'2',
                    0o777,
                    0,
                    primary,
                );
            }
        }
    }

    let install_sh = format!(
        "#!/usr/bin/env bash\nset -euo pipefail\nSRC=\"$(cd \"$(dirname \"$0\")\" && pwd)\"\nmkdir -p \"$HOME/.local/share/icons\" \"$HOME/.icons\"\nrm -rf \"$HOME/.local/share/icons/{safe}\" \"$HOME/.icons/{safe}\"\ncp -a \"$SRC\" \"$HOME/.local/share/icons/{safe}\"\nln -sfn \"$HOME/.local/share/icons/{safe}\" \"$HOME/.icons/{safe}\"\nif command -v plasma-apply-cursortheme >/dev/null 2>&1; then plasma-apply-cursortheme \"{safe}\"; fi\n"
    );
    push_tar_file(
        &mut out,
        &format!("{safe}/install-linux.sh"),
        0o755,
        install_sh.as_bytes(),
    );

    out.extend_from_slice(&vec![0u8; 1024]);
    out
}

/// Build `index.theme` content for local OS installation.
pub fn build_index_theme(safe_name: &str, inherits: &str, site_url: &str) -> String {
    format!(
        "[Icon Theme]\nName={safe_name}\nComment=Created with Lilyco Cursor Studio ({site_url})\nInherits={inherits}\n"
    )
}
