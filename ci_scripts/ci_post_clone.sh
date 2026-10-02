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

# Capacitor's CLI and the sync scripts live in devDependencies; a CI image that
# exports NODE_ENV=production would skip them and `npx cap` would then try to
# fetch the CLI interactively (and fail). Force dev deps and non-interactive npx.
unset NODE_ENV || true
export npm_config_yes=true

if [ -f package-lock.json ]; then
  npm ci --include=dev
else
  npm install --include=dev
fi

# Build the web assets Capacitor copies into the iOS app bundle,
# then regenerate the iOS platform (plugin list + SPM package refs).
npm run build:native

if [ ! -f dist/index.html ]; then
  echo "[ci_post_clone] ERROR: dist/index.html missing after build:native" >&2
  exit 1
fi

npm run ios:sync

# Swift package resolution is pinned by the committed Package.resolved. `cap sync`
# must never leave it missing, otherwise Xcode Cloud (automatic resolution
# disabled) fails with "a resolved file is required".
RESOLVED="ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved"
if [ ! -f "$RESOLVED" ]; then
  echo "[ci_post_clone] restoring $RESOLVED from git"
  git checkout -- "$RESOLVED"
fi
if [ ! -f "$RESOLVED" ]; then
  echo "[ci_post_clone] ERROR: $RESOLVED is not present in the repository" >&2
  exit 1
fi
echo "[ci_post_clone] Package.resolved present ($(grep -c '"identity"' "$RESOLVED") pins)"
# Fail with a clear message (instead of Xcode's resolver error) if a plugin
# added/changed a Swift package that the committed Package.resolved lacks.
node scripts/check-ios-spm-pins.mjs

echo "[ci_post_clone] done"
