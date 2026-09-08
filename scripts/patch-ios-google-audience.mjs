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

const original = readFileSync(handlerPath, 'utf8');
const oldLine = 'let config = GIDConfiguration(clientID: clientId, serverClientID: clientId)';
const newLine = `let config = GIDConfiguration(clientID: clientId, serverClientID: "${webClientId}")`;

if (original.includes(newLine)) {
  console.log('[patch-ios-google-audience] iOS Google token audience is already configured.');
} else if (original.includes(oldLine)) {
  writeFileSync(handlerPath, original.replace(oldLine, newLine));
  console.log('[patch-ios-google-audience] Configured the existing web client as the iOS ID-token audience.');
} else {
  fail('GoogleAuthProviderHandler.swift changed upstream; refusing to apply an unsafe patch.');
}