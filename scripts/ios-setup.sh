#!/usr/bin/env bash
# Projet iPhone généré (src-tauri/gen/apple) : icône d'Explore et écran de lancement bleu nuit.
# À lancer après « npx tauri ios init » (sur un Mac). L'Info.plist vient de src-tauri/Info.ios.plist.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
apple="$root/src-tauri/gen/apple"
[ -d "$apple" ] || { echo "Projet iPhone absent : lancer d'abord « npx tauri ios init »." >&2; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

npx tauri icon "$root/branding/android/app-icon.json" -o "$tmp/out" >"$tmp/log" 2>&1 || { cat "$tmp/log" >&2; exit 1; }
set_dir="$(find "$apple" -type d -name AppIcon.appiconset | head -1)"
cp "$tmp/out/ios/"*.png "$set_dir/"
echo "Icônes iPhone copiées dans $set_dir"

# Écran de lancement : le bleu nuit d'Explore au lieu du blanc.
python3 - "$apple" <<'PY'
import pathlib, re, sys
for board in pathlib.Path(sys.argv[1]).rglob("LaunchScreen.storyboard"):
    text = board.read_text()
    night = '<color key="backgroundColor" red="0.051" green="0.078" blue="0.149" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>'
    text, n = re.subn(r'<color key="backgroundColor"[^>]*/>', night, text)
    board.write_text(text)
    print(f"Écran de lancement : {n} fond(s) en bleu nuit ({board})")
PY
