#!/bin/bash
# Installs the ORIGINAL CPU-OS Simulator 7.5.50 on an Apple Silicon Mac, running under Wine.
# Nothing from the simulator is stored in this repo: it is downloaded from the author's site.
# Method follows https://teach-sim.com/downloads/ (Wine + vb6run + mfc42).
set -euo pipefail

BASE="$HOME/Library/Application Support/CPU-OS-Sim"
export WINEPREFIX="$BASE/prefix"
export WINEDEBUG=-all
export WINEDLLOVERRIDES="mscoree,mshtml=" # skip the Mono/Gecko download prompts

WINE_VER=11.23
WINE_URL="https://github.com/Gcenx/macOS_Wine_builds/releases/download/$WINE_VER/wine-devel-$WINE_VER-macos-x64.tar.xz"
WINE_SHA=65b8b5c9a3efce2c9048e3f1210d2e16800266fd641b4ed608a74332fad23a40
SIM_URL="https://teach-sim.com/wp-content/uploads/2021/05/cpu-os-simulator-7-5-50-4.zip"
SIM_SHA=01d6a94a9a7f1f23623e7e3623eb49ba3e1363cfbe8d83b20a5d941be2da4e70

say_step() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nERROR: %s\n' "$1" >&2; exit 1; }
fetch() { # url file sha256
  [ -f "$2" ] || { curl -fL --retry 3 -o "$2.part" "$1" && mv "$2.part" "$2"; }
  echo "$3  $2" | shasum -a 256 -c - >/dev/null || { rm -f "$2"; fail "checksum mismatch: $2 (run again)"; }
}

[ "$(uname -s)" = Darwin ] || fail "this script is for macOS"
command -v brew >/dev/null || fail "Homebrew is required first: https://brew.sh"

if [ "$(uname -m)" = arm64 ] && ! arch -x86_64 /usr/bin/true 2>/dev/null; then
  say_step "Installing Rosetta 2"
  softwareupdate --install-rosetta --agree-to-license
fi

say_step "Installing winetricks and cabextract"
brew list winetricks >/dev/null 2>&1 || brew install winetricks
brew list cabextract >/dev/null 2>&1 || brew install cabextract

mkdir -p "$BASE/downloads"
cd "$BASE/downloads"

say_step "Downloading Wine $WINE_VER"
fetch "$WINE_URL" wine.tar.xz "$WINE_SHA"
rm -rf "$BASE/wine" && mkdir -p "$BASE/wine"
tar -xf wine.tar.xz -C "$BASE/wine"
xattr -dr com.apple.quarantine "$BASE/wine" 2>/dev/null || true
WINE_BIN="$(dirname "$(find "$BASE/wine" -path '*/wine/bin/wine' | head -1)")"
[ -x "$WINE_BIN/wine" ] || fail "wine binary not found in the archive"
export WINE="$WINE_BIN/wine" WINESERVER="$WINE_BIN/wineserver"

say_step "Creating the Windows environment"
"$WINE" wineboot --init
"$WINESERVER" -w

say_step "Installing the VB6 and MFC runtimes"
winetricks -q vb6run mfc42
"$WINESERVER" -w

say_step "Downloading and installing CPU-OS Simulator"
fetch "$SIM_URL" sim.zip "$SIM_SHA"
unzip -p sim.zip >sim-setup.exe # the site ships it as .pkg; it is an Inno Setup .exe
"$WINE" sim-setup.exe /VERYSILENT /SP- /SUPPRESSMSGBOXES /NOCANCEL /NORESTART
"$WINESERVER" -w

EXE="$(find "$WINEPREFIX/drive_c" -iname CPUSimulator.exe | head -1)"
[ -n "$EXE" ] || fail "CPUSimulator.exe was not installed"

say_step "Creating the launcher"
APP="${APP_DIR:-$HOME/Applications}/CPU-OS Simulator.app"
mkdir -p "$APP/Contents/MacOS"
{
  echo '#!/bin/bash'
  printf 'export WINEPREFIX=%q WINEDEBUG=-all\n' "$WINEPREFIX"
  printf 'cd %q\n' "$(dirname "$EXE")"
  printf 'exec %q CPUSimulator.exe\n' "$WINE"
} >"$APP/Contents/MacOS/launch"
chmod +x "$APP/Contents/MacOS/launch"
cat >"$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>CPU-OS Simulator</string>
  <key>CFBundleIdentifier</key><string>local.cpu-os-sim.wine</string>
  <key>CFBundleExecutable</key><string>launch</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST

say_step "Done. Open: $APP"
