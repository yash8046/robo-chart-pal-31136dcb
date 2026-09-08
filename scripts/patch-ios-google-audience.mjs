/**
 * @capacitor-firebase/authentication currently initializes GoogleSignIn on iOS
 * with the iOS client ID as both clientID and serverClientID. That makes the ID
 * token's audience the iOS client, while the existing backend accepts the web
 * OAuth client already used by Android. Keep the iOS client for the callback,
 * but request the web client as the server audience.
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
//    server audience the backend accepts.
const oldConfig = 'let config = GIDConfiguration(clientID: clientId, serverClientID: clientId)';
const newConfig = `let config = GIDConfiguration(clientID: clientId, serverClientID: "${webClientId}")`;
if (!source.includes(newConfig)) {
  if (!source.includes(oldConfig)) fail('GoogleAuthProviderHandler.swift changed upstream; refusing to apply an unsafe patch.');
  source = source.replace(oldConfig, newConfig);
}

// 2) Nonce: the backend rejects a token whose nonce claim has no matching raw
//    nonce ("Passed nonce and nonce in id_token should either both exist or
//    not"). Always request an explicit nonce and hand the raw value back to JS
//    so both sides always agree.
const oldScopes = 'let scopes = call.getArray("scopes", String.self) ?? []';
const newScopes = `${oldScopes}\n        let rawNonce = UUID().uuidString`;
if (!source.includes('let rawNonce = UUID().uuidString')) {
  if (!source.includes(oldScopes)) fail('Could not locate the scopes declaration in GoogleAuthProviderHandler.swift.');
  source = source.replace(oldScopes, newScopes);

  const oldCall = 'GIDSignIn.sharedInstance.signIn(withPresenting: controller, hint: nil, additionalScopes: scopes) {';
  if (!source.includes(oldCall)) fail('Could not locate the GIDSignIn call in GoogleAuthProviderHandler.swift.');
  source = source.replace(
    oldCall,
    'GIDSignIn.sharedInstance.signIn(withPresenting: controller, hint: nil, additionalScopes: scopes, nonce: rawNonce) {',
  );

  if (!source.includes('idToken: idToken, nonce: nil')) fail('Could not locate the nonce handoff in GoogleAuthProviderHandler.swift.');
  source = source.split('idToken: idToken, nonce: nil').join('idToken: idToken, nonce: rawNonce');
}

if (source === before) {
  console.log('[patch-ios-google-audience] iOS Google audience and nonce are already configured.');
} else {
  writeFileSync(handlerPath, source);
  console.log('[patch-ios-google-audience] Configured the web client audience and an explicit ID-token nonce for iOS.');
}
