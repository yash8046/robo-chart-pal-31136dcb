import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Third-party plugins retain all members; audited app plugins retain their runtime surface.
const root = path.resolve('node_modules/@capacitor/android');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const file = path.join(root, 'capacitor/proguard-rules.pro');
const source = fs.readFileSync(file, 'utf8');
const selectors = [
  '-keep @com.getcapacitor.annotation.CapacitorPlugin public class *',
  '-keep public class * extends com.getcapacitor.Plugin { *; }',
];
const broad = '-keep,allowoptimization public class * extends com.getcapacitor.Plugin { *; }';
const scoped = `-keep,allowoptimization public class !com.algo.insight.**, * extends com.getcapacitor.Plugin { *; }

 -keep,allowoptimization public class com.algo.insight.** extends com.getcapacitor.Plugin {
     !private <fields>;
     !private <methods>;
     public <init>(...);
     @com.getcapacitor.PluginMethod <methods>;
     @com.getcapacitor.annotation.ActivityCallback <methods>;
     @com.getcapacitor.annotation.PermissionCallback <methods>;
 }`;
const normalized = source.replace(scoped, broad);
const original = normalized.replaceAll('-keep,allowoptimization', '-keep');
const hash = createHash('sha256').update(original).digest('hex');
if (version !== '8.2.0' || hash !== 'ed875ef632dc2e69b37423ccfdc2a08178a151885d09c3ff20dce396b4bdc949') {
  throw new Error(`[Capacitor R8] Unaudited ${version} rules; review reflection and DEX evidence before updating this patch.`);
}
let patched = original;
for (const selector of selectors) {
  patched = patched.replace(selector, selector.replace('-keep ', '-keep,allowoptimization '));
}
const previous = patched;
patched = patched.replace(broad, scoped);
if (source !== original && source !== previous && source !== patched) {
  throw new Error('[Capacitor R8] Unexpected partial or unrelated optimization patch; refusing to overwrite.');
}
if (source !== patched) fs.writeFileSync(file, patched);
console.log(`[Capacitor R8] ${version}: audited app private internals eligible; third-party members and runtime identifiers retained.`);