#!/bin/sh
set -eu

scripts=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
app_name=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$scripts/../Resources/Info.plist")
if [ "$#" -gt 1 ]; then
  printf 'Usage: %s [path/to/%s.app]\n' "$0" "$app_name" >&2
  exit 64
fi
app=${1:-"$scripts/../dist/$app_name.app"}
app=$(CDPATH= cd -- "$app" && pwd)
executable=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
/usr/bin/codesign --verify --deep --strict "$app"
exec "$app/Contents/Helpers/node" "$scripts/smoke-test.mjs" "$app/Contents/MacOS/$executable"
