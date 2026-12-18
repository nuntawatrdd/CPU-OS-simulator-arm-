#!/bin/bash
# Installs the ORIGINAL CPU-OS Simulator 7.5.50 on an Apple Silicon Mac, running under Wine.
# Nothing from the simulator is stored in this repo: it is downloaded from the author's site.
# Method follows https://teach-sim.com/downloads/ (Wine + vb6run + mfc42).
set -euo pipefail

# Everything goes inside one .app, which can be moved to /Applications afterwards.
APP="${APP_DIR:-$HOME/Applications}/CPU-OS Simulator.app"
BASE="$APP/Contents/Resources"
CACHE="$HOME/Library/Caches/CPU-OS-Sim"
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
# a double-clicked or fresh shell may not have Homebrew on PATH
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
command -v brew >/dev/null || fail "Homebrew is required first: https://brew.sh"

if [ "$(uname -m)" = arm64 ] && ! arch -x86_64 /usr/bin/true 2>/dev/null; then
  say_step "Installing Rosetta 2"
  softwareupdate --install-rosetta --agree-to-license
fi

say_step "Installing winetricks and cabextract"
brew list winetricks >/dev/null 2>&1 || brew install winetricks
brew list cabextract >/dev/null 2>&1 || brew install cabextract

mkdir -p "$CACHE" "$BASE"
cd "$CACHE"

say_step "Downloading Wine $WINE_VER"
fetch "$WINE_URL" wine.tar.xz "$WINE_SHA"
# stop a simulator that is still running before replacing Wine (the prefix is kept)
old="$(find "$BASE/wine" -path '*/wine/bin/wineserver' 2>/dev/null | head -1 || true)"
[ -z "$old" ] || "$old" -k 2>/dev/null || true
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
# The setup program finishes installing but does not exit under Wine, so watch its log
# for the success line and then shut Wine down.
LOG="$WINEPREFIX/drive_c/setup.log"
rm -f "$LOG"
"$WINE" sim-setup.exe /VERYSILENT /SP- /SUPPRESSMSGBOXES /NOCANCEL /NORESTART '/LOG=C:\setup.log' >/dev/null 2>&1 &
ok=
for _ in $(seq 1 150); do
  if grep -q 'Installation process succeeded' "$LOG" 2>/dev/null; then ok=1; break; fi
  sleep 2
done
sleep 10
tail -n 20 "$LOG" 2>/dev/null || true
"$WINESERVER" -k 2>/dev/null || true
[ -n "$ok" ] || fail "the simulator setup did not finish (log: $LOG)"

EXE="$(find "$WINEPREFIX/drive_c" -iname CPUSimulator.exe | head -1)"
[ -n "$EXE" ] || fail "CPUSimulator.exe was not installed"

say_step "Creating the launcher"
mkdir -p "$APP/Contents/MacOS"
REL_WINE="${WINE#"$BASE"/}"
REL_DIR="$(dirname "${EXE#"$BASE"/}")"
{
  echo '#!/bin/bash'
  echo 'BASE="$(cd "$(dirname "$0")/../Resources" && pwd)"'
  echo 'export WINEPREFIX="$BASE/prefix" WINEDEBUG=-all WINEDLLOVERRIDES="mscoree,mshtml="'
  printf 'cd "$BASE"/%q\n' "$REL_DIR"
  printf 'exec "$BASE"/%q CPUSimulator.exe\n' "$REL_WINE"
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
open -R "$APP" || true
