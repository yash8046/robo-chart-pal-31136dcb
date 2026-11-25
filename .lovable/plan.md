# Subscription-based cloud sync (local-first for free users)

## What exists today (audit)
- Stock/crypto practice trades, closes, limit orders, SIP buys/sells: all priced and saved on the server (`paper-trade` function, `execute-limit-orders` and `sip-cron` schedulers, `refresh-paper-position-prices`). The app is not allowed to write balances or positions, so nobody can fake fills.
- F&O practice: server-priced (`fno-paper`, `fno-check-orders`, `gtt-eval`, `amo-release`, `fno-settle-expiries`). F&O Replay is already device-only.
- Achievements: free users already stay on the device (`deviceAchievements.ts`); paid users sync through the server-checked `claim_achievement`.
- Daily missions, streaks and XP (`useDailyMissions`, `useStreak`, `useGamification`): saved online for everyone.
- Credits (`manage-credits`, `consume_credits_v2`, ledger): online for everyone, and they stay that way.
- Subscription check: the server works it out from `user_entitlements` and store-verified purchases, never from a flag the app sends.

## What gets built
1. **One sync rule, enforced on the server.** A single database check, `can_cloud_sync(user, app_build)`, returns true only when the build is new (local-first) and the server confirms an active paid plan. Every function and server step that saves trades, missions, streaks, XP or achievements calls it. Older builds send no build marker, so they keep today's behaviour unchanged.
2. **Device engine for free users on new builds.** The existing pure trading maths (same brokerage, taxes and P&L) runs on the phone against live quotes. Positions, orders, history, stats, missions, streaks, XP and achievements are kept per account on the device. Credits stay online.
3. **Limit orders and SIPs for free users** run on the device whenever the app is open. Missed runs catch up from real past candles when the app next opens.
4. **Starting sync after upgrading.** The device uploads its history once to a new `sync-import` function. Each record carries a device-made ID, so sending it twice does nothing. The server re-checks every trade price against real candles for that time and rejects any that don't match. Achievements and mission rewards are checked against the server's evidence. Records already in the cloud win over older device records.
5. **When a plan ends,** the server check fails straight away and uploads stop. The device keeps everything, and renewing re-runs step 4 without duplicates.
6. **Tests** for the sync rule and the import (free, paid, expired, renewed, old build, duplicate upload).

## Not changed
Existing online records, starting balances, trading calculations, credits and permissions.
