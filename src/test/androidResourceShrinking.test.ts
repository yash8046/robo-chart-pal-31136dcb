import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Android optimized resource shrinking', () => {
  it('opts into integrated R8 resource shrinking on AGP 8.13', () => {
    const properties = readFileSync('android/gradle.properties', 'utf8');
    const values = Object.fromEntries(properties.split(/\r?\n/)
      .filter(line => line.trim() && !line.trim().startsWith('#'))
      .map(line => line.split('=').map(value => value.trim())));
    expect(values['android.r8.optimizedResourceShrinking']).toBe('true');
    expect(values['android.enableR8.fullMode']).toBe('true');
    expect(readFileSync('android/build.gradle', 'utf8'))
      .toContain("classpath 'com.android.tools.build:gradle:8.13.0'");
  });

  it('preserves release minification, resource shrinking and optimized ProGuard configuration', () => {
    const app = readFileSync('android/app/build.gradle', 'utf8');
    const release = app.slice(app.indexOf('    buildTypes {'), app.indexOf('        debug {'));
    expect(release).toMatch(/minifyEnabled\s+true/);
    expect(release).toMatch(/shrinkResources\s+true/);
    expect(release).toContain("getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'");
    expect(release).toContain('signingConfig signingConfigs.release');
  });
});