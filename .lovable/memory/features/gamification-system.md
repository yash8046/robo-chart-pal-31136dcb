---
name: Gamification System
description: XP/Level/Achievement system with infinite levels, 48 achievements, celebration modals, and profile page
type: feature
---
The gamification system provides PUBG/Free Fire-style infinite progression:
- **Infinite levels** with progressive XP curve (50 * level^1.5), NO cap
- **Tags**: Beginner → Rookie → Amateur → Intermediate → Pro → Expert → Master → Grandmaster → Mythic → Immortal
- **48 achievements** across 4 categories: Trading (14), Market (5), Learning (5), Features (24)
- **XP rewards**: Trade +10, AI Insight +8, Backtest +15, Learning +20, Watchlist +5
- **CelebrationModal**: Full-screen overlay with glow, haptic feedback, auto-dismiss 4s
- **ProfilePage** at `/profile`: Level card, XP bar, tag badge, achievement grid
- **GamificationContext**: Wraps app, provides awardXP() and unlockAchievement()
- **DB tables**: `user_levels` (xp, level, tag), `user_achievements` (achievement_id)
- **DB function `award_xp`**: Server-side atomic XP+level calculation, infinite levels, no cap
- **Dynamic milestones**: Every 50 levels beyond 200
- **Tracking**: Stats tracked via localStorage keys: drawing_uses, indicator_uses, sip_count, strategy_uses, export_uses, price_alert_count, fullscreen_uses, explain_chart_uses, stocks_viewed_count, missions_completed
