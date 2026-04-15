---
name: Gamification System
description: XP/Level/Achievement system with 100 levels, 20 achievements, celebration modals, and profile page
type: feature
---
The gamification system provides Duolingo-style progression:
- **100 levels** with exponential XP curve (50 * level^1.5)
- **Tags**: Beginner → Rookie → Amateur → Intermediate → Pro → Expert → Legend
- **20 achievements** across 4 categories: Trading, Market, Learning, Features
- **XP rewards**: Trade +10, AI Insight +8, Backtest +15, Learning +20, Watchlist +5
- **CelebrationModal**: Full-screen overlay with glow, haptic feedback, auto-dismiss 4s
- **ProfilePage** at `/profile`: Level card, XP bar, tag badge, achievement grid
- **GamificationContext**: Wraps app, provides awardXP() and unlockAchievement()
- **DB tables**: `user_levels` (xp, level, tag), `user_achievements` (achievement_id)
- Integrated into TradeBottomSheet (trade XP + trade count achievements) and AISignals (insight usage)
