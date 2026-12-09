#!/bin/sh
set -eu
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "Antigravity Atelier requires Node.js 22+. Install Node.js from https://nodejs.org or via Homebrew (brew install node)."
  printf "Press Return to close..."
  read -r _
  exit 1
fi
exec "$NODE_BIN" "$SCRIPT_DIR/src/cli/setup.mjs" "$@"
