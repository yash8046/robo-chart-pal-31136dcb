
# Smart Money Concepts — Settings Architecture Specification

A complete, build-ready spec for the SMC settings system inside Algo Insight. No code, no business advice. All SMC outputs remain **observational only** (BULLISH / BEARISH / NEUTRAL BIAS) per project compliance rules. Buy/Sell language is forbidden in any SMC copy, tooltip, or alert.

---

## 1. Settings Hierarchy (Progressive Disclosure)

Three tiers gate complexity. A user must opt in to see the next tier.

```
SMC Settings (bottom sheet)
├── [Tier 0] Preset Configuration         ← always visible
├── [Tier 1] BASIC
│   ├── Structure (BOS + CHoCH master toggles only)
│   ├── Liquidity (Sweeps + Equal H/L master toggles)
│   ├── Fair Value Gaps (master toggle)
│   ├── Order Blocks (master toggle)
│   └── Visuals (Show labels, Compact mode, Theme colors)
├── [Tier 2] ADVANCED  (collapsed, "Show advanced" pill)
│   ├── Sensitivities, confirmation methods, min sizes
│   ├── Per-direction toggles (bullish/bearish)
│   ├── Max counts per signal type
│   ├── Filters (confidence, MTF, HTF bias)
│   └── Alert routing
└── [Tier 3] EXPERT   (collapsed, requires long-press unlock + warning)
    ├── Custom colors / opacity / zone width
    ├── Mobile performance overrides
    ├── Rendering mode
    └── Saved Profiles management (export/import/reset)
```

Rule: switching presets snaps **Tier 1+2+3** values to that preset's recipe and tags the profile `mode: preset`. Editing any field flips it to `mode: custom` and shows a "Customized — save as profile?" chip.

---

## 2. UX Flow

### 2.1 Entry
Charts → Bottom Toolbar → **SMC** tile.

- **First tap ever**: opens onboarding (3 cards: What is SMC / Pick a preset / Customize anytime) → user picks preset → settings sheet opens at top of Tier 1.
- **Subsequent taps**: opens settings sheet directly to last-viewed tier.
- A **gear icon** on the SMC tile header opens the sheet without toggling enable state.
- Master enable toggle lives at the very top of the sheet (sticky).

### 2.2 Sheet anatomy (top → bottom)

```
┌──────────────────────────────────────┐
│ ◢ Drag handle                         │
│ Smart Money Concepts        [● On]   │ ← sticky header
│ Preset: Balanced ▾   • Customized    │
├──────────────────────────────────────┤
│ 🎯 PRESETS  (horizontal chip row)    │
│ [Beginner][Balanced✓][Adv][Scalp][Sw]│
│ Description card for selected preset │
├──────────────────────────────────────┤
│ ⌬ STRUCTURE              [expand ▾] │
│ ◇ LIQUIDITY              [expand ▾] │
│ ▭ FAIR VALUE GAPS        [expand ▾] │
│ ▣ ORDER BLOCKS           [expand ▾] │
│ ◐ VISUALS                [expand ▾] │
│ ⚙ FILTERS                [expand ▾] │
│ ⚡ PERFORMANCE            [expand ▾] │
│ 🎓 LEARNING               [expand ▾] │
│ 🔔 ALERTS                 [expand ▾] │
│ 💾 PROFILES               [expand ▾] │
├──────────────────────────────────────┤
│ [Reset to preset]   [Save as profile]│ ← sticky footer
└──────────────────────────────────────┘
```

Each section is a single accordion row; only one open at a time on mobile to preserve scroll context.

### 2.3 Interaction rules

- Every toggle/slider live-applies (no Apply button) with **120 ms debounced** re-render.
- Every advanced control has an `(i)` info dot → opens a tiny popover with the beginner explanation (defined in §6).
- Long-press on a value chip = "Reset this field to preset default".
- Changing preset shows a confirm sheet if the current profile is `custom`: *"Replace your custom settings with Balanced preset?"* [Replace] [Cancel] [Save current first].
- The sheet height is capped at **88dvh** with safe-area padding (project rule).

---

## 3. Mobile Layout Rules

- Bottom sheet, single column, full width.
- Min touch target 44 px.
- Section headers: 16 sp semibold + icon + chevron, 56 px row height.
- Sliders: full-bleed with min/center/max labels and live numeric chip.
- Color pickers: 6-swatch grid + custom hex; opens in a sub-sheet, not inline.
- Glassmorphic surface, follows theme tokens (no hardcoded colors).
- Sticky header + sticky footer; body scrolls.
- Horizontal preset chip strip is **scroll-snap** with 8 px gutters.
- In landscape on mobile: split into 2-column flex (sections list ← left, content → right) per existing landscape pattern.

---

## 4. Section Specifications

### 4.1 Preset Configuration

Each preset object exposes: `id`, `label`, `description`, `recommendedTimeframes[]`, `experienceLevel`, `signalsIncluded[]`, `previewThumbId`, `toggles`, `advanced`.

| Preset | Level | TFs | Signals on | One-line description |
|---|---|---|---|---|
| **Beginner** | New | 15m, 1h, 4h | BOS, CHoCH | "Only the big structure shifts. Clean and easy." |
| **Balanced** ⭐ | Most users | 15m → 1D | BOS, CHoCH, FVG, Sweep | "Best mix of clarity and signal coverage." |
| **Advanced** | Experienced | Any | All 7 categories | "Every concept on. Dense but complete." |
| **Scalping** | Experienced | 1m, 3m, 5m | BOS, CHoCH, FVG, Sweep | "Tight zones, high sensitivity for fast charts." |
| **Swing** | Intermediate+ | 1h, 4h, 1D, 1W | BOS, CHoCH, Bull/Bear OB | "Bigger structure for multi-day moves." |

Preview thumb: a tiny rendered chart snippet (static SVG) showing what the chart will look like with that preset.

Behavior: tapping a preset chip applies its full recipe atomically; selection persists per `symbol:timeframe` scope and globally as default (already supported in `smcStorage`).

---

### 4.2 Structure Settings

#### Break of Structure (BOS)

| Field | Type | Default (Balanced) | Notes |
|---|---|---|---|
| Enable BOS | toggle | ON | Master |
| BOS Sensitivity | segmented (Low / Med / High) | Med | Maps to swing lookback 5 / 3 / 2 |
| BOS Confirmation Type | segmented (Wick / Close / Both) | Close | Wick = high/low pierces level; Close = candle body close beyond; Both = both required |
| Show Labels | toggle | ON | "BOS↑" / "BOS↓" tags at break |
| Label Size | segmented (S / M / L) | M | 10 / 12 / 14 sp |
| Max BOS displayed | stepper 5–30 | 10 | Oldest pruned first |

**Logic – Confirmation Type**
- *Wick Break*: a candle's high (bull) or low (bear) prints beyond the prior swing level, regardless of close.
- *Candle Close*: the candle closes beyond the swing level. (Default — strongest signal.)
- *Both*: candle must both wick beyond and close beyond, on the same bar.

#### Change of Character (CHoCH)

| Field | Type | Default | Notes |
|---|---|---|---|
| Enable CHoCH | toggle | ON | |
| CHoCH Sensitivity | Low / Med / High | Med | Same lookback mapping as BOS |
| CHoCH Confirmation Method | Wick / Close / Both | Close | Same semantics |
| Show Labels | toggle | ON | "CHoCH" tag at shift |
| Label Size | S / M / L | M | |
| Max CHoCH displayed | stepper 4–20 | 8 | |

CHoCH differs from BOS: it's the **first** structural break in the opposite direction of the current trend. Detector continues to use paired pass over swings (already implemented).

---

### 4.3 Liquidity Settings

#### Liquidity Sweeps

| Field | Type | Default | Notes |
|---|---|---|---|
| Enable Sweeps | toggle | ON | |
| Sweep Sensitivity | Low / Med / High | Med | Buffer above swing: 0.05% / 0.03% / 0.015% |
| Minimum Sweep Size | slider 0.00–0.50% of price | 0.05% | Wick distance beyond level |
| Rejection Confirmation | toggle | ON | Candle must close back inside swept range |
| Volume Confirmation | toggle | OFF | Bar volume > 20-bar avg × 1.2 |
| Multi-Candle Confirmation | toggle | OFF | Next 1–2 candles close in rejection direction |
| Show Bullish Sweeps | toggle | ON | Sweep of prior low |
| Show Bearish Sweeps | toggle | ON | Sweep of prior high |
| Max Sweeps Displayed | stepper 5–25 | 10 | |

#### Equal Highs (EQH)

| Field | Type | Default | Notes |
|---|---|---|---|
| Enable EQH | toggle | ON in Balanced only via preset (OFF by default in BASIC tier) | |
| Min Matching Distance | slider 0.01%–0.20% | 0.05% | Two highs within tolerance qualify |
| Strength Filter | Low / Med / High | Med | Low = 2 matches, Med = 3, High = 4+ |

#### Equal Lows (EQL)
Same three fields, defaults identical to EQH, mirrors for lows.

---

### 4.4 Fair Value Gap (FVG) Settings

| Field | Type | Default | Notes |
|---|---|---|---|
| Enable FVG | toggle | ON | |
| FVG Sensitivity | Low / Med / High | Med | Lookback for swing context |
| Minimum Gap Size | slider 0.01%–1.00% of price | 0.05% | Already in `SmcAdvanced.fvgMinSizePct` |
| Gap Fill Tracking | toggle | ON | Marks mitigation when body trades through |
| Auto-hide Filled FVG | toggle | ON | Removes from chart once fully mitigated |
| Show Bullish FVG | toggle | ON | Gap above (close > prior-2 high) |
| Show Bearish FVG | toggle | ON | Gap below |
| Max FVG Displayed | stepper 3–20 | 6 | Newest kept |

Detection definition (3-candle): bullish FVG = candle[i].low > candle[i-2].high, with gap size ≥ min %. Mirror for bearish.

---

### 4.5 Order Block (OB) Settings

| Field | Type | Default | Notes |
|---|---|---|---|
| Enable Order Blocks | toggle | OFF in Balanced (avoid clutter) | |
| Show Bullish OB | toggle | ON | Last bearish candle before bullish BOS/CHoCH |
| Show Bearish OB | toggle | ON | Last bullish candle before bearish BOS/CHoCH |
| Minimum Strength | Low / Med / High | Med | Low = any qualifying candle; Med = body ≥ 50% of range; High = body ≥ 70% AND followed by ≥2-bar impulse |
| Volume Confirmation | toggle | OFF | OB candle volume > 1.3× 20-bar avg |
| Retest Confirmation | toggle | OFF | Only display once price returns into zone once |
| Auto-remove Broken Blocks | toggle | ON | Mitigated OB hidden |
| Max Blocks Displayed | stepper 3–15 | 6 | |

---

### 4.6 Visual Settings

**Labels**
- Show Labels — toggle (default ON)
- Label Size — S / M / L (default M)
- Label Opacity — slider 30–100% (default 90%)
- Compact Labels — toggle (default ON in Beginner/Scalping); shows icons only (no text)
- Show Tooltips — toggle (default ON); tap on signal to see details

**Colors** (all use design tokens by default; custom overrides stored per profile)

| Element | Default token | Customizable |
|---|---|---|
| BOS Bullish | `--smc-bull` (green) | yes |
| BOS Bearish | `--smc-bear` (red) | yes |
| CHoCH Bullish | `--smc-bull-alt` (teal) | yes |
| CHoCH Bearish | `--smc-bear-alt` (orange) | yes |
| Bullish Sweep | `--smc-sweep-bull` | yes |
| Bearish Sweep | `--smc-sweep-bear` | yes |
| Bullish FVG | `--smc-fvg-bull` (translucent green) | yes |
| Bearish FVG | `--smc-fvg-bear` (translucent red) | yes |
| Bullish OB | `--smc-ob-bull` | yes |
| Bearish OB | `--smc-ob-bear` | yes |

**Overlay Transparency**: Low (15%) / Medium (25%) / High (40%) fill alpha for zones. Default Medium.

**Zone Width**: Narrow / Medium / Wide — controls stroke thickness (1 / 1.5 / 2 px) and label padding.

---

### 4.7 Filter Settings

| Field | Type | Default | Notes |
|---|---|---|---|
| Minimum Confidence Score | slider 0–100 | 40 | Each signal carries computed score (see §7) |
| Ignore Weak Signals | toggle | ON | Drops anything below threshold |
| Show Only High-Probability Signals | toggle | OFF | Shortcut: sets threshold to 70 and locks slider |
| Multi-Timeframe Confirmation | Disabled / Optional / Required | Optional | See logic below |
| Higher-Timeframe Bias Filter | toggle | OFF | Only show signals aligned with HTF bias |

**MTF logic**
- *Disabled*: signals from current TF only.
- *Optional*: signals shown, but those also present on the next-higher TF get a ★ badge and +15 confidence.
- *Required*: only signals confirmed on the next-higher TF render.

**HTF Bias** (when on): the higher TF's most recent BOS direction defines bias. Bullish bias hides bearish OB / FVG / sweep signals on current TF.

---

### 4.8 Mobile Performance Settings

| Field | Type | Default | Effect |
|---|---|---|---|
| Performance Mode | Auto / Quality / Battery | Auto | Auto = detect device + battery |
| Maximum Signals on Chart | slider 10–80 | 40 | Hard cap across all categories |
| Auto-clean Old Signals | toggle | ON | Drop mitigated zones older than 200 bars |
| Reduce Overlay Density | toggle | OFF | Skip rendering signals offscreen + cull < 4 px wide zones |
| Simplified Rendering | toggle | OFF | Disable gradients, use solid fills only |
| Battery Saver Mode | toggle | OFF | Detection runs only on new bar close, not tick |

**Optimization strategy**
- Detector runs on a single Web Worker when total candles > 500.
- Per-section cap enforced after detection: BOS 10, CHoCH 8, Sweep 10, FVG 6, OB 6 → trimmed to newest by `time`.
- Re-detection is throttled to once per 250 ms while user is panning/zooming.
- When `Battery Saver` ON: recompute only when a new bar appears or when settings change.
- When `Performance Mode = Auto`: detect Android < 6 GB RAM → enables Reduce Density + Simplified Rendering automatically.

---

### 4.9 Learning Settings

| Field | Default | Behavior |
|---|---|---|
| Beginner Explanations | ON for Beginner preset, OFF otherwise | Adds short plain-English caption under each section header |
| Show Educational Tooltips | ON | Long-press a signal on chart opens an explainer card |
| Show "Why was this signal generated?" | ON | Tap signal → opens a card with the rule that triggered it (e.g. "Close above swing high at 24,580") |
| Auto Learning Cards | ON for Beginner only | First time each signal type appears on user's chart, a one-time dismissible card teaches the concept |

All copy must remain observational. Forbidden phrases: "buy", "sell", "enter", "exit", "target", "stop loss".

---

### 4.10 Alert Settings

Per signal type, three controls:

| Signal | Alert toggle | Direction filter | Min confidence override |
|---|---|---|---|
| BOS | OFF | Bull / Bear / Both | inherits global filter |
| CHoCH | OFF | Bull / Bear / Both | inherits |
| Liquidity Sweep | OFF | Bull / Bear / Both | inherits |
| FVG | OFF | Bull / Bear / Both | inherits |
| Order Block | OFF | Bull / Bear / Both | inherits |

**Alert Methods** (global): Push Notification / In-App Alert / Both. Default = In-App Alert.

**Alert logic**
- Alerts fire **once per signal id** — dedupe key = `${symbol}:${tf}:${signalId}`.
- Cooldown: minimum 30 s between alerts of the same category per symbol.
- Quiet hours: optional sub-toggle, default 22:00–07:00 local.
- Battery Saver mode suppresses push, keeps in-app.
- Copy template (compliance-safe):
  *"BULLISH BIAS observed on RELIANCE 15m — BOS at ₹2,845 (AI Insight, observational)."*
- All alerts include the disclaimer chip "Observational only — not advice".

---

### 4.11 Saved Profiles

Profile = `{ id, name, createdAt, updatedAt, scope: 'global'|'symbol:tf', toggles, advanced, colors, alerts, learning }`.

UX flow:

```
PROFILES section
├── Active profile pill: "Balanced (preset)" or "My Scalp v2 (custom)"
├── [+ Save current as new profile]   → name input sub-sheet
├── List of saved profiles
│   each row:
│   ├── Profile name + (preset|custom) tag + last used date
│   ├── Tap row → apply profile
│   └── ⋯ menu → Rename / Duplicate / Export / Delete
├── [⇪ Import profile]   → file picker (.json)
└── [↺ Reset to default Balanced]   → confirm dialog
```

- Max 10 saved profiles per user (storage cap).
- Export: JSON file `algo-insight-smc-profile-<name>.json` containing schema version + profile body.
- Import: validates schema version, shows preview, applies on confirm.
- Reset: wipes custom profile, re-applies Balanced preset, keeps saved profiles intact.
- Storage: `smc_profiles_v1` key in localStorage (per project pattern), per-user when signed in (sync to backend deferred — Phase 2).

---

## 5. Default Balanced Profile (Recommended)

Exact values Lovable should ship as the default `Balanced` preset and as the app's first-run state.

```text
enabled: true
mode: preset
preset: balanced

toggles:
  bos:     true
  choch:   true
  fvg:     true
  sweep:   true
  equalHL: false
  obBull:  false
  obBear:  false

structure:
  bos.sensitivity:        med
  bos.confirmation:       close
  bos.showLabels:         true
  bos.labelSize:          M
  bos.max:                10
  choch.sensitivity:      med
  choch.confirmation:     close
  choch.showLabels:       true
  choch.labelSize:        M
  choch.max:              8

liquidity:
  sweep.sensitivity:      med
  sweep.minSizePct:       0.05
  sweep.rejection:        true
  sweep.volume:           false
  sweep.multiCandle:      false
  sweep.showBull:         true
  sweep.showBear:         true
  sweep.max:              10
  eqh.enabled:            false
  eql.enabled:            false

fvg:
  sensitivity:            med
  minSizePct:             0.05
  fillTracking:           true
  autoHideFilled:         true
  showBull:               true
  showBear:               true
  max:                    6

orderBlocks:
  enabled:                false  (user opts in)
  showBull:               true
  showBear:               true
  minStrength:            med
  volume:                 false
  retest:                 false
  autoRemoveBroken:       true
  max:                    6

visuals:
  showLabels:             true
  labelSize:              M
  labelOpacity:           90
  compactLabels:          false
  showTooltips:           true
  overlayTransparency:    medium  (25% alpha)
  zoneWidth:              medium
  colors:                 design-token defaults (no overrides)

filters:
  minConfidence:          40
  ignoreWeak:             true
  onlyHighProb:           false
  mtf:                    optional
  htfBiasFilter:          false

performance:
  mode:                   auto
  maxSignals:             40
  autoCleanOld:           true
  reduceDensity:          false
  simplifiedRendering:    false
  batterySaver:           false

learning:
  beginnerExplanations:   false
  tooltips:               true
  whySignal:              true
  autoCards:              false

alerts:
  bos: off / choch: off / sweep: off / fvg: off / ob: off
  method: in-app
  cooldownSec: 30
  quietHours: { enabled: false, from: '22:00', to: '07:00' }
```

Caps enforced after detection (newest kept):
**10 BOS · 8 CHoCH · 10 Sweeps · 6 FVG · 6 Order Blocks** → matches the brief.

---

## 6. Beginner Explanations (UI Copy Library)

Short, observational, compliance-safe. One per setting `(i)` icon.

| Setting | Copy |
|---|---|
| BOS | "When price breaks past a recent swing point, marking a structural shift." |
| BOS Sensitivity | "Low = only big breaks. High = catches smaller ones too." |
| BOS Confirmation | "Wick = price tip pierces the level. Close = candle finishes beyond it. Both = strictest." |
| CHoCH | "The first break against the current trend — may signal a character change." |
| Liquidity Sweep | "A wick that grabs liquidity beyond a recent high or low, then reverses." |
| Sweep Sensitivity | "Higher = detects smaller stop-runs. Lower = only obvious sweeps." |
| Equal Highs / Lows | "Multiple touches at nearly the same price — often a liquidity pool." |
| FVG | "A three-candle imbalance where price moved so fast it left a gap." |
| Min Gap Size | "Filters out tiny gaps that may be noise." |
| Order Block | "The last opposite-color candle before a strong break — institutional footprint." |
| Min Confidence | "Each signal gets a 0–100 score. Hide anything below this number." |
| MTF Confirmation | "Cross-check with the next higher timeframe before showing a signal." |
| HTF Bias Filter | "Only show signals that agree with the bigger picture trend." |
| Battery Saver | "Calculations run once per closed candle instead of every tick." |

All copy must end with neutral observation. Never imply action.

---

## 7. Advanced Logic Notes

**Confidence score (0–100)** — computed per signal, used by the filter slider:

```
score = base + bonuses, clamped 0..100

BOS / CHoCH base 50
  + 10 if candle close ≥ 1× ATR(14) beyond level
  + 10 if volume > 1.2× avg
  + 15 if MTF aligned
  + 10 if HTF bias aligned
  - 10 if wick-only break (when confirmation = Wick)

Sweep base 50
  + 15 if rejection close back inside range
  + 10 if volume > 1.3× avg
  + 10 if next 1–2 candles close in rejection direction
  + 5  if at equal-highs/lows cluster

FVG base 40
  + 20 if gap size ≥ 2× minSizePct
  + 10 if formed during impulse (≥3 same-color candles)
  + 10 if untouched after N bars (freshness)

OB base 50
  + 15 if body ≥ 70% of range
  + 10 if volume > 1.3× avg
  + 15 if followed by ≥ 2-bar impulse > 1× ATR
  + 10 if retest confirmed
```

**Detector contract** — extend `SmcResult` with `confidence: number` per signal; renderer reads this for opacity weighting (high confidence = full opacity, low = dimmed).

---

## 8. Storage & Scope

- Keys (extends current `smc_settings_v1` pattern):
  - `smc_settings_v1::default` — global default
  - `smc_settings_v1::<symbol>:<timeframe>` — per chart
  - `smc_profiles_v1` — saved profiles array
- Profile schema version: `1`. Bump on breaking changes.
- All settings merged with defaults on load (forward-compatible).

---

## 9. Acceptance Checklist (for Lovable build)

1. Bottom sheet opens from SMC tile gear icon, sticky enable toggle.
2. Preset chips apply atomic recipes; editing flips to `custom` with chip indicator.
3. All Tier 1 controls visible without scrolling past one section; Tier 2/3 collapsed.
4. Every advanced control has `(i)` tooltip with copy from §6.
5. Defaults match §5 exactly on first install.
6. Caps enforced: 10 BOS / 8 CHoCH / 10 Sweeps / 6 FVG / 6 OB.
7. No SMC copy contains buy / sell / enter / exit / target / stop loss.
8. Sheet respects 88dvh + safe-area; landscape uses split layout.
9. Profiles: create / rename / duplicate / export / import / delete / reset; max 10.
10. Alerts dedupe by signal id, 30 s cooldown, compliance footer present.
11. Battery saver gates re-detection to bar-close.
12. All colors via design tokens; user overrides stored on profile, not in components.

This specification is complete and ready for direct implementation.
