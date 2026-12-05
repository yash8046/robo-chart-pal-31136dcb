# =============================================================================
# Algo Insight — R8 rules (release: minifyEnabled + shrinkResources + full mode)
#
# PRINCIPLE: keep ONLY what is genuinely reached by reflection / the manifest /
# a JS bridge. Every `-keep class x.** { *; }` disables obfuscation AND
# optimization for that whole package, which is what previously pinned the Play
# Console dashboard at ~22% shrinking / 22% obfuscation.
#
# All of AdMob, Play Services, Play Billing, Firebase, Credential Manager and
# AndroidX ship their own *consumer* ProGuard rules inside their AARs; R8 reads
# those automatically. Re-declaring blanket keeps for them is pure size loss.
# =============================================================================

# ----- Crash-report readability (Play mapping upload) -----
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Reflection/generics metadata actually consumed at runtime by Capacitor and
# the Play Billing / GMS Task APIs.
-keepattributes Signature,InnerClasses,EnclosingMethod,*Annotation*,AnnotationDefault

# ----- Capacitor bridge -----
# Capacitor resolves plugins by class name from capacitor.plugins.json and
# invokes @PluginMethod methods reflectively. Keep the class name + the bridge
# surface. The guarded consumer patch retains every third-party member and all
# non-private app members; only unannotated private app internals may shrink/rename.
-keep,allowoptimization @com.getcapacitor.annotation.CapacitorPlugin class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    public <init>(...);
}
-keep,allowoptimization class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    public <init>(...);
}
# Capacitor reads these annotations at runtime.
-keep @interface com.getcapacitor.annotation.**
-keep @interface com.getcapacitor.PluginMethod

# WebView <-> JS bridge entry points.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# ----- WorkManager Room database (release startup reflection) -----
# Room resolves WorkDatabase_Impl from the original WorkDatabase class name.
# Keep both names and the generated implementation's no-arg constructor even
# with -repackageclasses/full mode. Do not disable WorkManager initialization:
# notification/background work still needs its database.
-keep,allowoptimization class androidx.work.impl.WorkDatabase { *; }
-keep,allowoptimization class androidx.work.impl.WorkDatabase_Impl { *; }

# ----- Facebook auth provider is NOT used (google.com + apple.com only) -----
# The dependency has been removed; @capacitor-firebase/authentication still
# references the classes, so silence the R8 missing-class warnings.
-dontwarn com.facebook.**

# ----- Warnings for optional/absent transitive code paths -----
-dontwarn kotlin.**
-dontwarn kotlinx.**
-dontwarn javax.annotation.**
-dontwarn org.apache.cordova.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.lang.model.**

# ----- Native methods -----
-keepclasseswithmembernames,includedescriptorclasses class * {
    native <methods>;
}

# ----- Enums: R8 handles values()/valueOf() itself in full mode; only keep the
# ones crossing the JSON/bridge boundary if a runtime failure ever proves it.

# ----- Aggressive optimization knobs -----
-allowaccessmodification
-repackageclasses ''
-optimizationpasses 5
