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

# The workflow must build ios/App/Algo Insight.xcodeproj with scheme
# "Algo Insight". Never symlink an old path to it: xcodebuild crashed (exit 133).
if [ ! -d "ios/App/Algo Insight.xcodeproj" ]; then
  echo "[ci_post_clone] ERROR: ios/App/Algo Insight.xcodeproj missing" >&2
  exit 1
fi
if [ -e "ios/App/App.xcodeproj" ]; then
  echo "[ci_post_clone] removing stale ios/App/App.xcodeproj" >&2
  rm -rf "ios/App/App.xcodeproj"
fi

# Xcode Cloud can restore DerivedData / SwiftPM state cached from builds of the
# old "App" project and target. Clear it so package resolution starts clean.
if [ -n "${CI_DERIVED_DATA_PATH:-}" ] && [ -d "$CI_DERIVED_DATA_PATH" ]; then
  echo "[ci_post_clone] clearing cached DerivedData at $CI_DERIVED_DATA_PATH"
  find "$CI_DERIVED_DATA_PATH" -mindepth 1 -maxdepth 1 -exec rm -rf {} + || true
fi
rm -rf ios/App/.swiftpm "ios/App/Algo Insight.xcodeproj/project.xcworkspace/xcuserdata" || true

# @capacitor/cli 8 requires Node.js >= 22. Xcode Cloud images do not ship
# Node.js (or may ship an older one), so install Homebrew's node@22 and put it
# first on PATH before any npm/npx/Capacitor command runs.
REQUIRED_NODE_MAJOR=22
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

if ! command -v node >/dev/null 2>&1 || [ "$(node_major)" -lt "$REQUIRED_NODE_MAJOR" ]; then
  echo "[ci_post_clone] installing Node.js $REQUIRED_NODE_MAJOR via Homebrew"
  export HOMEBREW_NO_AUTO_UPDATE=1
  export HOMEBREW_NO_INSTALL_CLEANUP=1
  brew install node@22
  export PATH="$(brew --prefix node@22)/bin:$PATH"
fi

if [ "$(node_major)" -lt "$REQUIRED_NODE_MAJOR" ]; then
  echo "[ci_post_clone] ERROR: Node.js >= $REQUIRED_NODE_MAJOR required, active is $(node -v 2>/dev/null || echo none) at $(command -v node || echo none)" >&2
  exit 1
fi

echo "[ci_post_clone] node $(node -v) at $(command -v node)"
echo "[ci_post_clone] npm $(npm -v) at $(command -v npm) / npx at $(command -v npx)"

# Capacitor's CLI and the sync scripts live in devDependencies; a CI image that
# exports NODE_ENV=production would skip them and `npx cap` would then try to
# fetch the CLI interactively (and fail). Force dev deps and non-interactive npx.
unset NODE_ENV || true
export npm_config_yes=true

# The editor manages dependencies with bun, so package-lock.json can fall out of
# sync with package.json. `npm ci` then aborts ("Missing: ... from lock file")
# and every Capacitor plugin is missing. Fall back to a normal install instead
# of failing the whole archive.
if [ -f package-lock.json ] && npm ci --include=dev; then
  echo "[ci_post_clone] npm ci succeeded"
else
  echo "[ci_post_clone] npm ci failed or no lockfile; falling back to npm install" >&2
  npm install --include=dev --no-audit --no-fund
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
RESOLVED="ios/App/Algo Insight.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved"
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
