# Lilyco Cursor Studio — Windows 10/11 1-Click Installer (MSI + Start Menu + Desktop Shortcut)
# Usage:
#   irm https://raw.githubusercontent.com/lilyco-42/lilyco-cursor-studio/main/scripts/install.ps1 | iex
$ErrorActionPreference = "Stop"

$Repo = "lilyco-42/lilyco-cursor-studio"
$Version = if ($env:LILYCO_VERSION) { $env:LILYCO_VERSION } else { "0.4.3" }
$MsiName = "LilycoCursorStudio-$Version-windows-x86_64.msi"
$MsiUrl = "https://github.com/$Repo/releases/download/v$Version/$MsiName"
$ShaUrl = "$MsiUrl.sha256"
$TmpMsi = Join-Path $env:TEMP $MsiName

Write-Host "[1/3] Downloading Lilyco Cursor Studio v$Version for Windows..." -ForegroundColor Cyan
Invoke-WebRequest -Uri $MsiUrl -OutFile $TmpMsi

try {
    $ExpectedLine = (Invoke-WebRequest -Uri $ShaUrl -UseBasicParsing).Content.Trim()
    $ExpectedHash = ($ExpectedLine -split '\s+')[0].ToLower()
    $ActualHash = (Get-FileHash $TmpMsi -Algorithm SHA256).Hash.ToLower()
    if ($ActualHash -ne $ExpectedHash) {
        throw "SHA-256 mismatch! Expected $ExpectedHash, got $ActualHash"
    }
    Write-Host "[2/3] SHA-256 checksum verified: $ActualHash" -ForegroundColor Green
} catch {
    Write-Warning "Checksum verification skipped or failed: $_"
}

Write-Host "[3/3] Installing MSI (creating Start Menu & Desktop shortcuts)..." -ForegroundColor Cyan
$proc = Start-Process msiexec.exe -ArgumentList "/i `"$TmpMsi`" /qb" -Wait -PassThru
if ($proc.ExitCode -ne 0) {
    throw "msiexec failed with exit code $($proc.ExitCode)"
}

$ExePath = Join-Path $env:LOCALAPPDATA "LilycoCursorStudio\lilyco-cursor-studio.exe"
if (Test-Path $ExePath) {
    Write-Host "✅ Installed! Launching Lilyco Cursor Studio..." -ForegroundColor Green
    Start-Process $ExePath
} else {
    Write-Host "✅ Installed! Open 'Lilyco Cursor Studio' from Desktop or Start Menu." -ForegroundColor Green
}
