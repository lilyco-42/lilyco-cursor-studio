#!/usr/bin/env bash
# Build an executable Linux AppImage with AppRun, .desktop entry, 256x256 PNG icon,
# Rust native binary, bundled React web dist, and SHA-256 checksum.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
VERSION="${1:-0.1.0}"
BIN_PATH="${2:-$ROOT/target/debug/lilyco-cursor-studio}"
APPDIR="$ROOT/target/AppDir"
OUT_DIR="$ROOT/dist"
OUT_APPIMAGE="$OUT_DIR/LilycoCursorStudio-${VERSION}-linux-x86_64.AppImage"

if [ ! -x "$BIN_PATH" ]; then
  echo "Binary not found: $BIN_PATH" >&2
  exit 1
fi
if [ ! -f "$ROOT/web/dist/index.html" ]; then
  echo "Frontend dist not found: $ROOT/web/dist/index.html" >&2
  exit 1
fi

rm -rf "$APPDIR"
mkdir -p "$APPDIR/usr/bin" "$APPDIR/usr/share/lilyco-cursor-studio/web" "$OUT_DIR"

cp "$BIN_PATH" "$APPDIR/usr/bin/lilyco-cursor-studio"
chmod 0755 "$APPDIR/usr/bin/lilyco-cursor-studio"
cp -a "$ROOT/web/dist/." "$APPDIR/usr/share/lilyco-cursor-studio/web/"

# Generate crisp 256x256 PNG icon (zero external image deps)
python3 - "$APPDIR/lilyco-cursor-studio.png" <<'PYEOF'
import struct, zlib, sys

w, h = 256, 256
rows = bytearray()
for y in range(h):
    rows.append(0)
    for x in range(w):
        # Rounded orange card with white arrow silhouette
        dx = max(0, max(24 - x, x - (w - 25)))
        dy = max(0, max(24 - y, y - (h - 25)))
        if dx * dx + dy * dy > 24 * 24:
            rows.extend((0, 0, 0, 0))
            continue
        # Crisp top-left white pointer triangle
        in_arrow = (x >= 56 and y >= 48 and x + y < 260 and x <= y + 48 and y <= x + 132)
        if in_arrow:
            rows.extend((255, 255, 255, 255))
        else:
            r = min(255, 234 + (y * 18) // h)
            g = min(255, 88 + (x * 70) // w)
            b = 12
            rows.extend((r, g, b, 255))

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)

ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(rows), 6)) + chunk(b"IEND", b"")
with open(sys.argv[1], "wb") as f:
    f.write(png)
PYEOF

cat > "$APPDIR/lilyco-cursor-studio.desktop" <<'DESK'
[Desktop Entry]
Type=Application
Name=Lilyco Cursor Studio
Comment=Pet & OC Mouse Cursor Maker with 1-Click System Switcher
Exec=lilyco-cursor-studio
Icon=lilyco-cursor-studio
Categories=Utility;Graphics;
Terminal=false
DESK

cat > "$APPDIR/AppRun" <<'APPRUN'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(dirname "$(readlink -f "$0")")"
export LILYCO_WEB_DIST="$HERE/usr/share/lilyco-cursor-studio/web"
exec "$HERE/usr/bin/lilyco-cursor-studio" "$@"
APPRUN
chmod 0755 "$APPDIR/AppRun"

APPIMAGETOOL="${APPIMAGETOOL:-$(command -v appimagetool || echo "$HOME/.local/bin/appimagetool")}"
ARCH=x86_64 "$APPIMAGETOOL" --appimage-extract-and-run "$APPDIR" "$OUT_APPIMAGE"
chmod 0755 "$OUT_APPIMAGE"
(cd "$OUT_DIR" && sha256sum "$(basename "$OUT_APPIMAGE")" > "$(basename "$OUT_APPIMAGE").sha256")
echo "APPIMAGE_READY: $OUT_APPIMAGE"
ls -lh "$OUT_APPIMAGE" "$OUT_APPIMAGE.sha256"
