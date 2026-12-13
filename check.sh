#!/usr/bin/env bash
# Local check: the Python reader and the fixed data, then the extension when Node.js is set up.
# Usage: ./check.sh        PYTHON selects the interpreter (Python 3.12 or later).
set -euo pipefail
cd "$(dirname "$0")"
python="${PYTHON:-python3}"
"$python" --version
PYTHONDONTWRITEBYTECODE=1 "$python" -m unittest discover -s tests -t tests
if [[ -f package.json ]]; then
  if [[ -d node_modules ]]; then
    npm test --silent
  else
    echo "check.sh: node_modules is missing; run npm ci to check the extension" >&2
  fi
fi
echo "check.sh: all checks passed"
