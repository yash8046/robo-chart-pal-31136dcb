import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const script = resolve('scripts/patch-capacitor-r8.mjs');
const scoped = `-keep,allowoptimization public class !com.algo.insight.**, * extends com.getcapacitor.Plugin { *; }

 -keep,allowoptimization public class com.algo.insight.** extends com.getcapacitor.Plugin {
     !private <fields>;
     !private <methods>;
     public <init>(...);
     @com.getcapacitor.PluginMethod <methods>;
     @com.getcapacitor.annotation.ActivityCallback <methods>;
     @com.getcapacitor.annotation.PermissionCallback <methods>;
 }`;
const original = readFileSync('node_modules/@capacitor/android/capacitor/proguard-rules.pro', 'utf8')
  .replace(scoped, '-keep,allowoptimization public class * extends com.getcapacitor.Plugin { *; }')
  .split('-keep,allowoptimization').join('-keep');
const expected = original
  .replace('-keep @com.getcapacitor.annotation.CapacitorPlugin public class *', '-keep,allowoptimization @com.getcapacitor.annotation.CapacitorPlugin public class *')
  .replace('-keep public class * extends com.getcapacitor.Plugin { *; }', scoped);

function fixture(source: string, version: string, check: (root: string, file: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'capacitor-r8-'));
  const pkg = join(root, 'node_modules/@capacitor/android');
  mkdirSync(join(pkg, 'capacitor'), { recursive: true });
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ version }));
  const file = join(pkg, 'capacitor/proguard-rules.pro');
  writeFileSync(file, source);
  try { check(root, file); } finally { rmSync(root, { recursive: true, force: true }); }
}
const run = (cwd: string) => execFileSync(process.execPath, [script], { cwd, stdio: 'pipe' });

describe('Capacitor R8 app-private persistent patch', () => {
  it('preserves third-party and reflective members while narrowing only app private internals, and replays after reinstall', () => {
    fixture(original, '8.2.0', (root, file) => {
      run(root);
      expect(readFileSync(file, 'utf8')).toBe(expected);
      run(root);
      expect(readFileSync(file, 'utf8')).toBe(expected);
      writeFileSync(file, original);
      run(root);
      expect(readFileSync(file, 'utf8')).toBe(expected);
    });
  });
  it('migrates the previous optimization-only patch', () => {
    const previous = original
      .replace('-keep @com.getcapacitor.annotation.CapacitorPlugin public class *', '-keep,allowoptimization @com.getcapacitor.annotation.CapacitorPlugin public class *')
      .replace('-keep public class * extends com.getcapacitor.Plugin { *; }', '-keep,allowoptimization public class * extends com.getcapacitor.Plugin { *; }');
    fixture(previous, '8.2.0', (root, file) => {
      run(root);
      expect(readFileSync(file, 'utf8')).toBe(expected);
    });
  });
  it('rejects unaudited versions, changed rules, and partial patches without writing', () => {
    for (const [source, version] of [[original, '8.3.0'], [original + '\n# drift', '8.2.0'], [original.replace('-keep public', '-keep,allowoptimization public'), '8.2.0']]) {
      fixture(source, version, (root, file) => {
        expect(() => run(root)).toThrow();
        expect(readFileSync(file, 'utf8')).toBe(source);
      });
    }
  });
  it('runs on install and sync and keeps both app bridge rules non-shrinkable and non-renamable', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    for (const hook of ['postinstall', 'android:sync']) {
      expect(scripts[hook].split(' && ')).toContain('node scripts/patch-capacitor-r8.mjs');
    }
    const rules = readFileSync('android/app/proguard-rules.pro', 'utf8');
    expect(rules).toContain('-keep,allowoptimization @com.getcapacitor.annotation.CapacitorPlugin class *');
    expect(rules).toContain('-keep,allowoptimization class * extends com.getcapacitor.Plugin');
    expect(rules).not.toMatch(/-keep[^\n]*(allowshrinking|allowobfuscation)/);
    expect(rules).toContain('@com.getcapacitor.annotation.ActivityCallback <methods>;');
    expect(rules).toContain('@com.getcapacitor.annotation.PermissionCallback <methods>;');
    expect(rules).toContain('public <init>(...);');
  });
});