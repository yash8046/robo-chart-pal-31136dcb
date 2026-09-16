# Fix six app issues (ads, rewards, Apple sign-in, missions, build, cold start)

## 1. Banner ad: flicker and duplicate above Indian movers
The home screen renders two banners stacked around the movers section: one placed by the home tab itself and one placed inside the movers card.

- Remove the home-tab banner directly above the movers section (`src/pages/Index.tsx`, the `home_movers` slot). Keep the per-market slot inside `ExploreStocks.tsx` so India and US each show exactly one.
- Stop the layout jump in `NativeAdSlot`/`BannerAdSlot`: keep the slot at zero height until the ad reports loaded, then render at the height the ad actually reports, and never re-mount the slot on unrelated re-renders (stable key per placement, no height animation).
- Do not change ad units, placements elsewhere, or the ad lifecycle rules.

## 2. Daily claim: instant feel and no cross-account state
- Make the claim optimistic in `DailyRewardSystem.tsx`: on tap, immediately show the claimed state and let the popup be dismissed, then call `claim-daily-credits` in the background. On failure, revert to unclaimed and show "Something went wrong — try again".
- If the reward data says already claimed, show the claimed summary with a dismiss action instead of a disabled spinner.
- Fix the wrong "already claimed" after switching accounts: the reward popup and subscription store must treat data from a previous user as empty until the new user's data arrives (guard on user id, clear the per-day "popup seen" key on sign-out).
- Achievements appearing already complete on a fresh account: audit every progress source the achievement back-fill reads (`useAchievementMigration`, learning progress in `tradingEducation.ts`, streak/mission counters) and scope each remaining unscoped key to the user id, plus clear them in the sign-out reset. The back-fill must not run until the new account's own data has loaded.

## 3. Apple sign-in on Android opens the website
Android currently starts hosted Apple OAuth with `redirectTo` pointing at `https://algoinsight.in/auth/callback`, so the system browser finishes sign-in on the website and never returns to the app.

- Point the Android Apple flow at the app's deep link (`com.algo.insight://auth/callback`), which the existing `appUrlOpen` handler already consumes, matching how the app handles other native returns.
- Add that deep link to the backend auth redirect allow-list.
- iOS native Apple sign-in and web Apple sign-in stay exactly as they are.

## 4. Bonus for completing all three daily missions
- When all three of today's missions are complete, grant 2 AI credits once per day, awarded server-side through the existing credit function so it can't be repeated by reloading, and show a small confirmation in the missions UI.

## 5. Native builds should not prerender 1,013 SEO pages
- Make the prerender step exit immediately for native builds (`CAP_BUILD=1`), so Android/iOS builds skip it entirely while the website build keeps producing all pages.

## 6. Cold start must show no logo
- Android still shows the logo through the Android 12+ splash theme. Remove the animated splash icon entries so the launch window is a plain solid colour: white on light, black on dark, following the device theme.
- iOS is already logo-free; verify nothing reintroduces it.

## Verification
- Home screen at phone width: one banner above Indian movers, one above US movers, no height jump while loading, nothing for ad-free users.
- Claim reward: tap feels instant; forced failure reverts and shows the error; sign out and into a second account shows the correct claim state and no pre-completed achievements.
- Missions: completing all three grants 2 credits once; reload grants nothing extra.
- `npm run build:native` skips page prerendering; `npm run build` still produces the full site.
- Trading, orders, payments, subscriptions, Google/iOS Apple sign-in, database schema untouched.

Android and iOS changes only take effect after a fresh native build.
