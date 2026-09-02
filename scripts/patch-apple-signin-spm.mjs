// @capacitor-community/apple-sign-in@7.x pins capacitor-swift-pm to "from: 7.0.0",
// which SwiftPM resolves as 7.0.0..<8.0.0 and conflicts with every other Capacitor 8
// plugin (e.g. @capawesome/capacitor-app-update needs 8.0.0..<9.0.0).
// The plugin source is source-compatible with Capacitor 8, so we widen the range.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const target = 'node_modules/@capacitor-community/apple-sign-in/Package.swift';

if (!existsSync(target)) {
  console.log('[patch-apple-signin-spm] plugin not installed, skipping');
  process.exit(0);
}

const src = readFileSync(target, 'utf8');
const patched = src.replace(
  /\.package\(url:\s*"https:\/\/github\.com\/ionic-team\/capacitor-swift-pm\.git",\s*from:\s*"7\.0\.0"\)/,
  '.package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", "7.0.0"..<"9.0.0")',
);

if (patched === src) {
  console.log('[patch-apple-signin-spm] already patched or pattern not found');
} else {
  writeFileSync(target, patched);
  console.log('[patch-apple-signin-spm] widened capacitor-swift-pm range to 7.0.0..<9.0.0');
}
