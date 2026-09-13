#!/bin/sh
# Xcode Cloud looks for ci_scripts/ either at the repository root or next to the
# Xcode project. This is a thin wrapper so both locations work; the real logic
# lives in the repository-root script.
set -eu

REPO_ROOT="${CI_PRIMARY_REPOSITORY_PATH:-}"
if [ -z "$REPO_ROOT" ]; then
  REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
fi

exec "$REPO_ROOT/ci_scripts/ci_post_clone.sh"
