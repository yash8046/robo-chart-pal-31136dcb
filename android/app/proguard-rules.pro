# =============================================================================
# Algo Insight — ProGuard / R8 rules
# Required because release builds use `minifyEnabled true` + `shrinkResources true`.
# Without these the first-install release APK crashes on launch because R8 strips
# classes that Capacitor / Play Billing / AdMob / Credential Manager load via
# reflection.
# =============================================================================

# ----- Capacitor core + plugins (reflective lookup by class name) -----
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
    public <init>(...);
}

# Our own custom Capacitor plugins
-keep class com.algo.insight.** { *; }

# Cordova compatibility layer pulled in by Capacitor
-keep class org.apache.cordova.** { *; }

# ----- WebView JS interface -----
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# ----- Google Mobile Ads (AdMob) -----
-keep class com.google.android.gms.ads.** { *; }
-dontwarn com.google.android.gms.ads.**
-keep class com.google.android.gms.internal.ads.** { *; }
-dontwarn com.google.android.gms.internal.ads.**

# ----- Google Play Services / Auth / Identity -----
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.android.gms.**
-keep class com.google.android.libraries.identity.googleid.** { *; }
-dontwarn com.google.android.libraries.identity.googleid.**

# ----- Credential Manager -----
-keep class androidx.credentials.** { *; }
-dontwarn androidx.credentials.**

# ----- Google Play Billing -----
-keep class com.android.billingclient.api.** { *; }
-dontwarn com.android.billingclient.api.**

# ----- Firebase (auth + messaging + analytics via plugins) -----
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**

# ----- Facebook SDK (required by @capacitor-firebase/authentication R8 pass) -----
-keep class com.facebook.** { *; }
-dontwarn com.facebook.**

# ----- AndroidX Lifecycle (ProcessLifecycleOwner used by AppOpenAdManager) -----
-keep class androidx.lifecycle.** { *; }
-dontwarn androidx.lifecycle.**

# ----- Kotlin metadata + coroutines (pulled in by Credential Manager) -----
-keep class kotlin.Metadata { *; }
-dontwarn kotlin.**
-dontwarn kotlinx.**

# ----- Generic Android annotations / enums -----
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod, SourceFile, LineNumberTable
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}

# Keep native methods
-keepclasseswithmembernames class * {
    native <methods>;
}

# Keep custom application class
-keep class com.algo.insight.AlgoInsightApp { *; }
