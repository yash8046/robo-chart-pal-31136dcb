# Native iOS onboarding privacy

## Implemented

- Installed iOS bypasses demographic onboarding. Authenticated `complete_minimal_account_setup` records completion without requesting name, age, gender, phone, country or timezone. Existing trading authorization remains fail-closed.
- Apple first-authorization name is stored on the device. Later logins reuse it; unavailable names display `Trader`. No extra name prompt or app-initiated name metadata update occurs on iOS. Email/password signup on iOS omits the optional name field.
- Region/currency, theme, avatar and chart UI preferences remain local. Account keys isolate device preferences. No server cash/balance conversion is introduced.
- Timezone preferences remain local; remote notification delivery settings still reach the server because scheduled push requires them. Existing server notification timezone is not updated from iOS.
- Firebase automatic analytics, product analytics and update analytics are disabled on native iOS. For the ads SDK, native startup requests ATT authorization once the app is active and starts Google Mobile Ads only after the user answers (`AdsBootstrap.swift`).
- Android and web retain their existing paths.

## Required operational data: not a zero-collection app

Authentication still exchanges Apple identity/email credentials with the auth service and creates the required account row. Provider-managed identity claims may be stored by that service. Completion/access checks, live practice ledgers, purchases, entitlements, credits and security records remain server-authoritative. Remote notifications require device tokens and delivery settings. Ad SDKs can still process delivery/device data; the ATT answer does not certify zero SDK data collection, so App Store Connect must declare Device ID as used for tracking. Existing stored profile data has not been deleted.

Making all functional data local while preserving these services is not possible in the current architecture. This change removes personal-information prompts and optional telemetry, not authentication, accounting or third-party operational records. App Store privacy declarations must reflect the remaining collection.

## Verification

- 44 tests passed: iOS privacy (7), Apple flow (9), auth resume (5), Tools (12), replay engine (11).
- Authenticated browser with simulated native-iOS policy: minimal-setup RPC succeeded; completion and minimal flag read back from the owned account; local Apple name displayed; personal profile form absent; theme toggles exercised; F&O chain and Tools rendered.
- Observed zero profile/product/update telemetry uploads during the checked interactions; no page errors. Actual native plugins were not exercised. A daily reward prompt was completed through its real claim action before settings interaction.
- Latest preview build clean. No Xcode executable or physical iOS device is available. Apple first-login/relogin, native ads, push and purchases still require installed-device regression.

## Delivery

Native source changes require updating the local project and running `npx cap sync` before a new Xcode build. Do not claim App Store approval or hardware validation from browser simulation.