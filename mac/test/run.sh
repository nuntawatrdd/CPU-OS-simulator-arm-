#!/bin/bash
# Drives the installed simulator with AutoHotkey inside Wine. Usage: run.sh <script.ahk> [arg]
set -euo pipefail
BASE="/Applications/CPU-OS Simulator.app/Contents/Resources"
export WINEPREFIX="$BASE/prefix" WINEDEBUG=-all WINEDLLOVERRIDES="mscoree,mshtml="
WINE="$(find "$BASE/wine" -path '*/wine/bin/wine' | head -1)"
SIMDIR="$(dirname "$(find "$WINEPREFIX/drive_c" -iname CPUSimulator.exe | head -1)")"
T="$WINEPREFIX/drive_c/test"
mkdir -p "$T" shots
[ -f ahk.zip ] || curl -fsSL -o ahk.zip https://github.com/AutoHotkey/AutoHotkey/releases/download/v1.1.37.02/AutoHotkey_1.1.37.02.zip
unzip -oq ahk.zip AutoHotkeyU32.exe -d "$T"
cp mac/test/*.ahk "$T/"
cd "$SIMDIR"
"$WINE" 'C:\test\AutoHotkeyU32.exe' /ErrorStdOut "C:\\test\\$1" "$("$WINE" winepath -w "$SIMDIR" | tr -d '\r')" "${2:-}" || echo "script exit $?"
cd - >/dev/null
cp "$T"/*.txt shots/ 2>/dev/null || true
screencapture -x "shots/${2:-main}.png"
"$(dirname "$WINE")/wineserver" -k || true
