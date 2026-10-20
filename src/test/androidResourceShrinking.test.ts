import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Android optimized resource shrinking', () => {
  it('preserves integrated R8 resource shrinking on AGP 9.0', () => {
    const properties = readFileSync('android/gradle.properties', 'utf8');
    const values = Object.fromEntries(properties.split(/\r?\n/)
      .filter(line => line.trim() && !line.trim().startsWith('#'))
      .map(line => line.split('=').map(value => value.trim())));
    expect(values['android.r8.optimizedResourceShrinking']).toBe('true');
    expect(values['android.enableR8.fullMode']).toBe('true');
    expect(readFileSync('android/build.gradle', 'utf8'))
      .toContain("classpath 'com.android.tools.build:gradle:9.0.0'");
  });

  it('uses AGP 9 transitional compatibility and removes obsolete build-feature defaults', () => {
    const properties = readFileSync('android/gradle.properties', 'utf8');
    expect(properties).toMatch(/^android.builtInKotlin=false$/m);
    expect(properties).toMatch(/^android.newDsl=false$/m);
    for (const feature of ['buildconfig', 'aidl', 'renderscript']) {
      expect(properties).not.toMatch(new RegExp(`^android\\.defaults\\.buildfeatures\\.${feature}=`, 'm'));
    }
    expect(readFileSync('android/build.gradle', 'utf8'))
      .toContain("resolutionStrategy.force 'com.android.tools.build:gradle:9.0.0'");
  });

  it('pins the required Gradle 9.1 release with distribution checksum validation', () => {
    const wrapper = readFileSync('android/gradle/wrapper/gradle-wrapper.properties', 'utf8');
    expect(wrapper).toContain('gradle-9.1.0-bin.zip');
    expect(wrapper).toContain('distributionSha256Sum=a17ddd85a26b6a7f5ddb71ff8b05fc5104c0202c6e64782429790c933686c806');
    expect(wrapper).toContain('validateDistributionUrl=true');
    expect(readFileSync('android/gradle/wrapper/gradle-wrapper.jar').subarray(0, 2).toString()).toBe('PK');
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