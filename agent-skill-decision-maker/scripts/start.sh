#!/bin/sh
set -eu

export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/node/bin"
node_bin="${SKILL_DOCK_NODE:-$(command -v node || true)}"
bundled_node="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
if [ -z "$node_bin" ] && [ -x "$bundled_node" ]; then
  node_bin="$bundled_node"
fi
if [ -z "$node_bin" ]; then
  printf '%s\n' '请先安装 Node.js 24 LTS，或设置 SKILL_DOCK_NODE 指向 Node.js。' >&2
  exit 1
fi

exec "$node_bin" "$(dirname "$0")/start.mjs" "$@"
