#!/bin/bash
# Beetroot Dealer for Mac (double-click) and Linux (./start.command)
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org and double-click start.command again."
  (open https://nodejs.org/ || xdg-open https://nodejs.org/) >/dev/null 2>&1
  read -r -p "Press Enter to close"
  exit 1
fi
if [ ! -f dist/index.html ]; then
  echo "First start: installing and building the app. This takes a minute..."
  npm install && npm run build || { read -r -p "Something went wrong. Press Enter to close"; exit 1; }
elif [ ! -d node_modules/express ]; then
  echo "First start: installing. This takes a minute..."
  npm install --omit=dev || { read -r -p "Something went wrong. Press Enter to close"; exit 1; }
fi
exec node --disable-warning=ExperimentalWarning server/index.js --open
