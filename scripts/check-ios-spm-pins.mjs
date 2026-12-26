#!/usr/bin/env node
// Fails fast when the committed iOS Package.resolved does not pin every remote
// Swift package that the Capacitor plugins / Xcode project declare directly,
// or pins a version outside their declared range. Xcode Cloud runs with
// automatic package resolution disabled, so a stale file breaks the archive.
// Transitive dependencies need network resolution; regenerate them by
// resolving packages in Xcode (File > Packages > Resolve) and committing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'ios/App');
const RESOLVED = path.join(APP, 'App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved');

const V = (s) => {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(s || '');
  return m ? [+m[1], +m[2], +(m[3] || 0)] : null;
};
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const ident = (u) => u.replace(/\/$/, '').split('/').pop().replace(/\.git$/, '').toLowerCase();

function parseReq(r) {
  let m;
  if ((m = /(revision|branch):\s*"([^"]+)"/.exec(r))) return null;
  if ((m = /exact:\s*"([^"]+)"/.exec(r))) { const v = V(m[1]); return [v, [v[0], v[1], v[2] + 1]]; }
  if ((m = /"([^"]+)"\s*\.\.(<|\.)\s*"([^"]+)"/.exec(r))) { const hi = V(m[3]); if (m[2] === '.') hi[2]++; return [V(m[1]), hi]; }
  if ((m = /upToNextMinor\(from:\s*"([^"]+)"/.exec(r))) { const v = V(m[1]); return [v, [v[0], v[1] + 1, 0]]; }
  if ((m = /from:\s*"([^"]+)"/.exec(r))) { const v = V(m[1]); return [v, [v[0] + 1, 0, 0]]; }
  return null;
}
const PKG = /\.package\(\s*(?:name:\s*"[^"]*",\s*)?url:\s*"([^"]+)"\s*,\s*((?:\.\w+\([^)]*\))|(?:[^()]*?))\s*\)/gs;
const reqs = [];
const collect = (text, src) => { for (const [, url, r] of text.matchAll(PKG)) reqs.push({ id: ident(url), url, range: parseReq(r), src }); };

const cap = fs.readFileSync(path.join(APP, 'CapApp-SPM/Package.swift'), 'utf8');
collect(cap, 'CapApp-SPM');
for (const [, p] of cap.matchAll(/path:\s*"([^"]+)"/g)) {
  const f = path.join(APP, 'CapApp-SPM', p, 'Package.swift');
  if (fs.existsSync(f)) collect(fs.readFileSync(f, 'utf8'), p.split('node_modules/').pop());
}
const pbx = fs.readFileSync(path.join(APP, 'App.xcodeproj/project.pbxproj'), 'utf8');
for (const [, url, kind, mv] of pbx.matchAll(/repositoryURL = "([^"]+)";\s*requirement = \{\s*kind = (\w+);\s*minimumVersion = ([\d.]+);/g)) {
  const v = V(mv);
  reqs.push({ id: ident(url), url, range: [v, kind === 'upToNextMinorVersion' ? [v[0], v[1] + 1, 0] : [v[0] + 1, 0, 0]], src: 'App.xcodeproj' });
}
for (const [, url, ev] of pbx.matchAll(/repositoryURL = "([^"]+)";\s*requirement = \{\s*kind = exactVersion;\s*version = ([\d.]+);/g)) {
  const v = V(ev);
  reqs.push({ id: ident(url), url, range: [v, [v[0], v[1], v[2] + 1]], src: 'App.xcodeproj' });
}

if (!fs.existsSync(RESOLVED)) { console.error(`[spm-check] missing ${RESOLVED}`); process.exit(1); }
const pins = JSON.parse(fs.readFileSync(RESOLVED, 'utf8')).pins;
const byId = new Map();
const errors = [];
for (const p of pins) { if (byId.has(p.identity)) errors.push(`duplicate pin ${p.identity}`); byId.set(p.identity, p); }
for (const r of reqs) {
  const pin = byId.get(r.id);
  if (!pin) { errors.push(`${r.id} (${r.url}) required by ${r.src} is not pinned`); continue; }
  if (!r.range) continue;
  const v = V(pin.state?.version);
  if (!v || cmp(v, r.range[0]) < 0 || cmp(v, r.range[1]) >= 0)
    errors.push(`${r.id} pinned ${pin.state?.version} outside ${r.range[0].join('.')}..<${r.range[1].join('.')} (${r.src})`);
}
if (errors.length) {
  console.error('[spm-check] Package.resolved is out of date:\n  - ' + errors.join('\n  - '));
  console.error('[spm-check] Resolve packages in Xcode (File > Packages > Resolve Package Versions) and commit Package.resolved.');
  process.exit(1);
}
console.log(`[spm-check] OK: ${pins.length} pins cover all ${new Set(reqs.map((r) => r.id)).size} direct package requirements`);
