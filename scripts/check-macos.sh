#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception
# Run the checks of ci.yml on one committed tree, even with local edits.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
commit=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
echo "macOS: checking $commit"

if [[ $(uname -s) != Darwin ]]; then
  echo "Run this check on macOS." >&2
  exit 1
fi
if [[ -x work/node24/bin/node ]]; then
  export PATH="$PWD/work/node24/bin:$PATH"
fi
if [[ $(node --version) != v24.* ]]; then
  echo "Use Node.js 24 on PATH or in work/node24/bin." >&2
  exit 1
fi
node --version

tmp=$(mktemp -d "${TMPDIR:-/tmp}/kirimasim-macos.XXXXXXXX")
trap 'rm -r "$tmp"' EXIT
git archive "$commit" | tar -xf - -C "$tmp"
# A Git hook can export paths into the original repository.
for var in $(git rev-parse --local-env-vars); do unset "$var"; done
cd "$tmp"
npm ci --include=dev --prefer-offline --no-audit --no-fund
if [[ ! -d node_modules ]]; then
  echo "npm ci did not install the extension dependencies." >&2
  exit 1
fi

failed=0
for version in 3.12 3.14; do
  if ! python=$(command -v "python$version" || uv python find --offline --no-project --system "$version") ||
      [[ $("$python" -I -B -c 'import sys; print("%d.%d" % sys.version_info[:2])') != "$version" ]]; then
    echo "Install Python $version on PATH or with uv." >&2
    failed=1
    continue
  fi
  echo "macOS: running ./check.sh with Python $version"
  if ! PYTHON="$python" ./check.sh; then
    echo "macOS: Python $version check failed." >&2
    failed=1
  fi
done
exit "$failed"
