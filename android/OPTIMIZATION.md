# Android release optimization — what changed and why

## Apple Sign-In AGP 9 repair and first verified release build (2026-10-20)

- Audit: all 30 `*.gradle`/`*.gradle.kts` files under `android/` and `node_modules/` (symlinks followed).
  20 call `getDefaultProguardFile`; the only `proguard-android.txt` use was
  `@capacitor-community/apple-sign-in@7.1.0` `android/build.gradle:32` (7.1.0 is the latest npm release).
- Fix: `scripts/patch-apple-signin-android.mjs` (same guarded pattern as AdMob), run from `postinstall`
  and `android:sync`. Only that one call changes; sign-in code, nonce handling and keep rules untouched.
- Build (sandbox, OpenJDK 21.0.10, Android SDK platform 36 / build-tools 36.0.0, no signing keys):
  `npm run android:sync` then `cd android && ./gradlew clean :app:bundleRelease --no-daemon --console=plain --stacktrace`
  → BUILD SUCCESSFUL in 2m 2s, `:app:minifyReleaseWithR8` executed, apple-sign-in module compiled.
- Artifact (unsigned, not uploaded): `app-release.aab` 10,393,861 bytes,
  sha256 `f9c31c7237cd3ae518bcbde2362077c1ff692b0ebac23288e25861941a8582f9`;
  `classes.dex` 8,147,000 B + `classes2.dex` 1,776,992 B (9.92 MB uncompressed DEX).
- Remaining warnings (non-blocking): deprecated `android.builtInKotlin=false`, `android.newDsl=false`,
  `android.defaults.buildfeatures.resvalues=true`; Gradle 10 deprecations; plugin Kotlin deprecations.
- Not verified: signed build, device behavior, Play Console scores.

## AdMob AGP 9 configuration failure repair (2026-10-20)

Confirmed source: installed `@capacitor-community/admob@8.0.0`,
`node_modules/@capacitor-community/admob/android/build.gradle:40`, calls
`getDefaultProguardFile('proguard-android.txt')`. AGP 9 rejects that default
because it includes `-dontoptimize`, even though the library disables its own
minification. The application's default was already the optimized variant;
changing the app alone would not repair library configuration.

Persistent fix: `scripts/patch-admob-android.mjs` changes only that call to
`getDefaultProguardFile('proguard-android-optimize.txt')`. It runs first in
`package.json`'s existing `postinstall` chain and additionally after Android
sync. It is idempotent, accepts an already-optimized upstream configuration,
and fails visibly rather than guessing if the legacy configuration differs
or an unaudited version still uses it. Installs with scripts disabled must
explicitly run the patch before Gradle (the project's Android sync does so).
No SDK source, consent handling, custom ad managers, minification setting,
signing, app ProGuard keep rule or payment behavior changed.

Compatibility evidence:
- Installed Capacitor core/Android/CLI: 8.2.0; installed AdMob: 8.0.0.
- AGP 9.0.0 and checksum-pinned Gradle 9.1.0 match the documented toolchain.
  AGP's minimum JDK is 17; these modules compile Java 21, so use JDK 21.
- Existing `android.builtInKotlin=false` and `android.newDsl=false` remain
  necessary transitional settings for the plugin's external Kotlin 2.2.20
  and legacy DSL; no additional incompatibility is proven by compilation.
- Inspected npm's 8.2.1 tarball: its Gradle file uses the optimized default
  but also changes the Mobile Ads SDK default from `24.9.+` to `25.4.+`.
  Retained the installed version plus a single-call compatibility patch to
  avoid an unnecessary SDK/dependency behavior change without device tests.
- App keep rules for Capacitor annotations/bridge, JavaScript interface and
  native methods are unchanged; SDK consumer rules remain dependency-owned.
  The plugin tarball does not contain its referenced local `proguard-rules.pro`;
  no placeholder file or speculative rule was added. Its library minification
  remains disabled. Effective release R8 rules still require a real build.

Verification: **12 tests passed** in `admobAndroidPatch.test.ts`,
`androidResourceShrinking.test.ts`, and `nativePackaging.test.ts`. Tests cover
the exact single-call change, reinstall replay in an isolated fixture,
idempotency, already-correct upstream configurations, rejection without writes,
install/sync hooks, release settings and native packaging. The installed file
also reads back with the optimized default. This is not a full `npm ci` replay.
Dependency declarations still match `package-lock.json`; no dependency changes
or lock regeneration were needed. Preview telemetry reports **build OK**.

Actual commands attempted: `./android/gradlew --version` and
`./android/gradlew -p android :app:bundleRelease --no-daemon --console=plain`.
Both fail before Gradle starts: `JAVA_HOME` is unset and `java` unavailable;
Android SDK is also unavailable. **No release artifact, R8 execution or native
ad/consent behavior was verified.** No upload or percentage improvement claimed.

Files changed: `scripts/patch-admob-android.mjs`, `package.json`,
`src/test/admobAndroidPatch.test.ts`, `AGENTS.md`, `roadmap.md`, and this report.
The installed dependency Gradle file is patched locally by the install hook;
it is not the source-controlled persistence mechanism.

On the Android build machine: first `git pull`, then `npm ci`, then
`npm run android:sync` (includes the native build and `npx cap sync android`).
Build the signed release with the command above, retain mapping/configuration
and resource reports, and test banner, interstitial, rewarded, native, app-open
ads and consent plus the existing release checklist. Native-development guide:
https://lovable.dev/blog/capacitor.

## Current status: approved AGP 9.0 upgrade (2026-10-20)

The sections below record historical changes, not measured release results.
Current configuration is **AGP 9.0.0 / Gradle 9.1.0**, replacing AGP 8.13.0.

- `android/build.gradle`: AGP 9.0.0 at root; buildscript dependency resolution
  aligns all subprojects to the same AGP, including Cordova files regenerated
  by Capacitor sync. No installed plugin files were patched.
- `android/gradle.properties`: `android.builtInKotlin=false` and
  `android.newDsl=false` are transitional compatibility opt-outs for the
  installed Kotlin/legacy DSL plugins, not proof of complete compatibility.
  Removed obsolete global BuildConfig/AIDL/RenderScript defaults. Retained
  existing resValues/shaders defaults, release shrinking and R8 settings.
- Added official Gradle 9.1.0 `gradlew`, `gradlew.bat`, wrapper JAR and wrapper
  properties, with the binary distribution SHA-256 checked against
  `https://services.gradle.org/distributions/gradle-9.1.0-bin.zip.sha256`.
- Updated the root clean task to lazy registration for Gradle 9.
- Signing, version 5.7/build 57, keep rules, dependencies, app behavior and
  the `CAP_BUILD=1` native sync workflow remain unchanged.

Validation: **8 configuration/native-packaging tests passed**. Wrapper shell
syntax validated; wrapper JAR contains `GradleWrapperMain`. Running
`./android/gradlew --version` failed because `JAVA_HOME` is unset and `java`
is unavailable. Android SDK is also unavailable. Therefore **no Android
compilation, AGP resolution, R8 execution, release AAB, device regression or
Play Console improvement is verified**. No release was uploaded.

On a machine with JDK 21 and Android SDK 36, pull the updated project, run:

```bash
npm ci
npm run android:sync
cd android
./gradlew --version
./gradlew clean :app:bundleRelease --no-daemon --info --console=plain
```

`android:sync` includes the required Capacitor sync after the native build.
Configure the existing upload-signing variables locally; do not share them in
logs. Preserve complete build output, release AAB and R8 reports, then perform
the device checks below before any authorized Play release. Compare with the
untouched baseline AAB; source tests are not artifact measurements.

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

- **AGP 9.0 (historical decision, superseded above).** Retained AGP 8.13.0 pending a validated migration. The earlier
  claim that AGP 9 categorically removes `buildscript` application and prevents
  Capacitor library modules from building was not established and is withdrawn.
  See the evidence-based compatibility assessment below; Java 21 alone does
  not establish plugin compatibility.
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

## Targeted resource shrinking assessment (2026-10-20)

### Minimal configuration change

`android/gradle.properties` now explicitly sets:

```properties
android.r8.optimizedResourceShrinking=true
```

Before: this property was absent. After: the AGP 8.12+ integrated R8 resource
shrinking pipeline is explicitly opted into on AGP 8.13.0. The existing
`android.enableResourceOptimizations=true` does not establish this opt-in.
No claim is made that the previous release artifact used the optimized pipeline:
no artifact or build log was available. Full mode, release minification,
resource shrinking, signing and ProGuard rules were left unchanged.

### AGP 9.0 compatibility evidence

AGP 9.0 requires Gradle 9.1.0 and a minimum JDK of 17. The Android modules use
Java 21 source/target compatibility; that must still be supported by the actual
build JDK. There is no Gradle wrapper in this checkout and no Java/Gradle
executable or Android SDK was found in this environment.

Installed Android modules inspected:

| Module | Evidence and migration status |
| --- | --- |
| Capacitor Android 8.2.0 | Declares AGP 8.13.0, Java 21; AGP 9 build unverified |
| App, browser, filesystem, haptics, keyboard, network, push notifications, screen orientation, share, splash screen, status bar, local notifications (8.x) | Library Gradle scripts inspected; ordinary Android DSL and legacy lint configuration need migration validation |
| Community AdMob 8.0.0 | Applies `kotlin-android` and configures `kotlinOptions`; AGP 9 enables built-in Kotlin by default, so the module cannot be presumed compatible unchanged |
| Community Apple Sign-In 7.1.0 | Declares AGP 8.7.2; older configuration is a validation risk, not a demonstrated failure |
| Firebase analytics/authentication 8.2.0 | Declares AGP 8.13.0; AGP 9 build unverified |
| Firebase messaging 8.5.1 | Installed module inspected; installation does not establish inclusion in the Android sync manifest or AGP 9 compatibility |
| Capawesome app-update 8.0.3 | Declares AGP 8.13.0; AGP 9 build unverified |

AGP 9's built-in Kotlin replaces explicit Android Kotlin plugin application;
AdMob requires a supported migration or an evaluated transitional opt-out.
No dependency patches or opt-outs were introduced. Legacy `aaptOptions`,
`lintOptions`, resource/packaging DSL, default build-feature properties,
Lifecycle version alignment, symbol-copy finalizer and launcher-resource task
must be exercised under Gradle 9.1/AGP 9 rather than assumed safe or broken.
AGP 9 migration is **not established as safe** here and was not forced.

Sources:
- https://developer.android.com/build/shrink-code
- https://developer.android.com/build/releases/agp-8-13-0-release-notes
- https://developer.android.com/build/releases/agp-9-0-0-release-notes
- https://developer.android.com/build/migrate-to-built-in-kotlin

### Verification and remaining work

- Configuration and native-packaging regression tests: **6 passed** across
  `androidResourceShrinking.test.ts` and `nativePackaging.test.ts`.
- Preview build telemetry: **build OK**. This is not an Android compilation.
- No APK/AAB found under `android/` or `dist/`; no baseline/replacement artifact
  measurements, R8 execution logs or resource-shrinker output available.
- Android compilation and device behavior remain unverified. No DEX percentage,
  resource-size, download-size or startup-performance improvement is claimed.
- On an Android build machine, restore the project's matching Gradle wrapper,
  run `npm run android:sync` (preserves `CAP_BUILD=1`), then create a clean release
  AAB. Retain Gradle logs, R8 mapping and resource reports; compare compressed
  AAB size, uncompressed DEX entries and retained resources with the prior AAB.
- Test sign-in, billing, all ad formats, push/local notifications, deep links,
  sharing and charts on the minified release. Compare the uploaded release in
  Play Console only after explicit release authorization.

Files changed for this task: `android/gradle.properties`,
`src/test/androidResourceShrinking.test.ts`, this report, `AGENTS.md` and
`roadmap.md`. No AGP dependency version, app behavior, native sync workflow or
keep rule changed. Verdict: **configured and regression-tested in code only;
not verified in a release AAB or a Play Console comparison**.
