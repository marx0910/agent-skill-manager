#!/bin/bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
skill_dir="$project_dir/../agent-skill-decision-maker"
resources="$project_dir/Resources"
output_dir="$project_dir/dist"
node_version=24.22.3
artifact_name=AgentSkillManager
arch=universal
app_only=false
sign_identity="${SKILL_DOCK_SIGN_IDENTITY:--}"
notary_profile="${SKILL_DOCK_NOTARY_PROFILE:-}"
node_cache="${SKILL_DOCK_NODE_CACHE:-$HOME/Library/Caches/SkillDock/build/node}"

log() {
  local level="$1"
  shift
  printf '%s [%s] package %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$level" "$*" >&2
}

fail() {
  log ERROR "$*"
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --arch)
      [[ $# -ge 2 ]] || fail '--arch requires an architecture'
      arch="$2"
      shift 2
      ;;
    --app-only)
      app_only=true
      shift
      ;;
    -h|--help)
      printf '%s\n' 'Usage: build-dmg.sh [--arch universal|arm64|x86_64] [--app-only]'
      exit 0
      ;;
    *) fail "unknown argument: $1" ;;
  esac
done

[[ "$(uname -s)" == Darwin ]] || fail 'macOS is required'
app_name="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$resources/Info.plist")"
case "$arch" in
  universal) slices=(arm64 x86_64) ;;
  arm64|x86_64) slices=("$arch") ;;
  *) fail "unsupported architecture: $arch" ;;
esac
host_arch="$(uname -m)"
[[ "$host_arch" == arm64 || "$host_arch" == x86_64 ]] || fail "unsupported build host: $host_arch"
if [[ -n "$notary_profile" && ( "$sign_identity" == - || "$app_only" == true ) ]]; then
  fail 'notarization requires a Developer ID Application identity and DMG output'
fi

mkdir -p "$output_dir" "$node_cache"
lock="$output_dir/.packaging-lock"
mkdir "$lock" 2>/dev/null || fail "another build is using $output_dir"
stage=''
cleanup() {
  if [[ -n "$stage" ]]; then
    rm -rf "$stage"
  fi
  rmdir "$lock"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
stage="$(mktemp -d "$output_dir/.packaging.XXXXXXXX")"

verify_archive() {
  local archive="$1" expected="$2" digest
  digest="$(shasum -a 256 "$archive")"
  [[ "${digest%% *}" == "$expected" ]]
}

extract_node() {
  local cpu="$1" platform expected distribution archive download
  case "$cpu" in
    arm64)
      platform=arm64
      expected=1d64136c8a43d648d1b3bad10797a4c995b1ca032d2bde8799de43b37f058fe5
      ;;
    x86_64)
      platform=x64
      expected=4daeec962855c1a6e66cda398a25037319dc1bbd4a0939188b3547afbbfb6490
      ;;
  esac
  distribution="node-v$node_version-darwin-$platform"
  if [[ -x "$stage/tools/$distribution/bin/node" ]]; then
    printf '%s\n' "$stage/tools/$distribution"
    return
  fi

  archive="$node_cache/$distribution.tar.xz"
  if [[ ! -f "$archive" ]] || ! verify_archive "$archive" "$expected"; then
    log INFO "download $distribution"
    download="$stage/$distribution.tar.xz"
    curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
      --retry 2 --connect-timeout 15 --max-time 300 \
      --output "$download" "https://nodejs.org/dist/v$node_version/$distribution.tar.xz" \
      || fail "download failed for $distribution"
    verify_archive "$download" "$expected" || fail "SHA-256 mismatch for $distribution"
    tar -xJf "$download" -C "$stage/tools" || fail "could not extract $distribution"
    mv -f "$download" "$archive" || fail "could not cache $distribution"
  else
    tar -xJf "$archive" -C "$stage/tools" || fail "could not extract $distribution"
  fi
  printf '%s\n' "$stage/tools/$distribution"
}

mkdir "$stage/tools"
host_node_dir="$(extract_node "$host_arch")"
host_node="$host_node_dir/bin/node"
npm_cli="$host_node_dir/lib/node_modules/npm/bin/npm-cli.js"
export PATH="$host_node_dir/bin:$PATH"
export npm_config_cache="${npm_config_cache:-$HOME/Library/Caches/SkillDock/build/npm}"

app="$stage/$app_name.app"
app_resources="$app/Contents/Resources"
dashboard="$app_resources/Dashboard"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Helpers" "$dashboard/app/src"

log INFO 'build dashboard'
web_source="$stage/dashboard-source"
mkdir -p "$web_source"
cp "$skill_dir/package.json" "$skill_dir/package-lock.json" "$web_source/"
rsync -r --exclude dist --exclude .DS_Store "$skill_dir/app/" "$web_source/app/"
(
  cd "$web_source"
  "$host_node" "$npm_cli" ci --include=dev --ignore-scripts --no-audit --no-fund
  "$host_node" "$npm_cli" run build
  "$host_node" "$npm_cli" ci --omit=dev --ignore-scripts --no-audit --no-fund
)
if [[ -n "$(find "$web_source/node_modules" -name '*.node' -print -quit)" ]]; then
  fail 'production dependencies contain a native Node module that requires architecture-specific packaging'
fi
cp "$web_source/package.json" "$dashboard/"
mv "$web_source/node_modules" "$dashboard/node_modules"
mv "$web_source/app/dist" "$dashboard/app/dist"
cp -R "$web_source/app/src/locales" "$dashboard/app/src/"
cp "$web_source/app/src/skill-summary.mjs" "$dashboard/app/src/"
mkdir "$dashboard/scripts"
for module in backup-history catalog errors packages server skill-format targets; do
  cp "$skill_dir/scripts/$module.mjs" "$dashboard/scripts/"
done
cp "$project_dir/Runtime/macos-server.mjs" "$dashboard/scripts/"
cp "$resources/desktop.css" "$dashboard/app/dist/"
cp "$resources/desktop.js" "$app_resources/"
"$host_node" --input-type=module -e '
  import { readFileSync, writeFileSync } from "node:fs";
  const file = process.argv[1];
  const html = readFileSync(file, "utf8");
  if (!html.includes("<html ") || !html.includes("</head>")) throw new Error("Dashboard output is missing its html or head tag");
  writeFileSync(file, html
    .replace("<html ", "<html data-shell=\"macos\" ")
    .replace("</head>", "  <link rel=\"stylesheet\" href=\"/desktop.css\">\n</head>"));
' "$dashboard/app/dist/index.html"
cp "$skill_dir/references/cc-switch-icon-license.txt" "$app_resources/AgentIcon-LICENSE.txt"
cp "$host_node_dir/LICENSE" "$app_resources/Node-LICENSE.txt"
for notice in LICENSE NOTICE THIRD_PARTY_NOTICES.md; do
  cp "$skill_dir/$notice" "$app_resources/$notice"
done

log INFO "build native app arch=$arch"
app_binaries=()
node_binaries=()
minimum_os="$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$resources/Info.plist")"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$resources/Info.plist")"
sdk="$(xcrun --sdk macosx --show-sdk-path)"
for cpu in "${slices[@]}"; do
  node_dir="$(extract_node "$cpu")"
  node_binaries+=("$node_dir/bin/node")
  app_binary="$stage/SkillDock-$cpu"
  xcrun swiftc -swift-version 6 -O -sdk "$sdk" \
    -target "$cpu-apple-macosx$minimum_os" -module-cache-path "$stage/module-cache" \
    -module-name SkillDock "$project_dir"/Sources/SkillDock/*.swift -o "$app_binary"
  app_binaries+=("$app_binary")
done

place_binary() {
  local destination="$1"
  shift
  if [[ $# -eq 1 ]]; then
    cp "$1" "$destination"
  else
    xcrun lipo -create "$@" -output "$destination"
  fi
  chmod 755 "$destination"
}
place_binary "$app/Contents/MacOS/SkillDock" "${app_binaries[@]}"
place_binary "$app/Contents/Helpers/node" "${node_binaries[@]}"
cp "$resources/Info.plist" "$app/Contents/Info.plist"
plutil -lint -s "$app/Contents/Info.plist"

iconset="$stage/SkillDock.iconset"
app_icon="$skill_dir/app/public/this-is-my-house-dolphin-ink-light.png"
mkdir "$iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$app_icon" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  retina=$((size * 2))
  sips -z "$retina" "$retina" "$app_icon" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$app_resources/SkillDock.icns"

log INFO 'sign app and helper'
if [[ "$sign_identity" == - ]]; then
  sign_args=(--sign - --timestamp=none)
else
  sign_args=(--sign "$sign_identity" --timestamp --options runtime)
fi
codesign --force "${sign_args[@]}" --entitlements "$resources/Node.entitlements" "$app/Contents/Helpers/node"
codesign --force "${sign_args[@]}" "$app"
codesign --verify --deep --strict "$app"
if [[ "$arch" == universal || "$arch" == "$host_arch" ]]; then
  "$app/Contents/Helpers/node" -e 'function sum(a, b) { return a + b; } for (let i = 0; i < 1e5; i++) if (sum(i, i) !== i * 2) process.exit(1)'
fi

dmg_name="$artifact_name-$version-$arch.dmg"
if [[ "$app_only" == false ]]; then
  log INFO "create $dmg_name"
  mkdir "$stage/image"
  ditto --noqtn "$app" "$stage/image/$app_name.app"
  ln -s /Applications "$stage/image/Applications"
  hdiutil create -quiet -format UDZO -fs HFS+ -volname "$app_name" -srcfolder "$stage/image" "$stage/$dmg_name"
  if [[ "$sign_identity" != - ]]; then
    codesign --sign "$sign_identity" --timestamp "$stage/$dmg_name"
    codesign --verify "$stage/$dmg_name"
  fi
  if [[ -n "$notary_profile" ]]; then
    log INFO 'submit disk image for notarization'
    xcrun notarytool submit "$stage/$dmg_name" --keychain-profile "$notary_profile" --wait
    xcrun stapler staple "$stage/$dmg_name"
    xcrun stapler validate "$stage/$dmg_name"
  fi
  hdiutil verify -quiet "$stage/$dmg_name"
fi

published_app="$output_dir/$app_name.app"
if [[ -e "$published_app" ]]; then
  mv "$published_app" "$stage/previous.app"
fi
if ! mv "$app" "$published_app"; then
  if [[ -e "$stage/previous.app" ]]; then
    mv "$stage/previous.app" "$published_app"
  fi
  fail 'could not publish app bundle'
fi
log INFO "app $published_app"
if [[ "$app_only" == false ]]; then
  (cd "$stage" && shasum -a 256 "$dmg_name") > "$stage/$dmg_name.sha256"
  mv -f "$stage/$dmg_name" "$stage/$dmg_name.sha256" "$output_dir/"
  log INFO "dmg $output_dir/$dmg_name"
fi
