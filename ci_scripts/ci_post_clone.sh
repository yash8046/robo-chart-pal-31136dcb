#!/bin/sh
# Xcode Cloud: post-clone bootstrap.
#
# Xcode Cloud clones the repository WITHOUT node_modules (correctly ignored by
# git), but ios/App/CapApp-SPM/Package.swift references every Capacitor plugin
# through a relative node_modules path. "Resolve package dependencies" therefore
# fails with "@capacitor/... doesn't exist" unless the JS dependencies are
# installed first. This script installs them and re-syncs the iOS platform.
#
# No app code, configuration, plugin or product setting is changed here.

set -eu

REPO_ROOT="${CI_PRIMARY_REPOSITORY_PATH:-}"
if [ -z "$REPO_ROOT" ]; then
  # Fallback for local runs: repo root is one level above ci_scripts/.
  REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fi

echo "[ci_post_clone] repository: $REPO_ROOT"
cd "$REPO_ROOT"

# Xcode Cloud images do not ship Node.js.
if ! command -v node >/dev/null 2>&1; then
  echo "[ci_post_clone] installing Node.js via Homebrew"
  export HOMEBREW_NO_AUTO_UPDATE=1
  export HOMEBREW_NO_INSTALL_CLEANUP=1
  brew install node@20
  export PATH="$(brew --prefix node@20)/bin:$PATH"
fi

echo "[ci_post_clone] node $(node -v) / npm $(npm -v)"

if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

# Build the web assets Capacitor copies into the iOS app bundle,
# then regenerate the iOS platform (plugin list + SPM package refs).
npm run build:native
npm run ios:sync

echo "[ci_post_clone] done"
