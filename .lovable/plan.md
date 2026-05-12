# Algo Bot — Floating AI Trading Copilot

A premium floating AI assistant for AlgoInsight that analyzes the user's paper portfolio, detects red flags, generates reports, and answers trading questions — fully integrated with the existing credit system, Lovable AI Gateway, and compliance rules (non-advisory, "AI Insight" labelling, INR conversion already enforced).

## Scope of this plan

This is a large feature. To ship something stable and high-quality, I'll deliver it in **two phases**. This plan covers **Phase 1 (the full chat experience + core AI features)**. Phase 2 (PDF report export, voice input, draggable bubble) will follow once Phase 1 is approved and working.

---

## Phase 1 — Deliverables

### 1. Floating "Algo Bot" Bubble
- New component `src/components/AlgoBot/AlgoBotBubble.tsx`
- Fixed bottom-right (above the mobile bottom nav, respects safe-area-inset-bottom)
- Circular 56px bubble: glassmorphic dark bg, neon-cyan ring, animated pulse glow
- Unread red dot when there are new proactive insights
- Hover scale + tap-bounce (Framer Motion)
- Hidden on `/auth`, `/charts` fullscreen, and during onboarding tour
- Mounted globally in `App.tsx`

### 2. Chat Panel
- New component `src/components/AlgoBot/AlgoBotPanel.tsx`
- Slides up from bottom as a bottom-sheet on mobile, side-panel on desktop
- Header: Algo Bot avatar + name, credit balance pill, minimize/close
- Disclaimer strip at top (compliance)
- Quick-action chips row (horizontally scrollable):
  Analyze Portfolio · Detect Red Flags · Weak Stocks · Diversification · Explain Today's Loss · Best Trade · Risk Breakdown · Market Mood · Trading Psychology
- Message list with markdown rendering (`react-markdown` already in repo if available, else add)
- Rich message types: text, portfolio-card, red-flag-card, insight-card, mini-chart-card
- Typing indicator + skeletons
- Composer with send button + estimated credit cost preview
- Confirmation modal for 3-credit actions (reuses `CreditConfirmPopup`)

### 3. Backend — Edge Function `algo-bot`
- New `supabase/functions/algo-bot/index.ts`
- Streams responses via Lovable AI Gateway (`google/gemini-3-flash-preview` default; `google/gemini-2.5-pro` for advanced reports)
- Three intent modes routed by client `mode` param:
  - `chat` (1 credit) — general Q&A, education
  - `analyze` (2 credits) — portfolio health, single-stock analysis, trend/risk
  - `report` (3 credits) — full portfolio report, red-flag scan, multi-stock compare
- Receives portfolio context (positions, P&L, cash, region) from client each call (avoids server fetch latency)
- Validates JWT, deducts credits via existing `manage-credits` function (server-to-server invoke), returns 402 on insufficient
- System prompt enforces: non-advisory tone, "LONG/SHORT" not "Buy/Sell", INR formatting, no profit guarantees, "AI Insight" label
- Tool-calling for structured outputs when generating analysis cards (returns JSON: `{type:'red_flag'|'insight'|'health', ...}`)
- SSE streaming for chat mode

### 4. Portfolio Context Builder
- New `src/lib/algoBotContext.ts`
- Aggregates from existing stores (`tradingStore`, `cryptoStore`):
  - Positions (symbol, qty, avg, current, P&L, % change)
  - Sector concentration (uses existing logo/sector data where available)
  - Cash, total equity, day P&L, total P&L
  - Region (India/US), watchlist size
- Returns a compact JSON blob (~1.5KB) injected into every AI call

### 5. Red-Flag Heuristics (client-side pre-pass)
- New `src/lib/redFlagDetector.ts`
- Pure-TS rules to flag without AI cost:
  - Position > 25% of portfolio (overexposure)
  - >60% in one sector (concentration)
  - Single position loss > 15%
  - Holding with intraday volatility > 8% (uses existing OHLC)
  - Cash < 5% (over-leveraged)
- Output feeds into AI prompt for explanation/elaboration

### 6. Credit Integration
- Reuses existing `useCredits()` hook
- Header pill shows live balance with pulse animation when low
- Cost preview next to send button: "1 cr" / "2 cr" / "3 cr"
- Confirmation popup for 3-cr actions
- Daily free quota already enforced by `manage-credits`

### 7. Chat Memory
- localStorage-scoped per user (`u:{userId}:algobot:history`) — last 30 messages
- Session context (last analysis result) kept in component state
- Conversation history sent with every chat call (capped at last 8 turns)

### 8. Quick Action Handlers
Each quick-action chip triggers a pre-built prompt + mode:
- "Analyze My Portfolio" → `mode=analyze`, sends full context, expects health-card response
- "Detect Red Flags" → `mode=analyze`, runs heuristics first, asks AI to explain top 3
- "Explain Today's Loss" → `mode=chat`, attaches day P&L breakdown
- etc.

### 9. Compliance
- Persistent disclaimer at panel top
- All AI responses prefixed/suffixed with "AI Insight — educational only"
- System prompt forbids "guaranteed", "will profit", "buy now"
- Uses LONG/SHORT terminology

### 10. Styling
- Reuses existing semantic tokens (`--primary`, `--background`, glassmorphic patterns from `glass-popup.tsx`)
- Neon accent: `hsl(var(--primary))` glow with box-shadow
- All Tailwind, no inline color hex (per design system rules)
- Respects light/dark via existing CSS variables

---

## Phase 2 (after Phase 1 ships)
- PDF report download (uses pdf skill)
- Voice input via Web Speech API + Capacitor Speech Recognition
- Draggable bubble with position persistence
- Recharts mini-charts inside messages
- Proactive notifications (unread dot triggers from background red-flag scans)

---

## Files to be created
- `src/components/AlgoBot/AlgoBotBubble.tsx`
- `src/components/AlgoBot/AlgoBotPanel.tsx`
- `src/components/AlgoBot/MessageBubble.tsx`
- `src/components/AlgoBot/QuickActions.tsx`
- `src/components/AlgoBot/cards/PortfolioHealthCard.tsx`
- `src/components/AlgoBot/cards/RedFlagCard.tsx`
- `src/components/AlgoBot/cards/InsightCard.tsx`
- `src/hooks/useAlgoBot.ts` (chat state + streaming)
- `src/lib/algoBotContext.ts`
- `src/lib/redFlagDetector.ts`
- `supabase/functions/algo-bot/index.ts`

## Files to be modified
- `src/App.tsx` — mount `<AlgoBotBubble />` globally
- `package.json` — add `react-markdown` if not present

## Technical notes
- Streaming via SSE pattern from the Lovable AI guide
- Default model: `google/gemini-3-flash-preview`; reports use `google/gemini-2.5-pro`
- Credits deducted server-side **before** streaming to prevent abuse
- No new DB tables (chat history is localStorage); can be migrated to Supabase later if user wants cross-device history
- INR conversion uses existing `exchangeRate.ts`

---

**Estimated scope**: ~1,200 lines of new code, 1 new edge function, 0 DB migrations.

Approve to proceed with Phase 1 implementation.
