# Algo Insight: three-metric R8 release audit

Date: 2026-10-20. Package `com.algo.insight`, version 5.7/build 57.

## Result and boundaries

Two comparable unsigned release builds succeeded with R8. The retained app-private
rule narrowing reduces DEX by **5,912 bytes, 0.059577676%** relative to the current
release baseline. It improves renaming of the measured surviving app-private cohort.
Final DEX contains seven fewer classes, 67 fewer defined methods and 23 fewer fields.
This is not a runtime performance result, a Play Console score or proof of a global
maximum. Do not ship solely on these checks: signed native integration tests remain
unavailable without an authorized device/store setup and upload signing credentials.

No resources/resource settings, native Java behavior, web assets, backend, UI,
authentication/payment behavior, toolchain versions or dependencies were changed.

## Exact baseline and comparability

- AGP 9.0.0; Gradle 9.1.0; OpenJDK 21.0.10+7; SDK platform 36 revision 2;
  build-tools 36.0.0; mapping identifies R8 9.0.32; minimum API 24.
- Current baseline is the **previously optimized** production configuration, not an
  unshrunk input. Its AAB reproduces the previous candidate SHA-256 exactly:
  `438a720606175a660e189fda92628b33cf6551a9a5937aeb5dbb7282a9a5034d`.
- Candidate AAB SHA-256:
  `bbe65ecf2b9f41b44ad975ce9e7d01a0ee104294492112e08451e19041616ce2`.
- Compiled app class inputs match byte-for-byte; ordered path/content SHA-256:
  `e7da90a335b32111f812b2b8d91a0dd44657f2d3401e2fae51c50a1563da75bb`.
- Resolved dependency report sections match byte-for-byte; SHA-256:
  `0454b16b34054a9553c9be4100c35e9f393aa0d3bb14597fbd2c3583477f1b50`.
- Same release variant, signing availability, assets, caches and resource settings;
  clean builds, no native sync or web build. Build durations are not benchmark results.

## A. Optimization: exact incremental DEX reduction

`(9,923,180 − 9,917,268) / 9,923,180 × 100 = 0.059577676%`.
Baseline relative to itself is 0%; this says nothing about optimization already achieved
before that baseline. No percentage of R8 passes executed can be determined.

| Metric | Baseline | Candidate | Candidate − baseline |
|---|---:|---:|---:|
| Uncompressed DEX bytes | 9,923,180 | 9,917,268 | −5,912 |
| DEX file count | 2 | 2 | 0 |
| Defined classes | 14,005 | 13,998 | −7 |
| Defined methods | 68,319 | 68,252 | −67 |
| Defined fields | 38,725 | 38,702 | −23 |
| Method IDs, summed per DEX | 78,003 | 78,011 | **+8** |
| Field IDs, summed per DEX | 40,425 | 40,420 | −5 |
| Instruction code units, 16-bit | 2,179,316 | 2,178,855 | −461 |
| AAB compressed DEX entry bytes | 4,193,329 | 4,192,349 | −980 |
| Release build | SUCCESS | SUCCESS | Both executed R8 |
| Total AAB bytes, context only | 10,393,909 | 10,393,639 | −270 |

Instruction code units are encoded size, **not decoded instruction count**; net decreases
do not isolate individual R8 transformations. Method IDs include references and totals can
double-count cross-DEX references. Reference count increased despite fewer definitions:
do not claim all secondary metrics improved or that fewer definitions mean faster runtime.

| DEX | Bytes before → after | Classes before → after | Method IDs before → after | Field IDs before → after |
|---|---:|---:|---:|---:|
| classes.dex | 8,146,472 → 8,162,804 | 11,844 → 11,837 | 64,540 → 64,582 | 34,183 → 34,239 |
| classes2.dex | 1,776,708 → 1,754,464 | 2,161 → 2,161 | 13,463 → 13,429 | 6,242 → 6,181 |

Primary DEX remains below 65,536 IDs. No device trace establishes a layout problem;
no forced main-DEX placement was attempted.

## B. Obfuscation: conservative, verified application cohort

**These are not whole-app or library percentages.** The exact percentage for every eligible
application identifier is not established: class merging, changed residual signatures,
inlining and overloaded mappings make naive mapping counts invalid. The evidence JSON lists
every counted identifier and excluded/absent attribution. Libraries are never counted.

Eligibility used here:
- Hand-written top-level classes in `com.algo.insight`; no resource-generated classes,
  nested/anonymous/synthetic types or library types.
- Internal manager/utility class names only: AdsInitializer, AppOpenAdManager,
  BannerAdManager, NativeAdManager, StartupTrace. Manifest and plugin class names excluded.
- Methods/fields: private, non-synthetic source declarations with an unambiguous mapping
  to a final DEX definition; constructors and annotated methods excluded conservatively.
  Public/protected/package API members, framework overrides, native/JNI and bridge names
  are not credited as eligible private internals.
- R8 inline source frames are not counted as separately renamed definitions. Absent/inlined
  and ambiguous/overloaded identifiers are excluded, not reported as obfuscated.
- Renaming means original identifier differs from a verified residual DEX identifier;
  package repackaging and mapping line count are not used as numerator.

Per-artifact surviving denominators:

| Verified eligible surviving cohort | Baseline | Candidate |
|---|---:|---:|
| Internal classes renamed | 5/5 = 100% | 3/3 = 100% |
| Private methods renamed | 12/36 = 33.333333% | 26/26 = 100% |
| Private fields renamed | 47/51 = 92.156863% | 51/51 = 100% |

Denominators change as code is removed/merged. For an apples-to-apples cohort, intersect
the exact original identifiers independently verified in both final artifacts:

| Fixed common cohort | Baseline | Candidate | Percentage-point change |
|---|---:|---:|---:|
| Internal classes (3) | 3/3 = 100% | 3/3 = 100% | 0 |
| Private methods (26) | 10/26 = 38.461538% | 26/26 = 100% | +61.538462 |
| Private fields (40) | 36/40 = 90% | 40/40 = 100% | +10 |

100% applies **only to these small, defined cohorts**, never to the entire application.
Example: `GoogleAuthPlugin.credentialManagerFailure → b` and `currentRawNonce → c` in
candidate mapping; plugin class name and `handleLegacySignInResult` stay unchanged.

## C. Code shrinking: incremental structural reduction, not total unused-code %

The exact total shrinking percentage from original unshrunk code **cannot be established**
with two already-shrunk releases. There is no comparable unshrunk release artifact here.
Net output reductions against the current baseline are:

- Defined classes: `(14,005 − 13,998) / 14,005 × 100 = 0.049982%`.
- Defined methods: `(68,319 − 68,252) / 68,319 × 100 = 0.098069%`.
- Defined fields: `(38,725 − 38,702) / 38,725 × 100 = 0.059393%`.
- DEX bytes: 0.059577676% as above; cannot attribute all bytes exclusively to shrinking
  rather than renaming, folding, inlining, merging or layout changes.

Distinct usage-report census (not line counts, and not a percentage):
baseline 9,904 whole-class entries and 20,509 member entries outside those whole classes;
candidate 9,905 and 20,512. Entries are deduplicated; members of wholly removed classes
are excluded to avoid double counting. R8 reports include generated/transformed code;
these counts are not exact Java source removals or removed byte counts. Example newly
removable constants: BillingPlugin.TAG, GoogleAuthPlugin.TAG/WEB_CLIENT_ID,
NativeAdPlugin.TAG. Constants may be folded, not genuinely unused business functionality.

For a valid **total** shrinking denominator, use a separate audit build with identical
release Java inputs/dependencies and the same compiler/toolchain/minimum API, but emit
unshrunk code (e.g. controlled R8 no-shrink comparator outside production configuration).
Compare definitions and disjoint source/bytecode identities to the release; retain full
input archives and generated-code attribution. A debug build is not a valid denominator.
For isolated shrinking bytes versus optimization/renaming, additional controlled compiler
comparators are needed. No disabling flags were added to production.

## Restrictions and retained change

| Restriction | Effect | Decision |
|---|---|---|
| Capacitor consumer `{ *; }` on every plugin | Proven blocker of private app shrinking/renaming | Narrow only audited app-private internals |
| SDK `com.google.android.gms.internal.**` and billing AIDL keeps | Potentially large limit on all three; reflection/SDK requirements not disproven | Unchanged; not safe to remove from size alone |
| Plugin registries, annotated methods/callbacks and constructors | Real reflective runtime entry points | Preserve class/method identifiers and metadata |
| Manifest lifecycle, WebView JavascriptInterface, JNI and Cordova keeps | Framework/native/legacy requirements | Preserve; no unsafe deletion |
| Full mode/access modification/repackaging | Already enabled | No flag inflation |

No active global `-dontoptimize`, `-dontshrink`, `-dontobfuscate` is present in effective
configuration. `-optimizationpasses 5` remains a configured permission, not proof five
passes ran. Effective files and mapping demonstrate generated changes; available reports
do not provide exact counts for constant propagation, horizontal/vertical merging,
devirtualization, enum optimization or individual inlining passes.

The version/hash-guarded Capacitor patch replaces the wildcard selector with:

```proguard
-keep,allowoptimization public class !com.algo.insight.**, * extends com.getcapacitor.Plugin { *; }
-keep,allowoptimization public class com.algo.insight.** extends com.getcapacitor.Plugin {
    !private <fields>;
    !private <methods>;
    public <init>(...);
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}
```

Class names, all non-private members and private annotated callback names remain retained.
The existing annotation keep/app rules also remain. Ordinary private implementations are
eligible, not forced to disappear. SDK and third-party plugin members are unchanged.

Safety evidence: PluginHandle constructs via reflection and discovers public methods;
Plugin scans declared methods only for annotated callbacks. GoogleAuthPlugin's private
ActivityCallback is preserved. App plugins use explicit JSObject payload keys, not reflective
field serialization. No app-private JNI, field reflection or name-based lookup was found.
Direct Java references let R8 preserve reachable private behavior automatically.

## Verification and reproducibility

Both commands from project root (same JAVA_HOME/ANDROID_HOME):

```bash
./android/gradlew -p android clean :app:bundleRelease :app:dependencies \
  --configuration releaseRuntimeClasspath --no-daemon --console=plain --stacktrace
```

Baseline runs the prior optimization-only consumer patch; candidate runs the current patch.
Evidence archive includes both AABs, full logs, effective configurations, mapping/usage/seeds,
measurements, source class inputs, input hashes, dependency sections and verification tools.
After applying the current patch, reproduce the pair safely outside the checkout:

```bash
node scripts/patch-capacitor-r8.mjs
python3 scripts/compare-r8-releases.py /absolute/new/evidence-directory
python3 scripts/measure-dex.py input.aab metrics.json
python3 scripts/audit-r8-identifiers.py javac-classes mapping.txt metrics.json identifiers.json
python3 scripts/test_audit_r8_identifiers.py
bunx vitest run
```

- 100 Vitest tests pass across 19 files, including persistent-patch install replay,
  previous-patch migration, drift rejection, Apple PKCE, rewarded ads, banners, notification
  navigation/currency, plan/trading rules and native packaging. Two Python parser tests pass.
- All four DEX headers/checksums validate; Android dexdump parses each successfully.
- 28 concrete plugin classes; 428 required non-generated methods; 132 retained fields;
  248 method annotation-name sets; 18 asset registry classes verified in both DEX outputs.
  Type descriptors are normalized through mapping before comparison. Annotation sets
  are checked by method name across overloads; individual overload annotation values are
  **not** a full callback runtime proof.
- Preview compilation reports build OK. No web/UI flow was changed.
- No authorized phone/emulator, signing key or store purchase test setup available.
  Google/Apple sign-in, every ad format, Firebase initialization/push/taps, subscriptions,
  consumables, bridge calls, charts, data/watchlists/portfolios/SIPs/alerts/trading and
  background notifications on an installed minified release are **unverified**, not passed.
- No release signing, publishing, Play upload or live financial mutations occurred.

## Exact changed files

| File | Reason |
|---|---|
| scripts/patch-capacitor-r8.mjs | Persistent version/hash-guarded app-private narrowing; accepts prior patch and fails closed on drift |
| android/app/proguard-rules.pro | Comment-only update describing actual accumulated restrictions |
| src/test/capacitorR8Patch.test.ts | Replay, migration, runtime-surface/third-party preservation and drift tests |
| scripts/audit-r8-identifiers.py | Read-only conservative source/mapping/DEX identifier census |
| scripts/test_audit_r8_identifiers.py | Avoid counting inline/foreign frames as renamed definitions |
| scripts/compare-r8-releases.py | Reproducible clean pair; restores rules and moves oversized evidence outside checkout |
| AGENTS.md | Replace prior optimization-only rule with audited app-private boundary |
| roadmap.md | Verification status and explicit signed-device blocker |
| docs/20-r8-three-metric-audit.md | Findings, formulas, measurements and limitations |

Dependency consumer file changes occur only through the tracked install/sync patch.
Package scripts and dependency versions/lockfiles remain unchanged.

Native build reference: https://lovable.dev/blog/capacitor.