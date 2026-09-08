/**
 * @capacitor-firebase/authentication initializes GoogleSignIn on iOS with the
 * iOS client ID as both clientID and serverClientID. Keep the iOS client for
 * the native callback, but request the existing web client (the one Android
 * already uses) as the server audience so the backend sees a familiar client.
 *
 * GoogleSignIn-iOS 9 accepts a custom nonce but forwards that value unchanged
 * into the OIDC authorization request. Supabase expects the original raw nonce
 * and hashes it before comparing it with the ID-token `nonce` claim. Therefore
 * this patch owns one nonce pair for the whole iOS request:
 *   raw nonce -> SHA-256 hex -> Google -> ID-token claim
 *   raw nonce --------------------------> Supabase
 * The raw value is returned to JavaScript with the credential. It is never
 * regenerated after Google returns and is never passed to Google unhashed.
 * Apple Sign-In and Android are untouched.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const handlerPath = resolve(root, 'node_modules/@capacitor-firebase/authentication/ios/Plugin/Handlers/GoogleAuthProviderHandler.swift');
const googleServicesPath = resolve(root, 'android/app/google-services.json');

function fail(message) {
  console.error(`[patch-ios-google-audience] ${message}`);
  process.exit(1);
}

if (!existsSync(handlerPath)) fail('Firebase Authentication iOS handler is missing. Run npm install first.');
if (!existsSync(googleServicesPath)) fail('android/app/google-services.json is missing; cannot resolve the existing web OAuth audience.');

const googleServices = JSON.parse(readFileSync(googleServicesPath, 'utf8'));
const oauthClients = googleServices.client?.flatMap((client) => client.oauth_client ?? []) ?? [];
const webClientId = oauthClients.find((client) => client.client_type === 3)?.client_id;
if (!webClientId?.endsWith('.apps.googleusercontent.com')) {
  fail('No valid web OAuth client (client_type 3) was found in google-services.json.');
}

let source = readFileSync(handlerPath, 'utf8');
const before = source;

// 1) Audience: keep the iOS client for the callback, use the web client as the
//    server audience.
const oldConfig = 'let config = GIDConfiguration(clientID: clientId, serverClientID: clientId)';
const newConfig = `let config = GIDConfiguration(clientID: clientId, serverClientID: "${webClientId}")`;
if (!source.includes(newConfig)) {
  if (!source.includes(oldConfig)) fail('GoogleAuthProviderHandler.swift changed upstream; refusing to apply an unsafe patch.');
  source = source.replace(oldConfig, newConfig);
}

// 2) Add the hashing primitive used for the custom OIDC nonce.
if (!source.includes('import CryptoKit')) {
  source = source.replace('import Foundation\n', 'import Foundation\nimport CryptoKit\n');
}

// 3) Generate exactly one raw nonce before starting the interactive request,
//    hash it once for Google, and preserve the raw value for Supabase.
const scopesLine = '        let scopes = call.getArray("scopes", String.self) ?? []';
const nonceSetup = `${scopesLine}
        let rawNonce = UUID().uuidString.replacingOccurrences(of: "-", with: "")
        let nonceDigest = SHA256.hash(data: Data(rawNonce.utf8))
        let hashedNonce = nonceDigest.map { String(format: "%02x", $0) }.joined()`;

// Normalize any older nonce-patch variants before applying the secure pair.
source = source.replace(/\n *let rawNonce = UUID\(\)\.uuidString(?:\.replacingOccurrences\(of: "-", with: ""\))?/g, '');
source = source.replace(/\n *let nonceDigest = SHA256\.hash\(data: Data\(rawNonce\.utf8\)\)/g, '');
source = source.replace(/\n *let hashedNonce = nonceDigest\.map \{ String\(format: "%02x", \$0\) \}\.joined\(\)/g, '');
if (!source.includes('let hashedNonce = nonceDigest.map')) {
  if (!source.includes(scopesLine)) fail('GoogleAuthProviderHandler.swift scopes setup changed upstream; refusing to apply an unsafe nonce patch.');
  source = source.replace(scopesLine, nonceSetup);
}

// The no-nonce overload must not remain: Google receives only SHA-256(raw).
source = source.replace(
  'additionalScopes: scopes) { [unowned self] result, error in',
  'additionalScopes: scopes, nonce: hashedNonce) { [unowned self] result, error in',
);
source = source.replace(
  'additionalScopes: scopes, nonce: rawNonce) { [unowned self] result, error in',
  'additionalScopes: scopes, nonce: hashedNonce) { [unowned self] result, error in',
);

// Return the original raw value alongside the ID token. The JS layer passes
// this exact value to Supabase; it must never receive hashedNonce.
source = source.split('idToken: idToken, nonce: nil').join('idToken: idToken, nonce: rawNonce');
source = source.split('idToken: idToken, nonce: hashedNonce').join('idToken: idToken, nonce: rawNonce');

if (!source.includes('additionalScopes: scopes, nonce: hashedNonce)')) {
  fail('Failed to configure the hashed Google nonce request.');
}
if (!source.includes('idToken: idToken, nonce: rawNonce')) {
  fail('Failed to configure the raw nonce credential return.');
}

if (source === before) {
  console.log('[patch-ios-google-audience] iOS Google audience and raw/hashed nonce pair already configured.');
} else {
  writeFileSync(handlerPath, source);
  console.log('[patch-ios-google-audience] Configured the web client audience and secure iOS raw/hashed nonce pair.');
}
