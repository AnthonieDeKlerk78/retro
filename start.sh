#!/usr/bin/env bash
set -eo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# Non-interactive shells may not have loaded the user's Node installation.
if ! command -v npm >/dev/null && [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
  source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
fi

if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Install Node.js 24 and npm, then run ./start.sh again." >&2
  exit 1
fi

if [[ ! -x node_modules/.bin/vite || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci --include=dev
fi

exec npm run dev -- "$@"
