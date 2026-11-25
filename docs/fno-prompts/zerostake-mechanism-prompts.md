# Algo Insight — feature prompts grounded in the reverse-engineered mechanism

Each feature below is specced from the **functional mechanism observed in the target app's
`libapp.so`** (symbols, SQLite schema, flags, flows) and rendered for Algo Insight's stack.
Replicated: *how it works*. Kept original: all lesson/tutorial **wording**, UI copy, branding,
assets — and all market data stays on your local Black-Scholes path (no external feed).

Shared rules (every prompt): reuse the design tokens + glass utilities, `DesktopLayout`/`TopBar`,
`AppSelect`, sonner toasts, `tradingStore`/`fnoStore` patterns, Supabase RPC + `paperTrade`
server-priced fills, `useRewardedAd` credits, `useGamificationContext` XP, `isFeatureEnabled`
flags, Pro check via existing subscription status. Paper-only, non-advisory, server-clamped.

---

## 1. Trade Journal

**Observed mechanism:** SQLite `trade_journals(journal_key PK, journal_key_type, note NOT NULL,
parent_trade_id, patternId/patternDataId, tags)`, index on `parent_trade_id`; day-journals keyed
`day:%` vs per-trade journals; ≤20 custom tags; 200- and 1000-char note fields; screenshot/
screen-recording attachment; a "review inbox"; AI review producing a thought-process review (from
notes) and a behavior review (from timing/sizing/mistakes); custom insight cards (ordered);
Pro-gated with a setup flow; onboarding entry.

```
Build a Trade Journal, matching this mechanism, on top of the existing paper trades.

- Data: table `trade_journals` (journal_key TEXT PK, journal_key_type, note TEXT, parent_trade_id
  FK → paper trade, pattern_id, pattern_data_id, created_at). Two journal kinds: per-trade
  (journal_key = trade id) and day-journal (journal_key = 'day:<date>'). A separate `journal_tags`
  list per user (cap 20). Index parent_trade_id.
- Per-trade entry: auto-pull entry/exit/qty/P&L/R-multiple/holding-time from the paper trade; user
  adds a note (short 200-char quick note + long 1000-char reflection), tags, a setup label, and an
  optional screenshot/screen-recording (Capacitor filesystem / Supabase storage).
- Day-journal: a once-a-day reflection ("capture today while it's fresh") with its own note + tags.
- Review inbox: trades awaiting journaling show in an inbox; clearing it journals them.
- AI review (Pro + credits, reuse the Explain pattern): generate (a) a thought-process review from
  the user's notes and (b) a behavior review from trade timing/sizing/frequency, surfacing likely
  behavioral mistakes/blind spots — observations only, non-advisory.
- Insights dashboard: custom insight cards (reorderable) — win rate, avg R, expectancy, profit
  factor, equity curve, calendar P&L heatmap, performance by tag/setup/symbol/weekday.
- Gate the journal behind the Pro check with the existing upgrade prompt; XP for journaling.
- Write original UI copy — do not copy any other app's text.

Done when: every paper trade can be journaled with notes/tags/setup/screenshot, a daily reflection
exists, the review inbox clears as trades are journaled, Pro users get AI thought-process + behavior
reviews, and the insights dashboard shows tag/setup breakdowns — all original copy, server-stored.
```

---

## 2. Basket Orders

**Observed mechanism:** `SavedBasketService`; named baskets mixing cash equity + F&O; per-leg
data (`basket_legs`) with SL/target slots; a combined `basket_margin_quote` (`BasketMarginSource`,
`BasketMarginRefusal`); build from the option chain ("Add to basket"); create/save/edit/delete/
execute; a **free** basket tier vs a **livefill** (Pro) tier; swipe-to-execute; expired-leg guard;
`basket_positions` grouped view; execution-success event (+ optional rewarded ad).

```
Build Basket Orders, matching this mechanism, using tradingStore (equity) + fnoStore (F&O).

- A basket = named, saved set of legs that may MIX cash-equity and F&O (e.g. SBIN delivery + a
  NIFTY option spread). Leg: instrument, side, qty (shares/lots), order type, optional per-leg SL
  and target slots. Store `baskets` + `basket_legs` per user (SavedBasketService equivalent).
- Build: from a dedicated basket screen AND directly from the option chain ("Add to basket").
  Show a combined margin/premium quote for the whole basket (one server call that prices every
  leg + sums margin); surface a clear refusal reason if margin/cash is short.
- Manage: create/name/save/edit/duplicate/delete; "clear basket"; name-collision check; guard legs
  whose contracts expired.
- Execute: "execute basket" places all legs at once via server-priced paperTrade, tagged with a
  basket_id; partial-fill/queued-when-closed handling per leg; success state (optionally gated by a
  rewarded-ad like other heavy actions). Optional swipe-to-execute gesture.
- Positions: a grouped `basket_positions` view with combined MTM; "square off basket" closes all.
- Tiers: a free "quick basket" (build + execute) and a Pro "livefill"/saved-baskets tier behind the
  existing Pro check + flag. Original copy throughout.

Done when: a user can build and name a mixed equity+F&O basket from the chain or basket screen, see
one combined margin/premium quote, execute all legs together (server-priced), track grouped P&L,
and square the basket off — free quick-basket for all, saved/livefill baskets for Pro.
```

---

## 3. MTF (Margin Trading Facility)

**Observed mechanism:** `MtfListFetcher` (eligible-stock list); Pro-gated (`isMtfProRequiredError`);
leverage **1x–10x** with per-stock caps (`mtfPerStockLeverage`, `mtfMaxLeverage`), locked for an
open position; **pledge/unpledge** with charges + GST (`mtfPledgeCharge`/`mtfUnpledgeCharge`,
`unpledged_days`); **daily interest** accrual on the funded amount; **auto square-off on a loss
limit** (`MtfSquareOff`, `MtfSquareOffReason`, "MTF loss limit"); **no shorting** on MTF; Pro users
can edit interest rate / charges / leverage; an explainer ("How MTF works") story.

```
Build a paper MTF (Margin Trading Facility) for the equity practice flow, matching this mechanism.
Clearly simulated; server-priced; Pro feature.

- Eligibility: an MTF-eligible stock list from the DB (MtfListFetcher equivalent, admin-editable).
  MTF is long-only — block shorting on MTF.
- Open: in the stock ticket, an MTF toggle. User picks leverage 1x–10x, clamped to the per-stock
  cap (server-enforced). User pays margin = value / leverage; the rest is funded_amount. Leverage is
  locked for the life of the position.
- Pledge/unpledge: model a pledge on open and unpledge on close, each with a charge + GST and
  tracked unpledged_days; show these in the position's cost breakdown.
- Daily interest: accrue a configurable daily interest on funded_amount (admin default rate), shown
  "day by day", reducing net P&L.
- Risk: maintenance/loss-limit monitor; when MTM breaches it, auto square-off server-side (reuse the
  cron + price-integrity path), record an MtfSquareOffReason, repay funded_amount first.
- Pro: gate the whole feature behind the Pro check ("Get MTF with PRO"); Pro-only admin/user
  overrides for interest rate, charges and max leverage (clamped server-side). Behind mtf_enabled.
- Positions/History: badge MTF rows; show leverage, funded amount, accrued interest, pledge/unpledge
  fees, and net P&L after costs. Original "How MTF works" explainer copy (your own words).

Done when: a Pro user can buy an MTF-eligible stock at chosen leverage (≤ per-stock cap) paying only
margin, see pledge fees + daily interest accrue, get auto-squared-off on the loss limit, and close
with funded amount repaid and interest deducted — long-only, server-clamped, admin-toggleable.
```

---

## 4. Guided Tutorials & Onboarding

**Observed mechanism:** a guided **sandbox** tutorial with its own reset practice funds that
snapshots and restores the user's watchlist so real data isn't disturbed; scripted tutorial data
assets; gesture-driven steps with skip/swipe; a **lesson player**; an **onboarding quiz** with a
**versioned risk disclaimer** (shown + acknowledged + stored); checkpoints / skip-to-finale;
per-feature coach-marks ("quick tutorial on placing basket orders?"); **daily lessons & patterns**
tied into the journal.

```
Build a guided Tutorials & Onboarding system, matching this mechanism. ALL lesson and UI text must
be ORIGINAL — write new educational copy; do not copy any other app's wording or scripts.

- Sandbox tutorial: a guided, interactive first-run that runs in a SANDBOX practice context with its
  own reset funds, so nothing touches the user's real practice account. Snapshot the user's
  watchlist before and restore it after. Step the user through: open a chart, read the option chain,
  place a paper trade, build a basket — gesture-driven, with skip/swipe and a finale.
- Lesson player: a reusable player that runs scripted lessons from DB/JSON (your own authored
  content) — text + an interactive demo step. Modules on options basics, greeks, strategies,
  futures/margin, MTF risk, risk management, and app how-tos.
- Onboarding quiz: a short quiz that routes the user (path selection), tracks progress/checkpoints,
  and records answers; schema-versioned. Include a VERSIONED risk disclaimer that is shown and must
  be acknowledged before trading, storing the acknowledged version per user.
- Coach-marks: contextual "want a quick tutorial on X?" prompts on key screens (option chain,
  basket, journal), dismissible and remembered.
- Daily lessons/patterns: a daily learning card that ties into the Trade Journal (the day-journal),
  so reflection and learning share a surface. XP/achievements via useGamificationContext; respect
  the daily XP cap.
- Content is DB-stored so admins can edit lessons without a release. Reuse react-markdown + glass UI
  + i18n.

Done when: a new user gets a sandboxed guided walkthrough that doesn't disturb their real account,
can replay original lessons in a lesson player, answers an onboarding quiz, must acknowledge a
versioned risk disclaimer before trading, sees contextual coach-marks, and gets a daily lesson tied
to their journal — all original content, admin-editable.
```

---

### Order to build
Journal and Basket are independent — do either first. MTF depends on the Pro/margin-clamp plumbing
(do the Pro custom-settings prompt first if not already in). Tutorials last, so its walkthrough can
reference the finished screens. Seed MTF-eligible stocks and lesson content from your own sources;
keep all of it DB-driven and admin-editable.
