package com.algo.insight;

import android.app.Activity;
import android.content.Intent;
import android.util.Log;

import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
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
 * Capacitor plugin that attempts Google Sign-In via Credential Manager first,
 * then falls back to legacy GoogleSignInClient if the device doesn't support it.
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    private static final String TAG = "GoogleAuthPlugin";

    // Web client ID from Firebase / Google Cloud console
    private static final String WEB_CLIENT_ID =
            "824601819203-tjv0qh87k7np2s1ad93kgddgn6co8smp.apps.googleusercontent.com";

    @PluginMethod
    public void signIn(PluginCall call) {
        Log.d(TAG, "signIn called — trying Credential Manager first");
        tryCredentialManager(call);
    }

    // ─── Credential Manager (modern, Android 14+) ────────────────────────

    private void tryCredentialManager(PluginCall call) {
        try {
            Activity activity = getActivity();
            CredentialManager credentialManager = CredentialManager.create(activity);

            GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)   // show ALL accounts
                    .setServerClientId(WEB_CLIENT_ID)
                    .setAutoSelectEnabled(false)            // always show picker
                    .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build();

            credentialManager.getCredentialAsync(
                    activity,
                    request,
                    null, // CancellationSignal
                    Executors.newSingleThreadExecutor(),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse response) {
                            handleCredentialManagerResult(response, call);
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            Log.w(TAG, "Credential Manager failed: " + e.getClass().getSimpleName()
                                    + " — " + e.getMessage());
                            // User cancelled — don't fall back, just reject
                            if (e instanceof GetCredentialCancellationException) {
                                Log.d(TAG, "User cancelled Credential Manager picker");
                                call.reject("Sign-in cancelled", "CANCELLED");
                                return;
                            }
                            // Actual error — fall back to legacy
                            tryLegacyGoogleSignIn(call);
                        }
                    }
            );
        } catch (Exception e) {
            Log.w(TAG, "Credential Manager init error: " + e.getMessage());
            tryLegacyGoogleSignIn(call);
        }
    }

    private void handleCredentialManagerResult(GetCredentialResponse response, PluginCall call) {
        try {
            Credential credential = response.getCredential();
            if (credential.getType().equals(GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)) {
                GoogleIdTokenCredential googleCred =
                        GoogleIdTokenCredential.createFrom(credential.getData());
                String idToken = googleCred.getIdToken();
                Log.d(TAG, "Credential Manager success");
                JSObject result = new JSObject();
                result.put("idToken", idToken);
                result.put("method", "credential_manager");
                call.resolve(result);
            } else {
                Log.w(TAG, "Unexpected credential type: " + credential.getType());
                tryLegacyGoogleSignIn(call);
            }
        } catch (Exception e) {
            Log.w(TAG, "Credential Manager parse error: " + e.getMessage());
            tryLegacyGoogleSignIn(call);
        }
    }

    // ─── Legacy GoogleSignInClient (fallback for older devices) ──────────

    private void tryLegacyGoogleSignIn(PluginCall call) {
        Activity activity = getActivity();

        // Check Google Play Services availability
        GoogleApiAvailability apiAvail = GoogleApiAvailability.getInstance();
        int status = apiAvail.isGooglePlayServicesAvailable(activity);
        if (status != ConnectionResult.SUCCESS) {
            Log.e(TAG, "Google Play Services not available, status=" + status);
            if (apiAvail.isUserResolvableError(status)) {
                // This shows the "Update Google Play Services" dialog
                apiAvail.getErrorDialog(activity, status, 9001).show();
            }
            call.reject("Google Play Services unavailable. Please update Google Play Services to continue.");
            return;
        }

        Log.d(TAG, "Falling back to legacy GoogleSignInClient");

        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(WEB_CLIENT_ID)
                .requestEmail()
                .build();

        GoogleSignInClient client = GoogleSignIn.getClient(activity, gso);

        // Sign out first so the account picker always shows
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

            Log.d(TAG, "Legacy GoogleSignIn success");
            JSObject result = new JSObject();
            result.put("idToken", idToken);
            result.put("method", "legacy_google_sign_in");
            call.resolve(result);
        } catch (ApiException e) {
            Log.e(TAG, "Legacy GoogleSignIn failed: statusCode=" + e.getStatusCode(), e);
            if (e.getStatusCode() == 12501) {
                // User cancelled — don't show error
                call.reject("Sign-in cancelled", "CANCELLED");
            } else {
                call.reject("Google Sign-In failed. Please try again.");
            }
        }
    }
}
