/**
 * Gamification Engine — Levels, XP, Achievements, Tags
 * Premium fintech progression system (Groww + Duolingo hybrid)
 */

// ─── XP Rewards per Action ───
export const XP_REWARDS = {
  TRADE_EXECUTED: 10,
  FIRST_TRADE: 50,
  PROFIT_MILESTONE_10K: 50,
  PROFIT_MILESTONE_1L: 100,
  PROFIT_MILESTONE_10L: 200,
  AI_INSIGHT_USED: 8,
  BACKTEST_USED: 15,
  LEARNING_COMPLETED: 20,
  WATCHLIST_ADD: 5,
  US_MARKET_TRADE: 15,
  DAILY_LOGIN: 5,
  WIN_STREAK_3: 30,
  WIN_STREAK_5: 60,
  WIN_STREAK_10: 120,
} as const;

export type XPAction = keyof typeof XP_REWARDS;

// ─── Level Thresholds (1–100) ───
// Exponential curve: each level needs progressively more XP
function generateLevelThresholds(): number[] {
  const thresholds: number[] = [0]; // Level 1 = 0 XP
  for (let i = 1; i <= 100; i++) {
    // Smooth curve: starts easy, gets harder
    const xp = Math.floor(50 * Math.pow(i, 1.5));
    thresholds.push(xp);
  }
  return thresholds;
}

export const LEVEL_THRESHOLDS = generateLevelThresholds();

export function getLevelFromXP(xp: number): number {
  for (let i = LEVEL_THRESHOLDS.length - 1; i >= 0; i--) {
    if (xp >= LEVEL_THRESHOLDS[i]) return i;
  }
  return 1;
}

export function getXPForNextLevel(level: number): number {
  if (level >= 100) return LEVEL_THRESHOLDS[100];
  return LEVEL_THRESHOLDS[level + 1];
}

export function getXPProgress(xp: number, level: number): number {
  if (level >= 100) return 100;
  const currentThreshold = LEVEL_THRESHOLDS[level];
  const nextThreshold = LEVEL_THRESHOLDS[level + 1];
  const progress = ((xp - currentThreshold) / (nextThreshold - currentThreshold)) * 100;
  return Math.min(100, Math.max(0, progress));
}

// ─── Tags ───
export type UserTag = 'Beginner' | 'Rookie' | 'Amateur' | 'Intermediate' | 'Pro' | 'Expert' | 'Legend';

export const TAG_LEVELS: { tag: UserTag; minLevel: number }[] = [
  { tag: 'Beginner', minLevel: 1 },
  { tag: 'Rookie', minLevel: 5 },
  { tag: 'Amateur', minLevel: 15 },
  { tag: 'Intermediate', minLevel: 30 },
  { tag: 'Pro', minLevel: 50 },
  { tag: 'Expert', minLevel: 75 },
  { tag: 'Legend', minLevel: 95 },
];

export interface SpecialTag {
  id: string;
  label: string;
  condition: string;
}

export const SPECIAL_TAGS: SpecialTag[] = [
  { id: 'us_explorer', label: 'US Market Explorer', condition: 'Trade in US market' },
  { id: 'ai_trader', label: 'AI Trader', condition: 'Use AI insights 10 times' },
  { id: 'consistent', label: 'Consistent Trader', condition: '5 win streak' },
  { id: 'risk_master', label: 'Risk Master', condition: 'Reach Level 50' },
  { id: 'backtester', label: 'Strategist', condition: 'Use backtest 5 times' },
];

export function getTagForLevel(level: number): UserTag {
  let tag: UserTag = 'Beginner';
  for (const t of TAG_LEVELS) {
    if (level >= t.minLevel) tag = t.tag;
  }
  return tag;
}

// ─── Achievements ───
export type AchievementCategory = 'trading' | 'market' | 'learning' | 'features';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  icon: string; // emoji
  xpReward: number;
}

export const ACHIEVEMENTS: Achievement[] = [
  // Trading
  { id: 'first_trade', title: 'First Steps', description: 'Complete your first trade', category: 'trading', icon: '🚀', xpReward: 50 },
  { id: 'trades_10', title: '10 Trades', description: 'Execute 10 trades', category: 'trading', icon: '📊', xpReward: 30 },
  { id: 'trades_50', title: 'Active Trader', description: 'Execute 50 trades', category: 'trading', icon: '⚡', xpReward: 80 },
  { id: 'trades_100', title: 'Century', description: 'Execute 100 trades', category: 'trading', icon: '💯', xpReward: 150 },
  { id: 'profit_10k', title: 'First ₹10K', description: 'Reach ₹10,000 profit', category: 'trading', icon: '💰', xpReward: 50 },
  { id: 'profit_1l', title: 'Lakhpati', description: 'Reach ₹1,00,000 profit', category: 'trading', icon: '🏆', xpReward: 100 },
  { id: 'profit_10l', title: 'Millionaire', description: 'Reach ₹10,00,000 profit', category: 'trading', icon: '👑', xpReward: 200 },
  { id: 'win_streak_3', title: 'On a Roll', description: '3 winning trades in a row', category: 'trading', icon: '🔥', xpReward: 30 },
  { id: 'win_streak_5', title: 'Hot Streak', description: '5 winning trades in a row', category: 'trading', icon: '🌟', xpReward: 60 },
  
  // Market
  { id: 'us_first_trade', title: 'Global Trader', description: 'Make your first US market trade', category: 'market', icon: '🌎', xpReward: 40 },
  { id: 'multi_market', title: 'Multi-Market', description: 'Trade in both Indian & US markets', category: 'market', icon: '🗺️', xpReward: 60 },
  { id: 'crypto_trader', title: 'Crypto Explorer', description: 'Make a crypto trade', category: 'market', icon: '₿', xpReward: 40 },
  
  // Learning
  { id: 'learn_rsi', title: 'RSI Scholar', description: 'Learn about RSI indicator', category: 'learning', icon: '📈', xpReward: 20 },
  { id: 'learn_ema', title: 'EMA Expert', description: 'Learn about EMA indicator', category: 'learning', icon: '📉', xpReward: 20 },
  { id: 'learn_5', title: 'Knowledge Seeker', description: 'Complete 5 learning concepts', category: 'learning', icon: '🧠', xpReward: 50 },
  { id: 'learn_10', title: 'Market Scholar', description: 'Complete 10 learning concepts', category: 'learning', icon: '🎓', xpReward: 100 },
  
  // Features
  { id: 'used_backtest', title: 'Time Traveler', description: 'Use backtesting for the first time', category: 'features', icon: '⏳', xpReward: 30 },
  { id: 'ai_5', title: 'AI Curious', description: 'Use AI insights 5 times', category: 'features', icon: '🤖', xpReward: 30 },
  { id: 'ai_10', title: 'AI Power User', description: 'Use AI insights 10 times', category: 'features', icon: '✨', xpReward: 60 },
  { id: 'watchlist_5', title: 'Watchful Eye', description: 'Add 5 stocks to watchlist', category: 'features', icon: '👁️', xpReward: 20 },
];

export function getAchievementById(id: string): Achievement | undefined {
  return ACHIEVEMENTS.find(a => a.id === id);
}

// ─── Level Milestones (celebration messages) ───
export function getLevelMilestoneMessage(level: number): string | null {
  const milestones: Record<number, string> = {
    2: 'Trading Journey Started',
    5: 'Getting the Hang of It',
    10: 'Serious Trader',
    15: 'Market Navigator',
    20: 'Quarter Century',
    25: 'Silver Trader',
    30: 'Experienced',
    40: 'Veteran',
    50: 'Half Century — Pro Status',
    60: 'Market Master',
    75: 'Elite Trader',
    90: 'Almost Legend',
    100: 'LEGEND — Max Level!',
  };
  return milestones[level] || null;
}
