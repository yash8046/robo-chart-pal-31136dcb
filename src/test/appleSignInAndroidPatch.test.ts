import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const patchScript = resolve('scripts/patch-apple-signin-android.mjs');
const legacy = "getDefaultProguardFile('proguard-android.txt')";
const optimized = "getDefaultProguardFile('proguard-android-optimize.txt')";
const original = `release {\n minifyEnabled false\n proguardFiles ${legacy}, 'proguard-rules.pro'\n}\n// sign-in behavior unchanged\n`;

function withPlugin(source: string, version: string, check: (root: string, gradle: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'applesignin-agp9-'));
  const plugin = join(root, 'node_modules/@capacitor-community/apple-sign-in');
  mkdirSync(join(plugin, 'android'), { recursive: true });
  const gradle = join(plugin, 'android/build.gradle');
  writeFileSync(join(plugin, 'package.json'), JSON.stringify({ version }));
  writeFileSync(gradle, source);
  try { check(root, gradle); } finally { rmSync(root, { recursive: true, force: true }); }
}

const run = (cwd: string) => execFileSync(process.execPath, [patchScript], { cwd, encoding: 'utf8', stdio: 'pipe' });

describe('Apple Sign-In Android AGP 9 compatibility patch', () => {
  it('changes only the incompatible default and replays after dependency reinstall', () => {
    withPlugin(original, '7.1.0', (root, gradle) => {
      run(root);
      expect(readFileSync(gradle, 'utf8')).toBe(original.replace(legacy, optimized));
      writeFileSync(gradle, original);
      run(root);
      expect(readFileSync(gradle, 'utf8')).toBe(original.replace(legacy, optimized));
    });
  });

  it('is idempotent and accepts an upstream optimized default without modifying it', () => {
    withPlugin(original.replace(legacy, optimized), '7.2.0', (root, gradle) => {
      run(root);
      run(root);
      expect(readFileSync(gradle, 'utf8')).toBe(original.replace(legacy, optimized));
    });
  });

  it('rejects unaudited versions, missing calls and duplicate calls without writing', () => {
    for (const [source, version] of [[original, '8.0.0'], ['release {}', '7.1.0'], [original + legacy, '7.1.0']]) {
      withPlugin(source, version, (root, gradle) => {
        expect(() => run(root)).toThrow();
        expect(readFileSync(gradle, 'utf8')).toBe(source);
      });
    }
  });

  it('runs on installation and Android sync while retaining existing platform hooks', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(scripts.postinstall.split(' && ')).toContain('node scripts/patch-apple-signin-android.mjs');
    expect(scripts['android:sync'].split(' && ')).toContain('node scripts/patch-apple-signin-android.mjs');
    expect(scripts.postinstall).toContain('node scripts/patch-apple-signin-spm.mjs');
    expect(scripts.postinstall).toContain('node scripts/patch-admob-android.mjs');
    expect(scripts.postinstall).toContain('node scripts/patch-ios-google-audience.mjs');
  });
});
describe('Android Gradle files avoid the non-optimizing ProGuard default', () => {
  it('no installed Android plugin or app module references proguard-android.txt', () => {
    const { readdirSync, statSync, existsSync } = fs;
    const files: string[] = ['android/build.gradle', 'android/app/build.gradle'];
    for (const scope of ['node_modules/@capacitor', 'node_modules/@capacitor-community', 'node_modules/@capacitor-firebase', 'node_modules/@capawesome']) {
      if (!existsSync(scope)) continue;
      for (const pkg of readdirSync(scope)) {
        for (const g of [join(scope, pkg, 'android/build.gradle'), join(scope, pkg, 'capacitor/build.gradle')]) {
          if (existsSync(g) && statSync(g).isFile()) files.push(g);
        }
      }
    }
    const offenders = files.filter((f) => /getDefaultProguardFile\(\s*['"]proguard-android\.txt['"]\s*\)/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
