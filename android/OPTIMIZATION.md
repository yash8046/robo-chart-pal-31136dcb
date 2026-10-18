# Android release optimization — what changed and why

Baseline reported by Play Console: optimization 0%, obfuscation 22%, shrinking 22%,
uncompressed DEX 14.9 MB.

## Root cause of the low scores

1. `proguard-android.txt` (non-optimize variant) was used. It contains
   `-dontoptimize` → **0% optimization**, by definition.
2. `proguard-rules.pro` contained blanket keeps:
   `com.google.android.gms.**`, `com.google.firebase.**`, `com.facebook.**`,
   `androidx.credentials.**`, `androidx.lifecycle.**`, `com.getcapacitor.**`,
   `com.algo.insight.**`, `com.android.billingclient.api.**`,
   `org.apache.cordova.**` — each with `{ *; }`. That pins ~80% of the DEX as
   un-shrinkable and un-obfuscatable → the 22% ceiling.
3. R8 full mode was not enabled in `gradle.properties`.

## Changes

### `android/app/proguard-rules.pro` (rewritten)
- Keeps reduced to what is truly reflective: `@CapacitorPlugin` classes /
  `Plugin` subclasses (class name + `@PluginMethod`/`@ActivityCallback`/
  `@PermissionCallback` methods + constructors), `@JavascriptInterface` members,
  and native methods.
- All AdMob / Play Services / Play Billing / Firebase / Credential Manager /
  AndroidX keeps removed — every one of those AARs ships **consumer** ProGuard
  rules that R8 applies automatically, so the manual copies only cost size.
- `-dontwarn` kept for genuinely absent code (Facebook, Kotlin, Cordova).
- Added `-allowaccessmodification`, `-repackageclasses ''`,
  `-optimizationpasses 5`.
- `SourceFile`/`LineNumberTable` retained + `-renamesourcefileattribute` so
  Play-deobfuscated stack traces stay readable via the uploaded mapping file.

### `android/app/build.gradle`
- `proguard-android-optimize.txt` instead of `proguard-android.txt`.
- Explicit `debug { minifyEnabled false }` so shrinking is release-only.
- `resConfigs "en","hi"` — drops ~70 unused locale resource sets from AndroidX /
  Play Services / Firebase.
- `vectorDrawables.generatedDensities = []`, `crunchPngs true`.
- `bundle { language/density/abi enableSplit = true }` — per-device delivery.
- `packagingOptions.resources` excludes META-INF version/licence/proguard
  metadata, `DebugProbesKt.bin`, Kotlin builtins/metadata blobs.
- `jniLibs.useLegacyPackaging = false` (uncompressed, page-aligned .so →
  smaller download, no extraction at install).
- **Removed `com.facebook.android:facebook-login:17.0.2`** — the only providers
  configured are `google.com` and `apple.com`; the Facebook SDK contributed
  roughly 1.5 MB DEX + resources purely to satisfy R8 references, now handled by
  `-dontwarn com.facebook.**`.

### `android/gradle.properties`
- `android.enableR8.fullMode=true`, `android.nonFinalResIds=true`,
  `android.enableResourceOptimizations=true`.
- Build speed: parallel, build cache, configure-on-demand, 4 GB JVM heap.
- Unused build features (aidl, renderscript, shaders) off; jetifier off.

### `AndroidManifest.xml`
- Removed the `emoji2` startup initializers (`EmojiCompatInitializer`,
  `DefaultEmojiCompatConfig`). The UI is a WebView plus two small native ad
  layouts; the WebView renders emoji itself. This removes a ~300 KB font
  metadata load and a full view-hierarchy scan from cold start.
  `ProcessLifecycleInitializer` is deliberately kept — `AppOpenAdManager` needs it.

Startup was already well structured (ads SDK initialized off `Application.onCreate`
via a main-looper post with a watchdog, `onTrimMemory` releasing the preloaded
App Open ad), so no further changes were made there.

## Not done, on purpose

- **AGP 9.0.** It requires Gradle 9, removes the `packagingOptions`/`aaptOptions`
  DSL and the `buildscript { classpath }` plugin application style, and drops
  support for library modules built the way the Capacitor plugin modules under
  `node_modules/@capacitor*/android` are. Capacitor 8 does not yet publish
  AGP 9-compatible module builds, so the upgrade would break the build rather
  than optimize it. AGP 8.13 + Java 21 is the correct maximum today; revisit
  when Capacitor ships AGP 9 support. The dashboard hint is advisory only.
- **Dropping `play-services-auth`.** It looks redundant next to Credential
  Manager, but `GoogleAuthPlugin` uses the legacy `GoogleSignInClient` as the
  fallback path when Credential Manager returns `NoCredentialException`.
- **Web bundle splitting beyond what Vite already does.** `assets/public` is
  5.7 MB; the four largest chunks are charts/AlgoBot/recharts, already lazily
  loaded. Reducing it further is a frontend task, not a Gradle one.

## Verification (run locally — this environment has no JDK/Android SDK)

### Website content exclusion (2026-10-18)

`android:sync` now always runs a clean `build:native` first. Do not run a web
build followed by bare `npx cap sync android`: web `postbuild` writes 1,000+
prerendered HTML pages into the same `dist` directory, and Capacitor copies
everything in it. The compile-time native guard also excludes the public SEO
shell's JavaScript chunks; shared research content used inside the app stays.

The checked-in Android payload measured 5,807,086 raw bytes and one HTML page
before this change. This does not prove the reported 8.18 MB Play increase was
SEO content, nor establish the new download size. Compare the prior and new
release AABs in Play Console after building; no AAB was available here.

```bash
npm run android:sync
cd android && ./gradlew clean bundleRelease --no-daemon
```

Then check:
- `app/build/outputs/mapping/release/mapping.txt` exists and is large → R8 ran.
- `app/build/outputs/mapping/release/resources.txt` → resource shrinker ran.
- `app/build/outputs/mapping/release/missing_rules.txt` → **must be empty**. If
  R8 emits entries there, add the *specific* rule it prints, never a wildcard.
- DEX size: `unzip -l app/build/outputs/bundle/release/app-release.aab | grep dex`.
- Smoke-test on a device with the release build: Google sign-in (both Credential
  Manager and the legacy fallback), Apple/Google auth token exchange, push
  notification receipt, AdMob native + app-open + rewarded, a Play Billing
  purchase, deep link `com.algo.insight://auth/callback`, CSV export/share.
