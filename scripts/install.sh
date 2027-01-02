#!/usr/bin/env bash
# Lilyco Cursor Studio — Linux 1-Click Installer & Desktop/Start-Menu Shortcut Registrar
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/lilyco-42/lilyco-cursor-studio/main/scripts/install.sh | bash
#   bash scripts/install.sh --local dist/LilycoCursorStudio-0.4.3-linux-x86_64.AppImage
set -euo pipefail

REPO="lilyco-42/lilyco-cursor-studio"
VERSION="${LILYCO_VERSION:-0.4.3}"
INSTALL_DIR="${HOME}/Applications"
BIN_DIR="${HOME}/.local/bin"
LOCAL_FILE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --local) LOCAL_FILE="${2:-}"; shift 2 ;;
    --version) VERSION="${2:-$VERSION}"; shift 2 ;;
    *) shift ;;
  esac
done

mkdir -p "$INSTALL_DIR" "$BIN_DIR"
TARGET_APP="$INSTALL_DIR/LilycoCursorStudio-${VERSION}-linux-x86_64.AppImage"
LATEST_LINK="$INSTALL_DIR/LilycoCursorStudio.AppImage"

if [[ -n "$LOCAL_FILE" ]]; then
  echo "[1/3] Installing local AppImage: $LOCAL_FILE"
  cp -f "$LOCAL_FILE" "$TARGET_APP"
else
  URL="https://github.com/${REPO}/releases/download/v${VERSION}/LilycoCursorStudio-${VERSION}-linux-x86_64.AppImage"
  SHA_URL="${URL}.sha256"
  echo "[1/3] Downloading Lilyco Cursor Studio v${VERSION}..."
  curl -fL --retry 3 -o "$TARGET_APP" "$URL"
  if curl -fsSL -o "${TARGET_APP}.sha256" "$SHA_URL" 2>/dev/null; then
    echo "[2/3] Verifying SHA-256 checksum..."
    (cd "$INSTALL_DIR" && sha256sum -c "$(basename "${TARGET_APP}.sha256")")
    rm -f "${TARGET_APP}.sha256"
  fi
fi

chmod +x "$TARGET_APP"
ln -sfn "$TARGET_APP" "$LATEST_LINK"
ln -sfn "$LATEST_LINK" "$BIN_DIR/lilyco-cursor-studio"

echo "[3/3] Registering Application Menu & Desktop shortcuts..."
APPIMAGE="$LATEST_LINK" "$LATEST_LINK" --appimage-extract-and-run --install-shortcut

echo ""
echo "✅ Lilyco Cursor Studio v${VERSION} installed successfully!"
echo "   - AppImage : $LATEST_LINK"
echo "   - Command  : lilyco-cursor-studio"
echo "   - Menu     : ~/.local/share/applications/lilyco-cursor-studio.desktop"
echo "   - Uninstall: $LATEST_LINK --uninstall-shortcut && rm -f $TARGET_APP $LATEST_LINK"
