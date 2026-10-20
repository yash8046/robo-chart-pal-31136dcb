import fs from 'node:fs';
import path from 'node:path';

// AGP 9 rejects the non-optimizing default even in a library with minify disabled.
// Patch only the audited upstream 8.0.0 call; fail visibly on unexpected input.
const pluginRoot = path.resolve('node_modules/@capacitor-community/admob');
const packagePath = path.join(pluginRoot, 'package.json');
const gradlePath = path.join(pluginRoot, 'android/build.gradle');
const { version } = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const source = fs.readFileSync(gradlePath, 'utf8');
const legacy = /getDefaultProguardFile\(\s*(['"])proguard-android\.txt\1\s*\)/g;
const optimized = /getDefaultProguardFile\(\s*(['"])proguard-android-optimize\.txt\1\s*\)/;
const matches = [...source.matchAll(legacy)];

if (matches.length === 0 && optimized.test(source)) {
  console.log(`[AdMob Android] ${version}: optimized default already present.`);
} else if (version === '8.0.0' && matches.length === 1) {
  const patched = source.replace(legacy, "getDefaultProguardFile('proguard-android-optimize.txt')");
  fs.writeFileSync(gradlePath, patched);
  console.log(`[AdMob Android] ${version}: applied AGP 9 optimized-default compatibility patch.`);
} else {
  throw new Error(`[AdMob Android] Unexpected Gradle configuration for ${version}; review the compatibility patch before building.`);
}