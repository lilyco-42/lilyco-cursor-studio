//! Windows `.cur` (32-bit BGRA DIB + 1-bit AND mask), `.ani` (RIFF/ACON),
//! `Install.inf` (`REG_EXPAND_SZ`), and Store-mode `.zip` encoders.

use alloc::format;
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;

use crate::{sanitize_theme_name, CursorError, CursorFrame, CursorRole, PackEntry};

fn encode_dib_frame(frame: &CursorFrame) -> Result<Vec<u8>, CursorError> {
    frame.validate()?;
    let sz = frame.size as usize;
    let xor_row = sz * 4;
    let xor_len = xor_row * sz;
    let and_row = sz.div_ceil(32) * 4;
    let and_len = and_row * sz;
    let mut out = vec![0u8; 40 + xor_len + and_len];

    out[0..4].copy_from_slice(&40u32.to_le_bytes());
    out[4..8].copy_from_slice(&(sz as i32).to_le_bytes());
    out[8..12].copy_from_slice(&((sz * 2) as i32).to_le_bytes());
    out[12..14].copy_from_slice(&1u16.to_le_bytes());
    out[14..16].copy_from_slice(&32u16.to_le_bytes());
    out[20..24].copy_from_slice(&((xor_len + and_len) as u32).to_le_bytes());

    let and_base = 40 + xor_len;
    for y in 0..sz {
        let dst_y = sz - 1 - y;
        let xoff = 40 + dst_y * xor_row;
        let aoff = and_base + dst_y * and_row;
        for x in 0..sz {
            let si = (y * sz + x) * 4;
            let a = frame.rgba[si + 3];
            if a == 0 {
                out[aoff + (x >> 3)] |= 1 << (7 - (x & 7));
                continue;
            }
            let di = xoff + x * 4;
            out[di] = frame.rgba[si + 2];
            out[di + 1] = frame.rgba[si + 1];
            out[di + 2] = frame.rgba[si];
            out[di + 3] = a;
        }
    }
    Ok(out)
}

/// Encode one or more DPI variants into a Windows `.cur` container (`idType = 2`).
pub fn encode_cur(frames: &[CursorFrame]) -> Result<Vec<u8>, CursorError> {
    if frames.is_empty() {
        return Err(CursorError::EmptyFrames);
    }
    let mut dibs = Vec::with_capacity(frames.len());
    for f in frames {
        dibs.push(encode_dib_frame(f)?);
    }
    let dir_size = 6 + frames.len() * 16;
    let payload_len: usize = dibs.iter().map(Vec::len).sum();
    let mut out = Vec::with_capacity(dir_size + payload_len);

    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&(frames.len() as u16).to_le_bytes());

    let mut data_pos = dir_size as u32;
    for (f, dib) in frames.iter().zip(dibs.iter()) {
        let dim = if f.size >= 256 { 0u8 } else { f.size as u8 };
        let max_hot = f.size.saturating_sub(1);
        out.push(dim);
        out.push(dim);
        out.push(0);
        out.push(0);
        out.extend_from_slice(&f.hotspot.x.min(max_hot).to_le_bytes());
        out.extend_from_slice(&f.hotspot.y.min(max_hot).to_le_bytes());
        out.extend_from_slice(&(dib.len() as u32).to_le_bytes());
        out.extend_from_slice(&data_pos.to_le_bytes());
        data_pos += dib.len() as u32;
    }
    for dib in dibs {
        out.extend_from_slice(&dib);
    }
    Ok(out)
}

/// Encode an animation sequence (each step containing multi-DPI variants) into RIFF `ACON` `.ani`.
pub fn encode_ani(steps: &[Vec<CursorFrame>]) -> Result<Vec<u8>, CursorError> {
    if steps.is_empty() {
        return Err(CursorError::EmptyFrames);
    }
    let mut curs = Vec::with_capacity(steps.len());
    let mut jiffies = Vec::with_capacity(steps.len());
    for step in steps {
        curs.push(encode_cur(step)?);
        let ms = step.first().map(|f| f.delay_ms).unwrap_or(200).max(17);
        let j = ((ms as u64 * 60 + 500) / 1000).max(1) as u32;
        jiffies.push(j);
    }
    let first_j = jiffies[0];
    let need_rate = jiffies.iter().any(|&j| j != first_j);
    let rate_len = if need_rate { 8 + jiffies.len() * 4 } else { 0 };
    let icon_bytes: usize = curs.iter().map(|c| 8 + c.len() + (c.len() & 1)).sum();
    let list_payload = 4 + icon_bytes;
    let riff_payload = 4 + 44 + rate_len + 8 + list_payload;

    let mut out = Vec::with_capacity(8 + riff_payload);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(riff_payload as u32).to_le_bytes());
    out.extend_from_slice(b"ACON");

    out.extend_from_slice(b"anih");
    out.extend_from_slice(&36u32.to_le_bytes());
    out.extend_from_slice(&36u32.to_le_bytes());
    out.extend_from_slice(&(curs.len() as u32).to_le_bytes());
    out.extend_from_slice(&(curs.len() as u32).to_le_bytes());
    out.extend_from_slice(&[0u8; 16]);
    out.extend_from_slice(&first_j.to_le_bytes());
    out.extend_from_slice(&1u32.to_le_bytes());

    if need_rate {
        out.extend_from_slice(b"rate");
        out.extend_from_slice(&((jiffies.len() * 4) as u32).to_le_bytes());
        for j in &jiffies {
            out.extend_from_slice(&j.to_le_bytes());
        }
    }

    out.extend_from_slice(b"LIST");
    out.extend_from_slice(&(list_payload as u32).to_le_bytes());
    out.extend_from_slice(b"fram");
    for cur in curs {
        out.extend_from_slice(b"icon");
        out.extend_from_slice(&(cur.len() as u32).to_le_bytes());
        out.extend_from_slice(&cur);
        if (cur.len() & 1) == 1 {
            out.push(0);
        }
    }
    Ok(out)
}

/// Build an ASCII-safe CRLF Windows 10/11 `Install.inf` (`REG_EXPAND_SZ`).
pub fn build_install_inf(theme_name: &str, roles: &[(CursorRole, &str)], reg_flag: &str) -> String {
    let safe = sanitize_theme_name(theme_name, "LilycoPetCursor", 36);
    let dir = format!("Cursors\\{safe}");
    let mut slots: [String; 15] = Default::default();
    let mut files = Vec::new();

    for &(role, fname) in roles {
        slots[role.win_scheme_index()] = format!("%10%\\{dir}\\{fname}");
        let quoted = format!("\"{fname}\"");
        if !files.contains(&quoted) {
            files.push(quoted);
        }
    }
    let scheme = slots.join(",");
    let copy_list = files.join("\r\n");

    format!(
        "[Version]\r\nsignature=\"$CHICAGO$\"\r\n\r\n[DefaultInstall]\r\nCopyFiles = Scheme.Cur\r\nAddReg    = Scheme.Reg\r\n\r\n[DestinationDirs]\r\nScheme.Cur = 10,\"{dir}\"\r\n\r\n[Scheme.Reg]\r\nHKCU,\"Control Panel\\Cursors\\Schemes\",\"{safe}\",{reg_flag},\"{scheme}\"\r\n\r\n[Scheme.Cur]\r\n{copy_list}\r\n"
    )
}

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 {
            c = if (c & 1) != 0 {
                0xedb8_8320 ^ (c >> 1)
            } else {
                c >> 1
            };
        }
    }
    !c
}

/// Build a zero-dependency Store-mode ZIP with IEEE CRC32 and UTF-8 filename flag (`0x0800`).
pub fn build_store_zip(entries: &[PackEntry]) -> Vec<u8> {
    let mut locals = Vec::new();
    let mut centrals = Vec::new();
    let mut offset = 0u32;

    for e in entries {
        let nb = e.name.as_bytes();
        let crc = crc32(&e.data);
        let sz = e.data.len() as u32;
        let nlen = nb.len() as u16;

        locals.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        locals.extend_from_slice(&20u16.to_le_bytes());
        locals.extend_from_slice(&0x0800u16.to_le_bytes());
        locals.extend_from_slice(&0u16.to_le_bytes());
        locals.extend_from_slice(&0u16.to_le_bytes());
        locals.extend_from_slice(&0x5421u16.to_le_bytes());
        locals.extend_from_slice(&crc.to_le_bytes());
        locals.extend_from_slice(&sz.to_le_bytes());
        locals.extend_from_slice(&sz.to_le_bytes());
        locals.extend_from_slice(&nlen.to_le_bytes());
        locals.extend_from_slice(&0u16.to_le_bytes());
        locals.extend_from_slice(nb);
        locals.extend_from_slice(&e.data);

        centrals.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        centrals.extend_from_slice(&20u16.to_le_bytes());
        centrals.extend_from_slice(&20u16.to_le_bytes());
        centrals.extend_from_slice(&0x0800u16.to_le_bytes());
        centrals.extend_from_slice(&0u16.to_le_bytes());
        centrals.extend_from_slice(&0u16.to_le_bytes());
        centrals.extend_from_slice(&0x5421u16.to_le_bytes());
        centrals.extend_from_slice(&crc.to_le_bytes());
        centrals.extend_from_slice(&sz.to_le_bytes());
        centrals.extend_from_slice(&sz.to_le_bytes());
        centrals.extend_from_slice(&nlen.to_le_bytes());
        centrals.extend_from_slice(&[0u8; 12]);
        centrals.extend_from_slice(&offset.to_le_bytes());
        centrals.extend_from_slice(nb);

        offset += 30 + (nb.len() as u32) + sz;
    }

    let cd_size = centrals.len() as u32;
    let count = entries.len() as u16;
    let mut out = Vec::with_capacity(locals.len() + centrals.len() + 22);
    out.extend_from_slice(&locals);
    out.extend_from_slice(&centrals);
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}
