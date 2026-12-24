import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

// GHSA-rvm3-566m-v7fv: needed until @capacitor/android and @capacitor/ios are 8.5.1 or newer.
describe('links cannot open the internal request proxy as a page', () => {
  it('Android registers the guard and it covers both proxy paths', () => {
    expect(read('android/app/src/main/java/com/algo/insight/MainActivity.java')).toContain('registerPlugin(ProxyNavigationGuardPlugin.class)');
    const bridge = read('node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/Bridge.java');
    const paths = [...bridge.matchAll(/INTERCEPTOR_START = "([^"]+)"/g)].map((m) => m[1]);
    const blocked = read('android/app/src/main/java/com/algo/insight/ProxyNavigationGuardPlugin.java').match(/contains\("([^"]+)"\)/)?.[1];
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => path.includes(blocked!))).toBe(true);
  });

  it('iOS registers the guard', () => {
    const source = read('ios/App/App/MainViewController.swift');
    expect(source).toContain('registerPluginInstance(ProxyNavigationGuardPlugin())');
    expect(source).toContain('path.contains("/_capacitor_http")');
  });
});
