/**
 * @capacitor-firebase/authentication initializes GoogleSignIn on iOS with the
 * iOS client ID as both clientID and serverClientID. Keep the iOS client for
 * the native callback, but request the existing web client (the one Android
 * already uses) as the server audience so the backend sees a familiar client.
 *
 * NOTE ON NONCE: we deliberately do NOT inject a nonce here. GoogleSignIn
 * returns `user.idToken`, which the SDK may serve from its refreshed-token
 * cache; refreshed Google ID tokens carry no `nonce` claim. Handing the raw
 * nonce to the backend alongside such a token produces:
 *   "Passed nonce and nonce in id_token should either both exist or not".
 * Google's native SDK flow is a direct in-app exchange (no browser redirect),
 * so the nonce is optional there — leaving it out keeps both sides consistent,
 * which is what the backend validates. Apple Sign-In keeps its raw/hashed
 * nonce pair untouched, and Android keeps its Credential Manager nonce.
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

// 2) Remove any previously injected nonce so the ID token and the nonce we
//    forward to the backend always agree (both absent).
source = source.replace(/\n *let rawNonce = UUID\(\)\.uuidString/g, '');
source = source.replace(
  'additionalScopes: scopes, nonce: rawNonce)',
  'additionalScopes: scopes)',
);
source = source.split('idToken: idToken, nonce: rawNonce').join('idToken: idToken, nonce: nil');

if (source === before) {
  console.log('[patch-ios-google-audience] iOS Google audience already configured; no nonce injected.');
} else {
  writeFileSync(handlerPath, source);
  console.log('[patch-ios-google-audience] Configured the web client audience and removed nonce injection for iOS.');
}
