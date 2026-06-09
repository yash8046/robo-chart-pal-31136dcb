package com.algo.insight;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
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

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.Executor;

@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    private static final String TAG = "GoogleAuthPlugin";

    /**
     * This MUST be the OAuth Web client ID. Android client IDs do not mint the
     * ID token needed by the backend and produce account-picker-success/token-null
     * failures on newer Android / Play Services builds.
     */
    private static final String WEB_CLIENT_ID =
            "824601819203-tjv0qh87k7np2s1ad93kgddgn6co8smp.apps.googleusercontent.com";

    private boolean fellThroughFromCredentialManager = false;
    private String credentialManagerFailure = "";
    private String currentRawNonce = "";

    @PluginMethod
    public void signIn(PluginCall call) {
        fellThroughFromCredentialManager = false;
        credentialManagerFailure = "";

        Activity activity = getActivity();
        if (activity == null) {
            reject(call, "NO_ACTIVITY", "Google Sign-In cannot start because the Android activity is unavailable.", null);
            return;
        }

        logConfig(activity, call);

        int playStatus = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity);
        if (playStatus != ConnectionResult.SUCCESS) {
            if (GoogleApiAvailability.getInstance().isUserResolvableError(playStatus)) {
                try {
                    GoogleApiAvailability.getInstance().getErrorDialog(activity, playStatus, 9000).show();
                } catch (Exception ignored) {}
            }
            reject(call, "PLAY_SERVICES_UNAVAILABLE",
                    "Google Play Services is unavailable or outdated (status " + playStatus + "). Update Google Play Services and try again.", null);
            return;
        }

        if (Build.VERSION.SDK_INT >= 28) {
            Log.d(TAG, "FLOW A: Credential Manager first");
            signInWithCredentialManager(call, false);
        } else {
            credentialManagerFailure = "Credential Manager requires Android 9+; SDK=" + Build.VERSION.SDK_INT;
            Log.d(TAG, "FLOW B: Legacy Google Sign-In because " + credentialManagerFailure);
            signInWithLegacyGoogle(call);
        }
    }

    private void signInWithCredentialManager(PluginCall call, boolean authorizedAccountsOnly) {
        Activity activity = getActivity();
        if (activity == null) {
            credentialManagerFailure = "Activity became null before Credential Manager request.";
            signInWithLegacyGoogle(call);
            return;
        }

        try {
            String rawNonce = generateNonce();
            String hashedNonce = sha256Hex(rawNonce);
            currentRawNonce = rawNonce;
            CredentialManager credentialManager = CredentialManager.create(activity);
            GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                    .setServerClientId(WEB_CLIENT_ID)
                    .setFilterByAuthorizedAccounts(authorizedAccountsOnly)
                    .setAutoSelectEnabled(false)
                    .setNonce(hashedNonce)
                    .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build();

            Log.d(TAG, "CM request: filterAuthorized=" + authorizedAccountsOnly
                    + ", hashedNonceLength=" + hashedNonce.length()
                    + ", clientId=" + mask(WEB_CLIENT_ID));

            Executor mainExecutor = activity.getMainExecutor();
            credentialManager.getCredentialAsync(
                    activity,
                    request,
                    null,
                    mainExecutor,
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse response) {
                            handleCredentialManagerSuccess(response, call);
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            handleCredentialManagerError(e, call, authorizedAccountsOnly);
                        }
                    }
            );
        } catch (Throwable t) {
            credentialManagerFailure = "Credential Manager init/request failed: " + diagnostic(t);
            Log.w(TAG, credentialManagerFailure, t);
            fellThroughFromCredentialManager = true;
            signInWithLegacyGoogle(call);
        }
    }

    private void handleCredentialManagerSuccess(GetCredentialResponse response, PluginCall call) {
        try {
            Credential credential = response.getCredential();
            String type = credential != null ? credential.getType() : "null";
            Log.d(TAG, "CM response: credentialType=" + type);

            if (credential == null) {
                credentialManagerFailure = "Credential Manager returned a null credential.";
                fellThroughFromCredentialManager = true;
                signInWithLegacyGoogle(call);
                return;
            }

            if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(type)) {
                credentialManagerFailure = "Credential Manager returned unsupported credential type: " + type;
                fellThroughFromCredentialManager = true;
                signInWithLegacyGoogle(call);
                return;
            }

            GoogleIdTokenCredential googleCredential = GoogleIdTokenCredential.createFrom(credential.getData());
            String idToken = googleCredential.getIdToken();
            String email = googleCredential.getId();
            Log.d(TAG, "CM Google credential: email=" + safe(email) + ", tokenPresent=" + hasText(idToken)
                    + ", tokenLength=" + (idToken == null ? 0 : idToken.length()));

            if (!hasText(idToken)) {
                credentialManagerFailure = "Credential Manager selected an account but returned no ID token. This usually means the Web OAuth client ID, package name, or SHA fingerprints are misconfigured.";
                fellThroughFromCredentialManager = true;
                signInWithLegacyGoogle(call);
                return;
            }

            resolveSuccess(call, "credential_manager", idToken, email, null);
        } catch (Throwable t) {
            credentialManagerFailure = "Credential Manager response parsing failed: " + diagnostic(t);
            Log.w(TAG, credentialManagerFailure, t);
            fellThroughFromCredentialManager = true;
            signInWithLegacyGoogle(call);
        }
    }

    private void handleCredentialManagerError(GetCredentialException e, PluginCall call, boolean authorizedAccountsOnly) {
        String type = e.getClass().getSimpleName();
        String message = e.getMessage() != null ? e.getMessage() : "";
        credentialManagerFailure = "Credential Manager error " + type + ": " + message;
        Log.w(TAG, credentialManagerFailure, e);

        if (e instanceof GetCredentialCancellationException) {
            reject(call, "CANCELLED", "Sign-in cancelled", e);
            return;
        }

        if (e instanceof NoCredentialException && authorizedAccountsOnly) {
            Log.d(TAG, "CM had no authorized account; retrying with all Google accounts.");
            signInWithCredentialManager(call, false);
            return;
        }

        fellThroughFromCredentialManager = true;
        signInWithLegacyGoogle(call);
    }

    private void signInWithLegacyGoogle(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            reject(call, "NO_ACTIVITY", "Legacy Google Sign-In cannot start because the Android activity is unavailable.", null);
            return;
        }

        Log.d(TAG, "Legacy request: clientId=" + mask(WEB_CLIENT_ID)
                + ", requestEmail=true, requestProfile=true, requestIdToken=true, requestServerAuthCode=false"
                + ", afterCredentialManager=" + fellThroughFromCredentialManager
                + ", cmFailure=" + safe(credentialManagerFailure));

        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestEmail()
                .requestProfile()
                .requestIdToken(WEB_CLIENT_ID)
                .build();

        GoogleSignInClient client = GoogleSignIn.getClient(activity, gso);
        client.signOut().addOnCompleteListener(task -> {
            try {
                Intent signInIntent = client.getSignInIntent();
                startActivityForResult(call, signInIntent, "handleLegacySignInResult");
            } catch (Throwable t) {
                reject(call, "LEGACY_START_FAILED", "Legacy Google Sign-In failed to start: " + diagnostic(t), t);
            }
        });
    }

    @ActivityCallback
    private void handleLegacySignInResult(PluginCall call, ActivityResult activityResult) {
        if (call == null) {
            Log.w(TAG, "Legacy callback lost PluginCall; activity result cannot be delivered.");
            return;
        }

        Intent data = activityResult.getData();
        Log.d(TAG, "Legacy result: resultCode=" + activityResult.getResultCode()
                + ", hasData=" + (data != null)
                + ", afterCredentialManager=" + fellThroughFromCredentialManager);

        if (data == null) {
            reject(call, "CANCELLED", "Sign-in cancelled before Google returned account data.", null);
            return;
        }

        try {
            Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(data);
            GoogleSignInAccount account = task.getResult(ApiException.class);

            String email = account.getEmail();
            String idToken = account.getIdToken();
            String serverAuthCode = account.getServerAuthCode();
            Log.d(TAG, "Legacy account: email=" + safe(email)
                    + ", id=" + safe(account.getId())
                    + ", tokenPresent=" + hasText(idToken)
                    + ", tokenLength=" + (idToken == null ? 0 : idToken.length())
                    + ", serverAuthCodePresent=" + hasText(serverAuthCode)
                    + ", displayNamePresent=" + hasText(account.getDisplayName()));

            if (!hasText(idToken)) {
                reject(call, "GOOGLE_TOKEN_MISSING",
                        "Google account was selected, but no ID token was returned. Check that the Web OAuth client ID is used and that package com.algo.insight has matching SHA-1 and SHA-256 fingerprints in Firebase/Google Cloud.", null);
                return;
            }

            resolveSuccess(call,
                    fellThroughFromCredentialManager ? "legacy_after_credential_manager" : "legacy_google_sign_in",
                    idToken,
                    email,
                    null);
        } catch (ApiException e) {
            int statusCode = e.getStatusCode();
            Log.e(TAG, "Legacy ApiException: statusCode=" + statusCode
                    + ", status=" + e.getStatus()
                    + ", message=" + e.getMessage()
                    + ", cmFailure=" + safe(credentialManagerFailure), e);
            rejectLegacyApiException(call, e);
        } catch (Throwable t) {
            reject(call, "LEGACY_UNEXPECTED_ERROR", "Legacy Google Sign-In failed unexpectedly: " + diagnostic(t), t);
        }
    }

    private void rejectLegacyApiException(PluginCall call, ApiException e) {
        int statusCode = e.getStatusCode();
        switch (statusCode) {
            case 12501:
                reject(call, "CANCELLED", "Sign-in cancelled", e);
                break;
            case 7:
                reject(call, "NETWORK_ERROR", "Google Sign-In network error. Check the connection and try again.", e);
                break;
            case 5:
                reject(call, "NO_GOOGLE_ACCOUNT", "No valid Google account is available on this device. Add or re-sync a Google account in Android Settings.", e);
                break;
            case 10:
                reject(call, "OAUTH_CONFIGURATION_MISMATCH",
                        "Google Sign-In developer error 10. The package name, SHA-1/SHA-256 fingerprints, or OAuth client configuration do not match this APK.", e);
                break;
            case 12500:
                reject(call, "GOOGLE_SIGN_IN_FAILED",
                        "Google Sign-In failed. Update Google Play Services and verify Firebase/Google OAuth configuration.", e);
                break;
            default:
                reject(call, "GOOGLE_SIGN_IN_STATUS_" + statusCode,
                        "Google Sign-In failed with status " + statusCode + ". " + safe(e.getMessage()), e);
                break;
        }
    }

    private void resolveSuccess(PluginCall call, String method, String idToken, String email, String serverAuthCode) {
        JSObject result = new JSObject();
        result.put("idToken", idToken);
        result.put("method", method);
        result.put("email", email);
        result.put("serverAuthCodePresent", hasText(serverAuthCode));
        result.put("credentialManagerFailure", credentialManagerFailure);
        result.put("tokenLength", idToken != null ? idToken.length() : 0);
        // Only Credential Manager flow includes a nonce; legacy flow does not.
        if ("credential_manager".equals(method) && hasText(currentRawNonce)) {
            result.put("rawNonce", currentRawNonce);
        }
        Log.d(TAG, "Google Sign-In success: method=" + method + ", email=" + safe(email)
                + ", tokenLength=" + (idToken == null ? 0 : idToken.length())
                + ", rawNoncePresent=" + ("credential_manager".equals(method) && hasText(currentRawNonce)));
        call.resolve(result);
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes("UTF-8"));
            StringBuilder sb = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) sb.append('0');
                sb.append(hex);
            }
            return sb.toString();
        } catch (Exception e) {
            throw new RuntimeException("SHA-256 unavailable", e);
        }
    }

    private void reject(PluginCall call, String code, String message, Throwable throwable) {
        JSObject details = new JSObject();
        details.put("code", code);
        details.put("message", message);
        details.put("androidSdk", Build.VERSION.SDK_INT);
        details.put("webClientId", mask(WEB_CLIENT_ID));
        details.put("credentialManagerFailure", credentialManagerFailure);
        if (throwable != null) {
            details.put("exception", throwable.getClass().getName());
            details.put("exceptionMessage", throwable.getMessage());
        }
        Log.e(TAG, "Rejecting Google Sign-In: code=" + code + ", message=" + message
                + ", cmFailure=" + safe(credentialManagerFailure), throwable);
        if (throwable instanceof Exception) {
            call.reject(message, code, (Exception) throwable, details);
        } else {
            call.reject(message, code, details);
        }
    }

    private void logConfig(Activity activity, PluginCall call) {
        int playStatus = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity);
        JSObject config = new JSObject();
        config.put("packageName", activity.getPackageName());
        config.put("androidSdk", Build.VERSION.SDK_INT);
        config.put("targetSdk", activity.getApplicationInfo().targetSdkVersion);
        config.put("webClientId", mask(WEB_CLIENT_ID));
        config.put("usesAndroidClientId", !WEB_CLIENT_ID.endsWith(".apps.googleusercontent.com") || WEB_CLIENT_ID.contains("-android"));
        config.put("playServicesStatus", playStatus);
        Log.d(TAG, "Google auth config: " + config.toString());
    }

    private static String generateNonce() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return android.util.Base64.encodeToString(bytes,
                android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING);
    }

    private static boolean hasText(String value) {
        return value != null && !value.trim().isEmpty();
    }

    private static String safe(String value) {
        return value == null ? "null" : value;
    }

    private static String diagnostic(Throwable throwable) {
        if (throwable == null) return "unknown";
        return throwable.getClass().getSimpleName() + ": " + safe(throwable.getMessage());
    }

    private static String mask(String value) {
        if (value == null || value.length() < 16) return "invalid";
        return value.substring(0, 12) + "…" + value.substring(value.length() - 24);
    }
}