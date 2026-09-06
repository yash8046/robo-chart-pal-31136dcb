import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');
const googlePlistPath = resolve(projectRoot, 'ios/App/App/GoogleService-Info.plist');
const infoPlistPath = resolve(projectRoot, 'ios/App/App/Info.plist');

function fail(message) {
  console.error(`[ios-google-signin] ${message}`);
  process.exit(1);
}

function plistString(xml, key) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(new RegExp(`<key>\\s*${escapedKey}\\s*</key>\\s*<string>([^<]+)</string>`));
  return match?.[1]?.trim() || '';
}

let googlePlist;
try {
  googlePlist = readFileSync(googlePlistPath, 'utf8');
} catch {
  fail('GoogleService-Info.plist is missing. Add the iOS file for bundle ID com.algo.insight before syncing iOS.');
}

const bundleId = plistString(googlePlist, 'BUNDLE_ID');
const clientId = plistString(googlePlist, 'CLIENT_ID');
const reversedClientId = plistString(googlePlist, 'REVERSED_CLIENT_ID');

if (bundleId !== 'com.algo.insight') {
  fail(`GoogleService-Info.plist belongs to ${bundleId || 'an unknown bundle'}, not com.algo.insight.`);
}
if (!clientId.endsWith('.apps.googleusercontent.com')) {
  fail('GoogleService-Info.plist has no valid iOS CLIENT_ID.');
}
if (!reversedClientId.startsWith('com.googleusercontent.apps.')) {
  fail('GoogleService-Info.plist has no valid REVERSED_CLIENT_ID.');
}

let infoPlist = readFileSync(infoPlistPath, 'utf8');
if (!infoPlist.includes(`<string>${reversedClientId}</string>`)) {
  const urlTypesKey = '<key>CFBundleURLTypes</key>';
  const keyIndex = infoPlist.indexOf(urlTypesKey);
  const outerArrayStartIndex = infoPlist.indexOf('<array>', keyIndex);
  if (keyIndex < 0 || outerArrayStartIndex < 0) {
    fail('Info.plist has no CFBundleURLTypes array to update.');
  }

  const arrayTagPattern = /<\/?array>/g;
  arrayTagPattern.lastIndex = outerArrayStartIndex;
  let depth = 0;
  let arrayEndIndex = -1;
  for (let match = arrayTagPattern.exec(infoPlist); match; match = arrayTagPattern.exec(infoPlist)) {
    if (match[0] === '<array>') {
      depth += 1;
    } else {
      depth -= 1;
      if (depth === 0) {
        arrayEndIndex = match.index;
        break;
      }
    }
  }
  if (arrayEndIndex < 0) {
    fail('Info.plist has an invalid CFBundleURLTypes array.');
  }

  const googleUrlType = `\t\t<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>google-signin</string>\n\t\t\t<key>CFBundleTypeRole</key>\n\t\t\t<string>Editor</string>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>${reversedClientId}</string>\n\t\t\t</array>\n\t\t</dict>\n\t`;
  infoPlist = `${infoPlist.slice(0, arrayEndIndex)}${googleUrlType}${infoPlist.slice(arrayEndIndex)}`;
  writeFileSync(infoPlistPath, infoPlist);
  console.log(`[ios-google-signin] Added callback scheme ${reversedClientId}.`);
} else {
  console.log(`[ios-google-signin] Callback scheme ${reversedClientId} is already configured.`);
}
