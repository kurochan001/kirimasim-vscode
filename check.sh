#!/usr/bin/env bash
# Local check: the Python reader and the fixed data, then the extension when Node.js is set up.
# Usage: ./check.sh        PYTHON selects the interpreter (Python 3.12 or later).
set -euo pipefail
cd "$(dirname "$0")"
python="${PYTHON:-python3}"
"$python" --version
PYTHONDONTWRITEBYTECODE=1 "$python" -m unittest discover -s tests -t tests
if [[ ! -d node_modules ]]; then
  echo "check.sh: the Python checks passed; the extension was not checked. Run npm ci first" >&2
  exit 0
fi
npm test --silent
"$python" -I -B scripts/package.py --check
echo "check.sh: all checks passed"
