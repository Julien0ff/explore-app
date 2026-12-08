#!/usr/bin/env bash
# Icônes Android d'Explore (adaptative + monochrome) dans le projet généré src-tauri/gen/android.
# Les icônes PC (src-tauri/icons) ne sont pas touchées : on génère dans un dossier temporaire.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
res="$root/src-tauri/gen/android/app/src/main/res"
[ -d "$res" ] || { echo "Projet Android absent : lancer d'abord « npx tauri android init »." >&2; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
npx tauri icon "$root/branding/android/app-icon.json" -o "$tmp/out" >"$tmp/log" 2>&1 || { cat "$tmp/log" >&2; exit 1; }
cp -r "$tmp/out/android/." "$res/"
echo "Icônes Android copiées dans $res"
