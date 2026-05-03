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
 * Capacitor plugin with STRICT separation between Credential Manager and
 * legacy GoogleSignInClient. Device support is checked ONCE up front —
 * unsupported devices NEVER touch Credential Manager APIs.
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

    // ─── Entry point ─────────────────────────────────────────────────────

    @PluginMethod
    public void signIn(PluginCall call) {
        boolean supported = isCredentialManagerSupported();
        Log.d(TAG, "signIn — credentialManagerSupported=" + supported
                + "  SDK=" + Build.VERSION.SDK_INT);

        if (supported) {
            Log.d(TAG, "FLOW A → Credential Manager");
            useCredentialManager(call);
        } else {
            Log.d(TAG, "FLOW B → Legacy GoogleSignInClient");
            useLegacyGoogleSignIn(call);
        }
    }

    // ─── Device support check (strict, cached) ──────────────────────────

    private boolean isCredentialManagerSupported() {
        if (credentialManagerSupported != null) {
            return credentialManagerSupported;
        }

        // Hard gate: Credential Manager requires Android 9+ (API 28) and
        // a recent-enough Google Play Services. On older devices or devices
        // without GMS the create() call itself can throw.
        if (Build.VERSION.SDK_INT < 28) {
            Log.d(TAG, "Device check: SDK " + Build.VERSION.SDK_INT + " < 28 → NOT supported");
            credentialManagerSupported = false;
            return false;
        }

        // Check Google Play Services version — Credential Manager needs >= 23.x
        Activity activity = getActivity();
        GoogleApiAvailability apiAvail = GoogleApiAvailability.getInstance();
        int gpsStatus = apiAvail.isGooglePlayServicesAvailable(activity);
        if (gpsStatus != ConnectionResult.SUCCESS) {
            Log.d(TAG, "Device check: Play Services unavailable (status=" + gpsStatus + ") → NOT supported");
            credentialManagerSupported = false;
            return false;
        }

        // Safe probe: try to instantiate CredentialManager
        try {
            CredentialManager.create(activity);
            Log.d(TAG, "Device check: CredentialManager.create() OK → supported");
            credentialManagerSupported = true;
        } catch (Exception e) {
            Log.w(TAG, "Device check: CredentialManager.create() threw " + e.getMessage() + " → NOT supported");
            credentialManagerSupported = false;
        }

        return credentialManagerSupported;
    }

    // ═══════════════════════════════════════════════════════════════════
    // FLOW A — Credential Manager (modern devices only)
    // ═══════════════════════════════════════════════════════════════════

    private void useCredentialManager(PluginCall call) {
        try {
            Activity activity = getActivity();
            CredentialManager credentialManager = CredentialManager.create(activity);

            GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(WEB_CLIENT_ID)
                    .setAutoSelectEnabled(false)
                    .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build();

            credentialManager.getCredentialAsync(
                    activity,
                    request,
                    null,
                    Executors.newSingleThreadExecutor(),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse response) {
                            handleCredentialManagerResult(response, call);
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            Log.w(TAG, "Credential Manager error: " + e.getClass().getSimpleName()
                                    + " — " + e.getMessage());

                            if (e instanceof GetCredentialCancellationException) {
                                // User dismissed Credential Manager — show legacy account picker instead
                                Log.d(TAG, "Credential Manager cancelled → falling through to legacy picker");
                                useLegacyGoogleSignIn(call);
                                return;
                            }

                            // Mark as unsupported so future calls go straight to legacy
                            Log.d(TAG, "FLOW A failed at runtime → switching to FLOW B and retrying");
                            credentialManagerSupported = false;
                            useLegacyGoogleSignIn(call);
                        }
                    }
            );
        } catch (Exception e) {
            Log.w(TAG, "Credential Manager init error: " + e.getMessage());
            // Permanent switch to legacy
            credentialManagerSupported = false;
            useLegacyGoogleSignIn(call);
        }
    }

    private void handleCredentialManagerResult(GetCredentialResponse response, PluginCall call) {
        try {
            Credential credential = response.getCredential();
            if (credential.getType().equals(GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)) {
                GoogleIdTokenCredential googleCred =
                        GoogleIdTokenCredential.createFrom(credential.getData());
                String idToken = googleCred.getIdToken();
                Log.d(TAG, "Credential Manager → success");
                JSObject result = new JSObject();
                result.put("idToken", idToken);
                result.put("method", "credential_manager");
                call.resolve(result);
            } else {
                Log.w(TAG, "Unexpected credential type: " + credential.getType());
                credentialManagerSupported = false;
                useLegacyGoogleSignIn(call);
            }
        } catch (Exception e) {
            Log.w(TAG, "Credential Manager parse error: " + e.getMessage());
            credentialManagerSupported = false;
            useLegacyGoogleSignIn(call);
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // FLOW B — Legacy GoogleSignInClient (older/unsupported devices)
    // ═══════════════════════════════════════════════════════════════════

    private void useLegacyGoogleSignIn(PluginCall call) {
        Activity activity = getActivity();

        GoogleApiAvailability apiAvail = GoogleApiAvailability.getInstance();
        int status = apiAvail.isGooglePlayServicesAvailable(activity);
        if (status != ConnectionResult.SUCCESS) {
            Log.e(TAG, "Play Services unavailable (status=" + status + ") — cannot sign in");
            call.reject("PLAY_SERVICES_UNAVAILABLE", "PLAY_SERVICES_UNAVAILABLE");
            return;
        }

        Log.d(TAG, "Legacy GoogleSignInClient → starting");

        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(WEB_CLIENT_ID)
                .requestEmail()
                .build();

        GoogleSignInClient client = GoogleSignIn.getClient(activity, gso);

        // Sign out first so account picker always shows
        client.signOut().addOnCompleteListener(task -> {
            Intent signInIntent = client.getSignInIntent();
            startActivityForResult(call, signInIntent, "handleLegacySignInResult");
        });
    }

    @ActivityCallback
    private void handleLegacySignInResult(PluginCall call, ActivityResult activityResult) {
        if (call == null) return;

        try {
            Task<GoogleSignInAccount> task =
                    GoogleSignIn.getSignedInAccountFromIntent(activityResult.getData());
            GoogleSignInAccount account = task.getResult(ApiException.class);

            String idToken = account.getIdToken();
            if (idToken == null || idToken.isEmpty()) {
                call.reject("No ID token returned from legacy Google Sign-In");
                return;
            }

            Log.d(TAG, "Legacy GoogleSignIn → success");
            JSObject result = new JSObject();
            result.put("idToken", idToken);
            result.put("method", "legacy_google_sign_in");
            call.resolve(result);
        } catch (ApiException e) {
            Log.e(TAG, "Legacy GoogleSignIn failed: statusCode=" + e.getStatusCode(), e);
            if (e.getStatusCode() == 12501) {
                call.reject("Sign-in cancelled", "CANCELLED");
            } else {
                call.reject("Google Sign-In failed. Please try again.");
            }
        }
    }
}
