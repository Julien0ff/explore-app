#!/usr/bin/env bash
# Icônes Android d'Explore (adaptative + monochrome) et thème de lancement (fond bleu nuit, sans éclair blanc)
# dans le projet généré src-tauri/gen/android.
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

# Écran de lancement d'Android 12+ et fond de la fenêtre : le bleu nuit d'Explore (clair comme sombre),
# l'icône sur le même fond, pour enchaîner sans rupture avec l'écran de lancement de l'interface.
cat > "$res/values/explore_colors.xml" <<'XML'
<resources>
    <color name="explore_night">#0d1426</color>
</resources>
XML
# Fond de la fenêtre : le bleu nuit et l'icône (160 dp, au centre), comme l'écran de lancement d'Android.
# Il reste visible entre la fin de celui-ci et l'arrivée de l'interface : l'icône ne clignote jamais.
mkdir -p "$res/drawable"
cat > "$res/drawable/explore_launch.xml" <<'XML'
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/explore_night" />
    <item android:drawable="@mipmap/ic_launcher" android:gravity="center" android:width="160dp" android:height="160dp" />
</layer-list>
XML
for dir in values values-night; do
  mkdir -p "$res/$dir"
  cat > "$res/$dir/themes.xml" <<'XML'
<resources xmlns:tools="http://schemas.android.com/tools">
    <style name="Theme.explore" parent="Theme.Material3.DayNight.NoActionBar">
        <item name="android:windowBackground">@drawable/explore_launch</item>
        <item name="android:statusBarColor">@color/explore_night</item>
        <item name="android:navigationBarColor">@color/explore_night</item>
        <item name="android:windowSplashScreenBackground" tools:targetApi="31">@color/explore_night</item>
        <item name="android:windowSplashScreenIconBackgroundColor" tools:targetApi="31">@color/explore_night</item>
    </style>
</resources>
XML
done
echo "Thème de lancement écrit dans $res"
