# Lilyco Cursor Studio Desktop Architecture (`/lyco_dev`)

## Goal
Deliver a production-grade cross-platform desktop application (Linux AppImage + Windows MSI) that converts pet/OC images into high-DPI static & animated mouse cursors and switches the live operating system cursor theme in 1 click (KDE Plasma / GNOME / Hyprland / Windows 10 & 11).

## Directory Layout (`<= 4x4` Rule of 4)
- `config/`: Externalized `app.toml` (constants + bilingual `zh-CN`/`en` UI), `linux/build-appimage.sh`, `windows/main.wxs` (WiX MSI).
- `crates/cursor-core`: Pure `#![no_std]` + `alloc` binary encoders (`.cur` 32bpp DIB, `.ani` RIFF ACON, `Install.inf` `REG_EXPAND_SZ`, Store `.zip`, Linux `Xcur`, POSIX `ustar` `.tar`).
- `crates/cursor-sys`: Native OS theme installer & live switcher (`~/.local/share/icons` + `~/.icons` symlink + `plasma-apply-cursortheme` / `gsettings` / `hyprctl` on Linux; `%LOCALAPPDATA%\LilycoCursors` + `HKCU\Control Panel\Cursors` + `SystemParametersInfoW(SPI_SETCURSORS)` on Windows).
- `crates/cursor-api`: Headless `axum` + `utoipa` OpenAPI 3.1 (`GET /openapi.json`) + `#[serde(deny_unknown_fields)]` strict DTOs + CORS + graceful shutdown (zero UI in Rust).
- `crates/cursor-desktop`: Native `tao` + `wry` WebView desktop shell binding `127.0.0.1:0` (port-conflict immune) and serving bundled `web/dist`.
- `web/`: Independent React 19 + TypeScript + Vite frontend reading `config/app.toml`.

## System Dependencies
- **Linux AppImage**: `libwebkit2gtk-4.1`, `libgtk-3`, `libfuse2` / `fusermount3` (or run with `--appimage-extract-and-run`); KDE Plasma (`plasma-apply-cursortheme`) / GNOME (`gsettings`) / Hyprland (`hyprctl`).
- **Windows MSI**: Windows 10/11 built-in WebView2 runtime (no admin UAC required; installs per-user with Start Menu entry, major upgrade & clean uninstall).
