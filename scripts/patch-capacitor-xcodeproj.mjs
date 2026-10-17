// @capacitor/cli hardcodes the iOS project as ios/App/App.xcodeproj. Our project
// is ios/App/Algo Insight.xcodeproj, so without this patch `cap sync ios` fails
// with "ENOENT ... App.xcodeproj/project.pbxproj" and never writes
// CapApp-SPM/Package.swift. Idempotent; runs on postinstall and before ios sync.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const target = 'node_modules/@capacitor/cli/dist/config.js';
const from = '`${nativeProjectDir}/App.xcodeproj`';
const to = '`${nativeProjectDir}/Algo Insight.xcodeproj`';

if (!existsSync(target)) {
  console.log('[patch-capacitor-xcodeproj] @capacitor/cli not installed, skipping');
  process.exit(0);
}
const src = readFileSync(target, 'utf8');
if (src.includes(to)) {
  console.log('[patch-capacitor-xcodeproj] already patched');
} else if (src.includes(from)) {
  writeFileSync(target, src.replace(from, to));
  console.log('[patch-capacitor-xcodeproj] project path -> ios/App/Algo Insight.xcodeproj');
} else {
  console.error('[patch-capacitor-xcodeproj] ERROR: pattern not found; @capacitor/cli changed');
  process.exit(1);
}
