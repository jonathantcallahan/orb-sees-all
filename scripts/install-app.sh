#!/bin/sh
# Builds Mochi.app, replaces the copy in /Applications and reopens it.
# If local/icons exists (your own icon art, kept out of git), the build uses it instead of the
# repo's default icon. Make it with: pnpm tauri icon local/app-icon.png --output local/icons
set -e
cd "$(dirname "$0")/.."
# The build signs its update bundle with the release key when it's on this machine
# (made with: pnpm tauri signer generate -w ~/.tauri/orb.key). Without it, skip the update bundle.
if [ -f ~/.tauri/orb.key ]; then
  export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/orb.key)"
  export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat ~/.tauri/orb.key.password 2>/dev/null)"
  UPDATER='{}'
else
  UPDATER='{"bundle":{"createUpdaterArtifacts":false}}'
fi
# Sign with Mochi's own certificate when it's in the keychain (see scripts/signing-certificate.md),
# so macOS keeps your answers to its privacy prompts from one build to the next. Without it, the
# build is signed ad hoc, and macOS asks again after every install. The certificate keeps the app's
# old name, Demian.
if security find-identity -p codesigning 2>/dev/null | grep -q '"Demian Code Signing"'; then
  export APPLE_SIGNING_IDENTITY="Demian Code Signing"
fi
# Homebrew's rustup doesn't put cargo on PATH.
command -v cargo >/dev/null || PATH="$(dirname "$(rustup which cargo)"):$PATH"
if [ -d local/icons ]; then
  ICONS='{"bundle":{"icon":["../local/icons/32x32.png","../local/icons/128x128.png","../local/icons/128x128@2x.png","../local/icons/icon.icns","../local/icons/icon.ico"]}}'
  pnpm tauri build --bundles app --config "$ICONS" --config "$UPDATER"
else
  pnpm tauri build --bundles app --config "$UPDATER"
fi
osascript -e 'quit app "Mochi"' 2>/dev/null || true
# The app was called Demian, and Orb Sees All before that; quit those copies too and move them to the Trash.
for old in "Demian" "Orb Sees All"; do
  osascript -e "quit app \"$old\"" 2>/dev/null || true
done
sleep 2
pkill -f "Mochi.app/Contents/MacOS" 2>/dev/null || true
for old in "Demian" "Orb Sees All"; do
  pkill -f "$old.app/Contents/MacOS" 2>/dev/null || true
  if [ -d "/Applications/$old.app" ]; then
    osascript -e "tell application \"Finder\" to delete POSIX file \"/Applications/$old.app\"" >/dev/null 2>&1 || true
  fi
done
sleep 1
ditto "src-tauri/target/release/bundle/macos/Mochi.app" "/Applications/Mochi.app"
# The build's own copies have the same app ID, so macOS could open one of them instead (from a
# notification, a link or Spotlight) and run a second Mochi. Once installed, forget and remove
# them, leaving /Applications/Mochi.app the only one. The update bundle beside them stays.
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
for built in src-tauri/target/release/bundle/macos/*.app; do
  [ -d "$built" ] || continue
  "$LSREGISTER" -u "$built" 2>/dev/null || true
  rm -rf "$built"
done
"$LSREGISTER" -f "/Applications/Mochi.app" 2>/dev/null || true
open "/Applications/Mochi.app"
