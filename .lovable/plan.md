# Plan: First-launch guest, multi-language support, share-link fix

## 1. First-launch → guest mode automatically

**Where:** `src/contexts/AuthContext.tsx`

On cold start, after `getSession()` resolves: if there is **no** session **and** no `algoinsight_guest_mode` flag **and** no prior sign-in marker (`localStorage.algoinsight_seen_before`), call `enterGuestMode()` automatically and set the `seen_before` marker. Users who actively signed out before still go to the auth screen (we set `seen_before` on first sign-in too).

Result: brand-new installs land directly in the app as a guest. Sign-in is reached via gated actions or the profile menu.

## 2. Multi-language support (11 languages)

Languages: **English, Hindi, Tamil, Telugu, Marathi, Bengali, Gujarati, Kannada, Malayalam, Punjabi, German, Spanish, Portuguese.**
Scope: **UI shell + AI insights.**

### 2a. Library & wiring
- Add `i18next`, `react-i18next`, `i18next-browser-languagedetector`.
- New `src/i18n/index.ts` initialises i18next with all 13 locales, English as fallback, detector order: `localStorage('algoinsight_lang') → navigator → 'en'`.
- Import once from `src/main.tsx`.

### 2b. Translation files
- `src/i18n/locales/{en,hi,ta,te,mr,bn,gu,kn,ml,pa,de,es,pt}.json`.
- Single namespace, flat keys grouped by area: `common.*`, `nav.*`, `auth.*`, `onboarding.*`, `dashboard.*`, `watchlist.*`, `trade.*`, `ai.*`, `settings.*`, `share.*`, `errors.*`.
- v1 ships **~250 high-traffic keys** covering: bottom nav, top bar, onboarding, auth screen, settings, profile, watchlist empty states, buy/sell sheet labels, AI Insight headings, error toasts, share UI, daily reward modal. Long-tail screens fall back to English until later passes.
- Translations authored by me using standard product wording for each language (reviewed strings, not machine MT).

### 2c. Language picker in onboarding
- Add a **new first step** to `src/components/onboarding/OnboardingFlow.tsx` titled "Choose your language" — flag + native name list, scrollable. Selection writes to `localStorage.algoinsight_lang` and to `profiles.preferred_language` (new column).
- Also expose the same picker in **Settings → Language** for later changes.

### 2d. Persist on the profile
- Migration: `alter table public.profiles add column preferred_language text default 'en';` (no policy change — existing self-update policy covers it).
- Onboarding + settings write to both `localStorage` and the profile row.

### 2e. AI insights in user's language
- Pass `lang` through to edge functions: `ai-analysis`, `explain-chart`, `compare-charts`, `algo-bot`, `explain-trade`.
- Each function appends a system instruction: *"Respond entirely in {languageName}. Keep ticker symbols, numbers and the disclaimer in English."* — keeps compliance disclaimer wording intact.
- AI cache key (`ai_insights_cache`) gains a `lang` suffix so different languages don't collide.

## 3. Share-link 404 fix

The route `/r/:kind/:id` already exists in `src/App.tsx` and `ShareRedirectPage.tsx` is correct. The 404 on `algoinsight.in` is because **the live deployment is older than this code** — the route hasn't been published yet.

Action:
- Verify no leftover crash in `ShareRedirectPage` (quick read).
- Add `<meta>` Open Graph tags so WhatsApp/Twitter previews don't look broken.
- After the changes above are merged, **republish** so `algoinsight.in` picks up the new route. (You click Publish — I'll prompt you when ready.)

## Files touched

**New**
- `src/i18n/index.ts`
- `src/i18n/locales/*.json` (13 files)
- `src/components/LanguagePicker.tsx`
- `supabase/migrations/<ts>_add_preferred_language.sql`

**Edited**
- `src/main.tsx` (import i18n)
- `src/contexts/AuthContext.tsx` (first-launch guest)
- `src/components/onboarding/OnboardingFlow.tsx` (language step)
- `src/pages/SettingsPage.tsx` (language entry)
- `src/pages/ShareRedirectPage.tsx` (i18n + tighten)
- Top-traffic UI components: TopBar, BottomNav, AuthPage, DailyRewardSystem, WatchlistSheet headings, AI Insight modal, error toasts (≈15 files migrated to `t('…')`).
- `supabase/functions/{ai-analysis,explain-chart,compare-charts,algo-bot,explain-trade}/index.ts` (accept `lang`, inject instruction, cache by lang).
- Client hooks that call those functions (`useAIAnalysis`, `useStockAIAnalysis`, etc.) pass current language.

## Out of scope for v1 (call out)
- Translating every long-tail screen (admin pages, deep settings sub-screens) — they stay English with a fallback. I'll migrate them in a follow-up pass.
- Translating user-generated content (strategy names, custom alerts).
- RTL languages (none selected — none of the chosen languages are RTL).

## Notes
- All chosen languages are LTR, so no layout flipping needed.
- AI tokens-per-response will rise modestly in Indian-script languages (≈1.3×). Acceptable on flash model.
- Disclaimer + "AI Insight" label stay English to keep SEBI wording exact — compliance memory respected.

Approve and I'll implement in this order: i18n scaffolding → onboarding step + settings → migrate top-traffic UI → AI edge function lang plumbing → first-launch guest → share-page polish → ask you to publish.
