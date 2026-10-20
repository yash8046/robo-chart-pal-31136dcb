# Algo Insight — measured DEX-only optimization

Date: 2026-10-20. Application: `com.algo.insight`, version 5.7/build 57.

## Verdict

Two comparable **unsigned release builds succeeded**, including `:app:minifyReleaseWithR8`.
The retained optimization-only change reduces uncompressed DEX by **812 bytes (0.008182%)**,
compressed DEX entries by **636 bytes (0.015165%)**, and method IDs by **22 (0.028196%)**.
This is a small verified bytecode improvement, **not** proof of faster execution, improved
startup, Play Console scores, complete runtime compatibility, or a globally minimal DEX.

No dependency versions, native source, resources/resource settings, web payload, UI,
backend, authentication flow, billing logic, or financial data were changed.
Native device integration tests remain outstanding; do not release solely on these checks.

## Evidence and comparable build conditions

The previously reported artifact was absent at the beginning of this task. A new baseline
was built from the current native sources and checked-in Capacitor assets without syncing
or rebuilding web content (both are excluded from this task). Its AAB SHA-256 exactly matches
the historical recorded SHA, independently reproducing the reported baseline.

- AGP 9.0.0; wrapper Gradle 9.1.0; OpenJDK 21.0.10+7; Android platform 36 revision 2,
  build-tools 36.0.0; R8 **9.0.32** from both mapping headers; minimum API 24.
- Installed Capacitor Android/core 8.2.0, Apple Sign-In 7.1.0, AdMob 8.0.0 unchanged.
- Resolved `releaseRuntimeClasspath` reports match byte-for-byte; SHA-256:
  `7b64f44d44239c4f5f31b4a1d5688ada0abd27a93aff196ef63087db4e3a4988`.
  No inference from dependency declarations alone was used to establish equality.
- Both use the same release minification, full-mode, signing availability, assets and
  resource settings. `clean` runs each time; Gradle caches are enabled as before.
  Therefore build durations (1m52s vs 1m04s) are **not** a performance comparison.
- Existing AdMob/Apple compatibility scripts were replayed, not modified.
- No keystore was available; neither bundle contains JAR signature entries. A successful
  task named `signReleaseBundle` does not establish a signed production artifact.

Commands from the project root, with `JAVA_HOME` and `ANDROID_HOME` pointing to the local
JDK/SDK (sandbox paths were `/tmp/dex-audit/jdk` and `/tmp/dex-audit/sdk`):

```bash
node scripts/patch-admob-android.mjs
node scripts/patch-apple-signin-android.mjs
# Baseline: original app and consumer rules, before optimization permissions.
./android/gradlew -p android clean :app:bundleRelease :app:dependencies \
  --configuration releaseRuntimeClasspath --no-daemon --console=plain --stacktrace
# Preserve the baseline AAB/reports before the next clean.
node scripts/patch-capacitor-r8.mjs
# Optimized: the committed app rules plus guarded consumer-rule patch.
./android/gradlew -p android clean :app:bundleRelease :app:dependencies \
  --configuration releaseRuntimeClasspath --no-daemon --console=plain --stacktrace
python3 scripts/measure-dex.py /path/to/baseline.aab /path/to/baseline.json
python3 scripts/measure-dex.py /path/to/optimized.aab /path/to/optimized.json
bunx vitest run
```

The evidence archive includes the actual two-build orchestration script (temporarily
restores original rules for the baseline, restores the candidate in `finally`), full logs,
dependency reports, AABs, DEX measurements and R8 reports. Large outputs are outside the
repository, not tracked application assets. Temporary workspace loss interrupted the
first candidate attempt **before Gradle ran**; the SDK was restored and the complete
two-build comparison was rerun together. Measurements below come only from that pair.

## Before/after comparison

All byte counts are decimal bytes. Method/field IDs include references; they are not
counts of methods/fields actually defined. Totals across DEX files can double-count
references shared between files.

| Metric | Baseline | Optimized | Optimized − baseline |
|---|---:|---:|---:|
| Uncompressed DEX bytes | 9,923,992 | 9,923,180 | −812 (0.008182% reduction) |
| DEX files | 2 | 2 | 0 |
| Defined classes | 14,005 | 14,005 | 0 |
| Method IDs across DEX | 78,025 | 78,003 | −22 |
| Field IDs across DEX | 40,425 | 40,425 | 0 |
| Defined methods | 68,337 | 68,319 | −18 |
| Defined fields | 38,725 | 38,725 | 0 |
| Instruction code units (16-bit) | 2,179,457 | 2,179,316 | −141 |
| Methods flagged synthetic | 11,311 | 11,273 | −38 |
| Methods flagged bridge | 2,366 | 2,365 | −1 |
| AAB compressed DEX entry bytes | 4,193,965 | 4,193,329 | −636 |
| R8 usage report lines | 43,443 | 43,442 | −1; not a size/pass metric |
| R8 mapping lines | 405,063 | 405,161 | +98; richer mapping is not larger DEX |
| R8 retained seed lines | 93,314 | 93,314 | Identical sets (ordering differs) |
| Release build | SUCCESS | SUCCESS | Both ran R8 |
| Total AAB bytes, context only | 10,393,861 | 10,393,909 | +48; **not** a DEX improvement |

Reduction formula: `((baseline - optimized) / baseline) × 100`.
Synthetic/bridge counts are access-flag populations; decreases are not automatically
the number of source methods eliminated. Generated helpers can be rewritten or lose flags.

| DEX | Baseline bytes | Optimized bytes | Method IDs before → after | Field IDs | Classes |
|---|---:|---:|---:|---:|---:|
| classes.dex | 8,147,000 | 8,146,472 | 64,551 → 64,540 | 34,183 | 11,844 |
| classes2.dex | 1,776,992 | 1,776,708 | 13,474 → 13,463 | 6,242 | 2,161 |

Baseline AAB SHA-256:
`f9c31c7237cd3ae518bcbde2362077c1ff692b0ebac23288e25861941a8582f9`.
Optimized AAB SHA-256:
`438a720606175a660e189fda92628b33cf6551a9a5937aeb5dbb7282a9a5034d`.

## Proven blocker and exact change

The **effective** baseline configuration includes Capacitor Android's exported rule:

```proguard
-keep public class * extends com.getcapacitor.Plugin { *; }
```

Its annotation keep also forbids optimization. App keep rules cannot override these
restrictions: keep constraints accumulate. The previous app comment claiming all plugin
internals remained shrinkable/obfuscatable was inaccurate.

Both app plugin selectors and the two current-v3 consumer selectors now use
`-keep,allowoptimization`. **No `allowshrinking` or `allowobfuscation` was added**;
consumer `{ *; }`, constructors, names, signatures, callbacks and annotations are retained.
Legacy NativePlugin, Cordova, JavascriptInterface, JNI and SDK rules are untouched.
All four permissions appear in the optimized merged configuration, versus strict
keeps in the baseline.

The persistent patch accepts only Capacitor Android **8.2.0** with normalized upstream
consumer-file SHA-256 `ed875ef632dc2e69b37423ccfdc2a08178a151885d09c3ff20dce396b4bdc949`.
It is idempotent and fails on version/content/partial-patch drift. Installation and
Android sync replay it; dependency updates require a new reflection and artifact audit.

Reflection evidence checked:
- `PluginManager` reads asset classpaths and uses `Class.forName`.
- `PluginHandle` uses `getDeclaredConstructor().newInstance()`, public-method discovery,
  annotation checks, original method names and reflective invocation.
- `Plugin` walks the hierarchy for private activity/permission callbacks.
- `MainActivity` explicitly registers the five app plugins; manifest app/activity entry
  points and SDK lifecycle callbacks are still live.

Artifact evidence for generated-code rewriting:
- All **28 concrete plugin subclasses** remain in final DEX; all **458 non-synthetic
  plugin method signatures** checked remain; plugin fields remain unchanged.
- **248 annotated plugin methods**, including **243 bridge/activity/permission methods**,
  retain their annotation types. This checks presence/types, not every annotation value.
- All **18 asset-registered classes** exist in the optimized DEX with original names.
- Twenty baseline synthetic plugin helpers are absent afterward; source-facing methods
  are retained. This is generated-helper rewriting, not removing required bridge methods.
- Example `GoogleAuthPlugin.handleCredentialManagerSuccess` code units: 167 → 161;
  `handleLegacySignInResult`: 315 → 309; `signInWithCredentialManager`: 166 → 158.
  Other methods grow (e.g. Billing `load`: 36 → 38); only the net result is a saving.

## R8 pass audit — permissions versus evidence

| Area | Evidence/limit |
|---|---|
| Dead code/unused members | Real R8 usage report; 43,443 baseline lines. Report lines are not an exact removed-method count. |
| Inlining | Mapping contains inlined source-frame representations; no per-pass timing/count claimed. |
| Class inlining/merging | Mapping has removed-class placeholders (557 both); insufficient to attribute horizontal versus vertical merging or class inlining. |
| Constant propagation/folding, argument propagation, devirtualization | Automatic R8 opportunities when legal; no isolated per-pass proof in available outputs. |
| Access modification | Effective `-allowaccessmodification`; permission is proven, not a quantified pass gain. |
| Lambdas/synthetic/Kotlin | Actual synthetic/bridge and code-unit changes above. Kotlin compiler/plugin and coroutine/serialization rules unchanged; no blanket Kotlin stripping. |
| Instruction simplification/code rewriting | Smaller net instruction-unit count, changed generated helpers and method code sizes. Individual transformations not inferred from size alone. |
| Enum optimization | Enum consumer/default rules exist; no specific enum-unboxing result established. |
| Repackaging/obfuscation | Effective `-repackageclasses ''` and mapping names such as `com.getcapacitor.Plugin → ms0`; kept bridge classes remain named. |

No active global `-dontoptimize`, `-dontshrink`, or `-dontobfuscate` was found in merged
configuration. Reflection-specific strict SDK/legacy keeps still exist and were not
removed without runtime evidence. `-optimizationpasses 5` is retained, not interpreted
as five executed R8 passes. Mapping rows/placeholders are not exact optimization counters.

No duplicate class descriptors exist across the two optimized DEX files. Large libraries
were not removed just because they contribute size. Unregistered StartupTrace code was
identified as a later candidate but **not deleted**: its diagnostic ownership/runtime
validation is unconfirmed. Broader consumer-member pruning was deferred for the same reason.

## Integrity, layout and regression results

- All four DEX headers have valid magic, file/header sizes, endian marker, SHA-1 signature
  and Adler-32 checksum using the standard-library measurement tool.
- Android build-tools 36.0.0 `dexdump -f` successfully parses each file (exit 0, no stderr),
  independently agreeing on **14,005 defined classes** per bundle.
- Primary DEX remains below 65,536 method IDs; two DEX files remain. Minimum SDK 24 supports
  native multidex. No ART profile/device trace demonstrates harmful placement, so no
  main-DEX/layout tuning was made. Fewer references do not prove faster runtime.
- **99 tests passed across all 19 existing/new test files** (`bunx vitest run`). Targeted
  subset: 64 tests across 13 files, covering Apple PKCE/auth, premium rewarded ads, banners,
  notification/currency deep links, plan limits, bracket orders, charges, native packaging
  and persistent Gradle patches. These are not native purchase/push integration tests.
- Patch tests verify exact selector-preserving modification, repeat/reinstall replay,
  fail-closed drift handling and install/sync hooks.
- Preview harness compilation reported **build OK** after replacing a test-only unsupported
  `String.replaceAll` with equivalent split/join. No web build was manually run.

Unverified: Google/Apple sign-in on a minified installed release, purchases/subscriptions/
consumables and recovery callbacks, Firebase push delivery/taps, all native ad formats and
consent, permission/activity callback invocation, cold-start/resume, charts/portfolio/SIPs/
watchlist/trading in a real installed app. No device/emulator/authorized store-test setup
was available; browser tests cannot establish Android R8 compatibility. No live financial
transactions or backend writes were performed for this audit.

Before release, install a signed minified build on supported devices and exercise all
listed integrations; inspect logcat for missing classes/methods, plugin/annotation,
JNI/linkage and callback failures. Build a baseline signed release under the same signing
conditions if comparing store artifacts. No publication or Play submission occurred.

## Exact changed files

| File | Reason |
|---|---|
| `android/app/proguard-rules.pro` | Allow optimization on two plugin keeps; correct misleading retention comment. No other active rules changed. |
| `scripts/patch-capacitor-r8.mjs` | Version/hash-guarded equivalent consumer permissions, reproducible across installs/sync. |
| `package.json` | Replay new patch in existing postinstall/android:sync hooks; no version changes. |
| `scripts/measure-dex.py` | Reproducible read-only DEX header/class-data/code-unit/reference measurements. |
| `src/test/capacitorR8Patch.test.ts` | Exact persistent-patch and reflective-surface restriction tests. |
| `AGENTS.md` | Consolidated native patch architecture rule within the file budget. |
| `roadmap.md` | Task status and explicit remaining device-validation blocker. |
| `docs/19-android-dex-optimization.md` | Findings, comparison, commands, evidence and limitations. |

Installed consumer rules are modified **only by the tracked patch**; no manual dependency
source/SDK-code edits or dependency updates. Package-lock dependency content remains unchanged.
Resource totals are intentionally excluded. Native development reference:
https://lovable.dev/blog/capacitor.