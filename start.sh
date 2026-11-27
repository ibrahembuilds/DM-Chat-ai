#!/usr/bin/env sh
# Start DM AI CHAT on Mac or Linux: ./start.sh   (the first start takes a few minutes)
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Node.js is not installed yet. Install the LTS version from https://nodejs.org, then run ./start.sh again."
  echo ""
  exit 1
fi
exec node scripts/start.mjs "$@"
