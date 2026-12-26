# Ad bidding: Google, Meta and Unity

Added 26 December 2026. AdMob runs an auction for every ad request. Google, Meta Audience Network and Unity Ads bid at the same moment and the highest bid is shown. There is no order of networks in our code, and there must not be one: the app asks AdMob for an ad as before.

The partners take part only after they are set up in the AdMob account (below). Until then the app shows Google ads as before.

## Versions

| | Google SDK | Meta adapter | Unity adapter |
|---|---|---|---|
| Android (`android/app/build.gradle`) | 25.4.0 | 6.22.0.1 | 4.20.1.0 with `unity-ads` 4.20.1 |
| iOS (`App.xcodeproj`, `Package.resolved`) | 12.14.0 | 6.21.0 | 4.16.500 (= 4.16.5.0) |

An adapter must fit the Google SDK version. On Android a newer one silently raises the Google SDK. On iOS newer adapters need Google SDK 13, but `@capacitor-community/admob` 8.0.0 allows only 12.14.x, so package resolution would fail.

**Release before 26 January 2027:** build with `ALGO_AD_PARTNERS=off` (in `~/.gradle/gradle.properties` or as `-PALGO_AD_PARTNERS=off`). The app then has no code of Meta or Unity, and Google ads work as before. Android only; the iOS project always contains both.

## Few loaded ads are shown

In the week to 26 December 2026 AdMob counted 2,427 requests with a match rate of 93.6%, but only 282 impressions. The store had version 6.01 (code of 16 December).

| Ad unit | Loaded | Shown | Show rate |
|---|---|---|---|
| Banner | 1,708 | 191 | 11.2% |
| App open | 401 | 11 | 2.7% |
| Native | 95 | 32 | 33.7% |
| Interstitial | 54 | 43 | 79.6% |
| Rewarded | 13 | 5 | 38.5% |

The code since 24 December removes these causes:

- a second native ad was requested after each one and often thrown away;
- hidden banners kept refreshing, and every app switch destroyed and requested them again;
- a loaded app-open ad was thrown away on pages without ads;
- an interstitial that came late was lost instead of kept for the next moment.

Fixed on 26 December 2026, not released yet. On an emulator (Android 11, Google test ads) the App Open ad showed at both of two starts, 6 to 7 seconds after launch; the banner change is not tested on a device:

- App open: the start-up chance was used up before the ad had arrived, so an ad was never shown at a start. Loading also begins earlier now.
- Banner: a banner that loaded after its page was left was destroyed. Now the next slot of the same width uses it (at most two, for 5 minutes).

AdMob settings checked on the same day, nothing holds ads back: price floors and refresh "Google optimized", all ad types on, no frequency cap, no blocked source or general category, content rating MA, first-party IDs on, no policy issue. Alcohol and gambling stay blocked on purpose.

So release this code first and compare the show rate (AdMob report: impressions divided by matched requests, per format) before the ads are made more frequent in Admin → Ads.

## What the code needs

- **Android:** native ads are requested with the activity, because both adapters refuse the application context. `network_security_config.xml` allows plain http to `127.0.0.1` only, for Meta's media cache.
- **iOS:** `-ObjC` in the linker flags, because the Google SDK finds the adapters by class name and the linker would drop them. Meta gets the tracking answer before the SDK starts (iOS 15 and 16; later versions read it themselves). `Info.plist` holds Unity's SKAdNetwork list.

## Ad units and formats

| Unit | Android | iOS | Meta | Unity |
|---|---|---|---|---|
| Interstitial | `…/7653194773` | `…/7364387600` | yes | yes |
| Rewarded | `…/5710658769` | `…/7252706960` | not offered to this app | yes |
| Native | `…/6950227741` | `…/6482550775` | yes | no placement |
| Banner | `…/9190784213` | `…/9142682756` | yes | yes |
| App open | `…/6340113106` | `…/3856387434` | no | no |

## State of the accounts (26 December 2026, Android only)

The iOS app is not in the App Store yet, so nothing is set up for it. Unity made iOS placements by itself (Game ID 6257756).

| AdMob group | Google | Unity (Game ID 6257757) | Meta |
|---|---|---|---|
| Android Interstitial bidding | on | `Interstitial_Android` | to add: `1162438490119157_1162439343452405` |
| Android Rewarded bidding | on | `Rewarded_Android` | – |
| Android Banner bidding | on | `Banner_Android` | to add: `1162438490119157_1162439346785738` |
| Native (no group yet) | default group | – | to add: `1162438490119157_1162439340119072` |

Checked in the app the same day (logcat tag `STARTUP_AD`): Google and Unity report READY, Unity with Game ID 6257757. Meta is not started yet, because AdMob shows its agreement as "Started agreement" and Meta still reviews the app. Also open: payout details at Unity, bank details at AdMob. AdMob adds ad sources to the European partner list by itself and uses the active partners for US states.

`public/app-ads.txt` holds Google, Meta (business ID) and Unity's list of 164 sellers. Unity changes its list: compare it each month in Unity > Organization settings.

## Account setup

1. Meta: business account, a property with both apps, payout account, mediation platform "Google AdMob", one placement per format and platform.
2. Unity: project with "I will use Mediation" and "Google AdMob/Ad Manager", Game ID per platform, bidding placements.
3. AdMob: Mediation > one group per format and platform > Bidding > add Meta and Unity, accept the agreement, enter the IDs.
4. AdMob > Privacy & messaging: add Meta and Unity to the partners for European and US state rules.
5. Put `app-ads.txt` online: algoinsight.in answered 404 on 26 December 2026. The file is on GitHub since commit `783942ca`. **Do not publish the website only for this:** the live site uses Lovable Cloud, while this code points to the own project, where the secrets for Razorpay and Resend are missing. Website payments and email would stop.
6. Privacy policy: changed on 26 December 2026, with Meta and Unity from 26 January 2027 at the earliest, because the policy promises 30 days of notice. Publish it, send the notice, and release the app with the partners after that date. Update Play Data safety and the App Store privacy answers.
7. Test with AdMob's ad inspector and "single ad source testing" on a registered test device.

## Not checked yet

- The iOS build: it needs a Mac or Xcode Cloud.
- Real Meta and Unity ads: they need the accounts above.
- The app has no consent form for users in the EEA, the UK and Switzerland.
