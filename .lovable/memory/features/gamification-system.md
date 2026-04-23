---
name: Gamification System
description: XP/Level/Achievement system with 100 levels, 48 achievements, celebration modals, and profile page
type: feature
---
The gamification system provides Duolingo-style progression:
- **100 levels** with exponential XP curve (50 * level^1.5)
- **Tags**: Beginner → Rookie → Amateur → Intermediate → Pro → Expert → Legend
- **48 achievements** across 4 categories: Trading (14), Market (5), Learning (5), Features (24)
- **New achievements include**: SIP creation, drawing tools, indicators, price alerts, fullscreen mode, explain chart, CSV export, strategy saving, daily missions completed, stock viewing milestones
- **XP rewards**: Trade +10, AI Insight +8, Backtest +15, Learning +20, Watchlist +5
- **CelebrationModal**: Full-screen overlay with glow, haptic feedback, auto-dismiss 4s
- **ProfilePage** at `/profile`: Level card, XP bar, tag badge, achievement grid
- **GamificationContext**: Wraps app, provides awardXP() and unlockAchievement()
- **DB tables**: `user_levels` (xp, level, tag), `user_achievements` (achievement_id)
- **Tracking**: New stats tracked via localStorage keys: drawing_uses, indicator_uses, sip_count, strategy_uses, export_uses, price_alert_count, fullscreen_uses, explain_chart_uses, stocks_viewed_count, missions_completed
- Integrated into TradeBottomSheet (trade XP + trade count achievements) and AISignals (insight usage)
