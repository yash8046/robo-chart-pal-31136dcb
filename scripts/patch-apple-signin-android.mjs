import fs from 'node:fs';
import path from 'node:path';

// AGP 9 rejects getDefaultProguardFile('proguard-android.txt') (it carries -dontoptimize),
// even in a library whose own minify is disabled. Upstream 7.1.0 is the latest release and
// still ships it. Patch only that audited call; sign-in code is untouched. Fail on surprises.
const pluginRoot = path.resolve('node_modules/@capacitor-community/apple-sign-in');
const packagePath = path.join(pluginRoot, 'package.json');
const gradlePath = path.join(pluginRoot, 'android/build.gradle');

if (!fs.existsSync(packagePath)) {
  console.log('[Apple Sign-In Android] plugin not installed, skipping.');
  process.exit(0);
}

const { version } = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const source = fs.readFileSync(gradlePath, 'utf8');
const legacy = /getDefaultProguardFile\(\s*(['"])proguard-android\.txt\1\s*\)/g;
const optimized = /getDefaultProguardFile\(\s*(['"])proguard-android-optimize\.txt\1\s*\)/;
const matches = [...source.matchAll(legacy)];

if (matches.length === 0 && optimized.test(source)) {
  console.log(`[Apple Sign-In Android] ${version}: optimized default already present.`);
} else if (version === '7.1.0' && matches.length === 1) {
  const patched = source.replace(legacy, "getDefaultProguardFile('proguard-android-optimize.txt')");
  fs.writeFileSync(gradlePath, patched);
  console.log(`[Apple Sign-In Android] ${version}: applied AGP 9 optimized-default compatibility patch.`);
} else {
  throw new Error(`[Apple Sign-In Android] Unexpected Gradle configuration for ${version}; review the compatibility patch before building.`);
}
