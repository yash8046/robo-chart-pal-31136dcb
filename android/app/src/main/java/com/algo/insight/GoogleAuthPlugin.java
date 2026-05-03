package com.algo.insight;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.Credential;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;

import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.util.concurrent.Executors;

/**
 * Robust Capacitor Google Auth plugin with automatic Credential Manager → Legacy fallback.
 *
 * Cascade logic:
 *   1. Check device compatibility (SDK ≥28, Play Services OK, CM instantiable)
 *   2. If supported → try Credential Manager
 *      - On success → return idToken
 *      - On user cancel → silently show Legacy picker (no error to user)
 *      - On NoCredentialException (no accounts) → silently show Legacy picker
 *      - On any other error → permanently mark CM unsupported, show Legacy picker
 *   3. If not supported or CM failed → Legacy GoogleSignInClient
 *      - On success → return idToken
 *      - On user cancel (statusCode 12501) → return CANCELLED
 *      - On network error (statusCode 7) → return NETWORK_ERROR
 *      - On no accounts (statusCode 5) → return NO_ACCOUNTS
 *      - On other error → return generic error
 *
 * The user NEVER sees "device not supported" — every failure silently cascades.
 * Only genuine user cancellation or unrecoverable errors (no Play Services) are reported.
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    private static final String TAG = "GoogleAuthPlugin";

    private static final String WEB_CLIENT_ID =
            "824601819203-tjv0qh87k7np2s1ad93kgddgn6co8smp.apps.googleusercontent.com";

    /**
     * Cached result of the one-time support probe so we never re-check.
     * null = not yet checked, true = supported, false = not supported.
     */
    private static Boolean credentialManagerSupported = null;

    // Track whether we already fell through from CM for this call,
    // so we know a legacy cancel is a true user cancel.
    private boolean fellThroughFromCM = false;

    // ─── Entry point ─────────────────────────────────────────────────────

    @PluginMethod
    public void signIn(PluginCall call) {
        fellThroughFromCM = false;
        boolean supported = isCredentialManagerSupported();
        Log.d(TAG, "signIn — credentialManagerSupported=" + supported
                + "  SDK=" + Build.VERSION.SDK_INT
                + "  minSdk=24  targetSdk=35");

        if (supported) {
            Log.d(TAG, "FLOW A → Credential Manager");
            signInWithCredentialManager(call);
        } else {
            Log.d(TAG, "FLOW B → Legacy GoogleSignInClient (CM not supported)");
            signInWithLegacyGoogle(call);
        }
    }

    // ─── Device support check (strict, cached, never crashes) ───────────

    private boolean isCredentialManagerSupported() {
        if (credentialManagerSupported != null) {
            return credentialManagerSupported;
        }

        // Hard gate: Credential Manager requires Android 9+ (API 28)
        if (Build.VERSION.SDK_INT < 28) {
            Log.d(TAG, "Device check: SDK " + Build.VERSION.SDK_INT + " < 28 → NOT supported");
            credentialManagerSupported = false;
            return false;
        }

        // Check Google Play Services availability
        Activity activity = getActivity();
        if (activity == null) {
            Log.w(TAG, "Device check: Activity null → NOT supported");
            credentialManagerSupported = false;
            return false;
        }

        GoogleApiAvailability apiAvail = GoogleApiAvailability.getInstance();
        int gpsStatus = apiAvail.isGooglePlayServicesAvailable(activity);
        if (gpsStatus != ConnectionResult.SUCCESS) {
            Log.d(TAG, "Device check: Play Services unavailable (status=" + gpsStatus + ") → NOT supported");
            credentialManagerSupported = false;
            return false;
        }

        // Safe probe: try to instantiate CredentialManager without crashing
        try {
            CredentialManager.create(activity);
            Log.d(TAG, "Device check: CredentialManager.create() OK → supported");
            credentialManagerSupported = true;
        } catch (Exception e) {
            Log.w(TAG, "Device check: CredentialManager.create() threw → NOT supported: " + e.getMessage());
            credentialManagerSupported = false;
        } catch (Error e) {
            // Catch NoClassDefFoundError etc. on very old devices
            Log.w(TAG, "Device check: CredentialManager class error → NOT supported: " + e.getMessage());
            credentialManagerSupported = false;
        }

        return credentialManagerSupported;
    }

    // ═══════════════════════════════════════════════════════════════════
    // FLOW A — Credential Manager (modern devices, API 28+)
    // ═══════════════════════════════════════════════════════════════════

    private void signInWithCredentialManager(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            Log.w(TAG, "CM: Activity null → fallback to legacy");
            credentialManagerSupported = false;
            signInWithLegacyGoogle(call);
            return;
        }

        try {
            CredentialManager credentialManager = CredentialManager.create(activity);

            GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)  // Show ALL accounts, not just previously authorized
                    .setServerClientId(WEB_CLIENT_ID)
                    .setAutoSelectEnabled(false)           // Always show picker, don't auto-select
                    .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build();

            Log.d(TAG, "CM: Launching getCredentialAsync...");

            credentialManager.getCredentialAsync(
                    activity,
                    request,
                    null,  // CancellationSignal — null means no programmatic cancel
                    Executors.newSingleThreadExecutor(),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse response) {
                            handleCredentialManagerSuccess(response, call);
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            handleCredentialManagerError(e, call);
                        }
                    }
            );
        } catch (UnsupportedOperationException e) {
            // Device claims support but the operation isn't actually available
            Log.w(TAG, "CM: UnsupportedOperationException → permanent fallback: " + e.getMessage());
            credentialManagerSupported = false;
            signInWithLegacyGoogle(call);
        } catch (Exception e) {
            Log.w(TAG, "CM: Init exception → permanent fallback: " + e.getMessage());
            credentialManagerSupported = false;
            signInWithLegacyGoogle(call);
        } catch (Error e) {
            // NoClassDefFoundError, LinkageError etc.
            Log.w(TAG, "CM: Init error → permanent fallback: " + e.getMessage());
            credentialManagerSupported = false;
            signInWithLegacyGoogle(call);
        }
    }

    private void handleCredentialManagerSuccess(GetCredentialResponse response, PluginCall call) {
        try {
            Credential credential = response.getCredential();

            if (credential.getType().equals(GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)) {
                GoogleIdTokenCredential googleCred =
                        GoogleIdTokenCredential.createFrom(credential.getData());
                String idToken = googleCred.getIdToken();

                if (idToken == null || idToken.isEmpty()) {
                    Log.w(TAG, "CM: Success but empty idToken → fallback to legacy");
                    credentialManagerSupported = false;
                    signInWithLegacyGoogle(call);
                    return;
                }

                Log.d(TAG, "CM: ✅ Success — got idToken");
                JSObject result = new JSObject();
                result.put("idToken", idToken);
                result.put("method", "credential_manager");
                call.resolve(result);
            } else {
                Log.w(TAG, "CM: Unexpected credential type: " + credential.getType() + " → fallback");
                credentialManagerSupported = false;
                signInWithLegacyGoogle(call);
            }
        } catch (Exception e) {
            Log.w(TAG, "CM: Parse error → fallback: " + e.getMessage());
            credentialManagerSupported = false;
            signInWithLegacyGoogle(call);
        }
    }

    private void handleCredentialManagerError(GetCredentialException e, PluginCall call) {
        String errorType = e.getClass().getSimpleName();
        String errorMsg = e.getMessage() != null ? e.getMessage() : "unknown";
        Log.w(TAG, "CM: Error [" + errorType + "]: " + errorMsg);

        if (e instanceof GetCredentialCancellationException) {
            // ┌─────────────────────────────────────────────────────────┐
            // │ User dismissed the Credential Manager bottom sheet.    │
            // │ Instead of reporting cancel, show legacy picker.       │
            // │ This gives older-phone users a familiar experience.    │
            // └─────────────────────────────────────────────────────────┘
            Log.d(TAG, "CM: User cancelled → showing legacy account picker instead");
            fellThroughFromCM = true;
            signInWithLegacyGoogle(call);
            return;
        }

        if (e instanceof NoCredentialException) {
            // ┌─────────────────────────────────────────────────────────┐
            // │ No Google accounts on device, or no credentials match. │
            // │ Legacy picker may still work (shows "Add account").    │
            // └─────────────────────────────────────────────────────────┘
            Log.d(TAG, "CM: No credentials available → showing legacy picker (may show Add Account)");
            fellThroughFromCM = true;
            signInWithLegacyGoogle(call);
            return;
        }

        // Any other CM error — network, configuration, unknown:
        // Permanently mark CM as unsupported and use legacy from now on
        String lowerMsg = errorMsg.toLowerCase();
        if (lowerMsg.contains("network") || lowerMsg.contains("timeout") || lowerMsg.contains("connect")) {
            Log.d(TAG, "CM: Network-related error → trying legacy (may also fail)");
        } else {
            Log.d(TAG, "CM: Non-recoverable error → permanently switching to legacy");
            credentialManagerSupported = false;
        }

        fellThroughFromCM = true;
        signInWithLegacyGoogle(call);
    }

    // ═══════════════════════════════════════════════════════════════════
    // FLOW B — Legacy GoogleSignInClient (works on API 21+)
    // ═══════════════════════════════════════════════════════════════════

    private void signInWithLegacyGoogle(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            Log.e(TAG, "Legacy: Activity null — cannot sign in");
            call.reject("Sign-in unavailable", "NO_ACTIVITY");
            return;
        }

        // Check Play Services — required for legacy flow too
        GoogleApiAvailability apiAvail = GoogleApiAvailability.getInstance();
        int status = apiAvail.isGooglePlayServicesAvailable(activity);
        if (status != ConnectionResult.SUCCESS) {
            Log.e(TAG, "Legacy: Play Services unavailable (status=" + status + ")");
            // Try to let Google prompt the user to update Play Services
            if (apiAvail.isUserResolvableError(status)) {
                Log.d(TAG, "Legacy: Showing Play Services update dialog");
                apiAvail.getErrorDialog(activity, status, 9000);
            }
            call.reject("Google Play Services unavailable. Please update Google Play Services.",
                    "PLAY_SERVICES_UNAVAILABLE");
            return;
        }

        Log.d(TAG, "Legacy: Starting GoogleSignInClient flow"
                + (fellThroughFromCM ? " (fallback from CM)" : " (direct)"));

        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(WEB_CLIENT_ID)
                .requestEmail()
                .build();

        GoogleSignInClient client = GoogleSignIn.getClient(activity, gso);

        // Sign out first so account picker always shows
        client.signOut().addOnCompleteListener(task -> {
            try {
                Intent signInIntent = client.getSignInIntent();
                startActivityForResult(call, signInIntent, "handleLegacySignInResult");
            } catch (Exception e) {
                Log.e(TAG, "Legacy: Failed to start sign-in intent: " + e.getMessage());
                call.reject("Google Sign-In failed to start. Please try again.");
            }
        });
    }

    @ActivityCallback
    private void handleLegacySignInResult(PluginCall call, ActivityResult activityResult) {
        if (call == null) {
            Log.w(TAG, "Legacy: PluginCall is null in callback — ignoring");
            return;
        }

        if (activityResult.getData() == null) {
            Log.w(TAG, "Legacy: ActivityResult data is null — user likely backed out");
            call.reject("Sign-in cancelled", "CANCELLED");
            return;
        }

        try {
            Task<GoogleSignInAccount> task =
                    GoogleSignIn.getSignedInAccountFromIntent(activityResult.getData());
            GoogleSignInAccount account = task.getResult(ApiException.class);

            String idToken = account.getIdToken();
            if (idToken == null || idToken.isEmpty()) {
                Log.e(TAG, "Legacy: Success but no idToken — misconfigured OAuth client?");
                call.reject("Google Sign-In succeeded but no token was returned. Please try again.");
                return;
            }

            Log.d(TAG, "Legacy: ✅ Success — got idToken"
                    + (fellThroughFromCM ? " (after CM fallback)" : ""));
            JSObject result = new JSObject();
            result.put("idToken", idToken);
            result.put("method", fellThroughFromCM ? "legacy_after_cm_fallback" : "legacy_google_sign_in");
            call.resolve(result);

        } catch (ApiException e) {
            int statusCode = e.getStatusCode();
            Log.e(TAG, "Legacy: ApiException statusCode=" + statusCode + " message=" + e.getMessage());

            switch (statusCode) {
                case 12501:
                    // User pressed back / cancelled the account picker
                    Log.d(TAG, "Legacy: User cancelled (12501)");
                    call.reject("Sign-in cancelled", "CANCELLED");
                    break;

                case 7:
                    // Network error
                    Log.d(TAG, "Legacy: Network error (7)");
                    call.reject("Network error. Please check your connection and try again.",
                            "NETWORK_ERROR");
                    break;

                case 5:
                    // INVALID_ACCOUNT — no valid accounts on device
                    Log.d(TAG, "Legacy: No valid Google account on device (5)");
                    call.reject("No Google account found on this device. Please add a Google account in Settings.",
                            "NO_ACCOUNTS");
                    break;

                case 10:
                    // DEVELOPER_ERROR — SHA1/package mismatch
                    Log.e(TAG, "Legacy: Developer error (10) — check SHA1 fingerprint and package name");
                    call.reject("Google Sign-In configuration error. Please contact support.");
                    break;

                case 12500:
                    // SIGN_IN_FAILED — generic failure
                    Log.e(TAG, "Legacy: Sign-in failed (12500)");
                    call.reject("Google Sign-In failed. Please try again.");
                    break;

                default:
                    Log.e(TAG, "Legacy: Unhandled statusCode=" + statusCode);
                    call.reject("Google Sign-In failed (code " + statusCode + "). Please try again.");
                    break;
            }
        } catch (Exception e) {
            Log.e(TAG, "Legacy: Unexpected exception: " + e.getMessage(), e);
            call.reject("Google Sign-In failed unexpectedly. Please try again.");
        }
    }
}
