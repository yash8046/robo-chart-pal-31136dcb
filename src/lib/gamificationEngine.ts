/**
 * Gamification Engine — Levels, XP, Achievements, Tags
 * Premium fintech progression system (the upstream + Duolingo hybrid)
 */

// ─── XP Rewards per Action ───
export const XP_REWARDS = {
  TRADE_EXECUTED: 10,
  FIRST_TRADE: 50,
  FIRST_TRADE_OF_DAY: 15,
  PROFIT_MILESTONE_10K: 50,
  PROFIT_MILESTONE_1L: 100,
  PROFIT_MILESTONE_10L: 200,
  AI_INSIGHT_USED: 8,
  JOURNAL_REVIEWED: 8,
  BACKTEST_USED: 15,
  LEARNING_COMPLETED: 20,
  WATCHLIST_ADD: 5,
  US_MARKET_TRADE: 15,
  DAILY_LOGIN: 5,
  WIN_STREAK_3: 30,
  WIN_STREAK_5: 60,
  WIN_STREAK_10: 120,
  VIEW_STOCK_DETAIL: 0,
  USE_INDICATOR: 0,
  SAVE_STRATEGY: 20,
  FNO_TRADE: 10,
  FNO_STRATEGY_ADDED: 20,
  FNO_PROFIT_SQUARE_OFF: 15,
  FNO_PAYOFF_ANALYZED: 8,
  DAILY_MISSION_COMPLETE: 0, // XP comes from mission itself
} as const;

export type XPAction = keyof typeof XP_REWARDS;

// ─── Daily XP Caps ───
export const DAILY_CAPS: Partial<Record<XPAction, number>> = {
  WATCHLIST_ADD: 5,
  AI_INSIGHT_USED: 10,
  JOURNAL_REVIEWED: 5,
  FNO_TRADE: 10,
  FNO_STRATEGY_ADDED: 5,
  FNO_PROFIT_SQUARE_OFF: 5,
  FNO_PAYOFF_ANALYZED: 5,
};

// ─── Streak Rewards ───
export const STREAK_REWARDS: Record<number, number> = {
  1: 5,
  2: 10,
  3: 15,
  5: 25,
  7: 50,
  14: 100,
  30: 200,
};

export function getStreakXP(day: number): number {
  // Find the highest matching milestone
  let xp = 5; // base
  for (const [milestone, reward] of Object.entries(STREAK_REWARDS)) {
    if (day >= Number(milestone)) xp = reward;
  }
  return xp;
}

// ─── Daily Mission Templates ───
export interface MissionTemplate {
  id: string;
  title: string;
  description: string;
  target: number;
  xpReward: number;
  trackAction: string; // action key to track
}

export const MISSION_POOL: MissionTemplate[] = [
  { id: 'trade_2', title: 'Active Trader', description: 'Execute 2 trades today', target: 2, xpReward: 20, trackAction: 'TRADE_EXECUTED' },
  { id: 'trade_5', title: 'Power Trader', description: 'Execute 5 trades today', target: 5, xpReward: 40, trackAction: 'TRADE_EXECUTED' },
  { id: 'ai_3', title: 'AI Explorer', description: 'Use AI insight 3 times', target: 3, xpReward: 15, trackAction: 'AI_INSIGHT_USED' },
  { id: 'ai_5', title: 'Signal Hunter', description: 'Use AI insight 5 times', target: 5, xpReward: 25, trackAction: 'AI_INSIGHT_USED' },
  { id: 'backtest_1', title: 'Time Machine', description: 'Run 1 backtest today', target: 1, xpReward: 20, trackAction: 'BACKTEST_USED' },
  { id: 'backtest_2', title: 'Strategy Tester', description: 'Run 2 backtests today', target: 2, xpReward: 30, trackAction: 'BACKTEST_USED' },
  { id: 'watchlist_1', title: 'Quick Add', description: 'Add 1 stock to watchlist', target: 1, xpReward: 8, trackAction: 'WATCHLIST_ADD' },
  { id: 'watchlist_3', title: 'Watchful Eye', description: 'Add 3 stocks to watchlist', target: 3, xpReward: 12, trackAction: 'WATCHLIST_ADD' },
  { id: 'view_5', title: 'Market Scout', description: 'View 5 stock details', target: 5, xpReward: 10, trackAction: 'VIEW_STOCK_DETAIL' },
  { id: 'view_8', title: 'Deep Scanner', description: 'View 8 stock details', target: 8, xpReward: 18, trackAction: 'VIEW_STOCK_DETAIL' },
  { id: 'indicator_2', title: 'Chart Analyst', description: 'Use 2 chart indicators', target: 2, xpReward: 15, trackAction: 'USE_INDICATOR' },
  { id: 'indicator_4', title: 'Indicator Pro', description: 'Use 4 chart indicators', target: 4, xpReward: 25, trackAction: 'USE_INDICATOR' },
];

function scoreMission(seed: string, mission: MissionTemplate, index: number) {
  let hash = 2166136261;
  const input = `${seed}:${mission.id}:${mission.trackAction}:${index}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  let mixed = (hash + index * 2654435761) >>> 0;
  mixed = (mixed + 0x6D2B79F5) >>> 0;
  let t = Math.imul(mixed ^ (mixed >>> 15), 1 | mixed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function pickDailyMissions(
  seed: string,
  count = 3,
  excludeMissionIds: string[] = [],
  excludeTrackActions: string[] = []
): MissionTemplate[] {
  const ranked = MISSION_POOL
    .map((mission, index) => ({ mission, score: scoreMission(seed, mission, index) }))
    .sort((a, b) => a.score - b.score)
    .map((entry) => entry.mission);

  const excludedMissionIds = new Set(excludeMissionIds);
  const excludedTrackActions = new Set(excludeTrackActions);
  const selected: MissionTemplate[] = [];
  const usedTrackActions = new Set<string>();

  for (const mission of ranked) {
    if (excludedMissionIds.has(mission.id)) continue;
    if (excludedTrackActions.has(mission.trackAction)) continue;
    if (usedTrackActions.has(mission.trackAction)) continue;
    selected.push(mission);
    usedTrackActions.add(mission.trackAction);
    if (selected.length === count) return selected;
  }

  for (const mission of ranked) {
    if (excludedMissionIds.has(mission.id)) continue;
    if (usedTrackActions.has(mission.trackAction)) continue;
    selected.push(mission);
    usedTrackActions.add(mission.trackAction);
    if (selected.length === count) return selected;
  }

  for (const mission of ranked) {
    if (selected.some((item) => item.id === mission.id)) continue;
    selected.push(mission);
    if (selected.length === count) break;
  }

  return selected;
}

// ─── Level Thresholds (infinite — computed on the fly) ───
export function getThresholdForLevel(level: number): number {
  if (level <= 0) return 0;
  return Math.floor(50 * Math.pow(level, 1.5));
}

export function getLevelFromXP(xp: number): number {
  const normalizedXP = Math.max(0, xp);
  let level = 1;
  while (normalizedXP >= getThresholdForLevel(level)) {
    level++;
  }
  return Math.max(1, level);
}

export function getXPForNextLevel(level: number): number {
  const normalizedLevel = Math.max(1, level);
  const currentThreshold = normalizedLevel <= 1 ? 0 : getThresholdForLevel(normalizedLevel - 1);
  const nextThreshold = getThresholdForLevel(normalizedLevel);
  return Math.max(0, nextThreshold - currentThreshold);
}

export function getXPProgress(xp: number, level: number): number {
  const normalizedXP = Math.max(0, xp);
  const derivedLevel = getLevelFromXP(normalizedXP);
  const safeLevel = Math.max(1, Math.min(level, derivedLevel));
  const currentThreshold = safeLevel <= 1 ? 0 : getThresholdForLevel(safeLevel - 1);
  const nextThreshold = getThresholdForLevel(safeLevel);
  if (nextThreshold <= currentThreshold) return 100;
  const progress = ((normalizedXP - currentThreshold) / (nextThreshold - currentThreshold)) * 100;
  return Math.min(100, Math.max(0, progress));
}

// ─── Tags (infinite tiers like PUBG / Free Fire) ───
export type UserTag = 'Beginner' | 'Rookie' | 'Amateur' | 'Intermediate' | 'Pro' | 'Expert' | 'Master' | 'Grandmaster' | 'Mythic' | 'Immortal';

export const TAG_LEVELS: { tag: UserTag; minLevel: number }[] = [
  { tag: 'Beginner', minLevel: 1 },
  { tag: 'Rookie', minLevel: 3 },
  { tag: 'Amateur', minLevel: 8 },
  { tag: 'Intermediate', minLevel: 15 },
  { tag: 'Pro', minLevel: 30 },
  { tag: 'Expert', minLevel: 50 },
  { tag: 'Master', minLevel: 75 },
  { tag: 'Grandmaster', minLevel: 100 },
  { tag: 'Mythic', minLevel: 150 },
  { tag: 'Immortal', minLevel: 200 },
];

export const SPECIAL_TAGS: { id: string; label: string; condition: string }[] = [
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

// ─── Achievement Icons (lucide icon names) ───
export type AchievementCategory = 'trading' | 'market' | 'learning' | 'features';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  icon: string; // lucide icon name
  xpReward: number;
}

export const ACHIEVEMENTS: Achievement[] = [
  // ─── Trading (original + new) ───
  { id: 'first_trade', title: 'First Steps', description: 'Complete your first trade', category: 'trading', icon: 'rocket', xpReward: 50 },
  { id: 'trades_10', title: '10 Trades', description: 'Execute 10 trades', category: 'trading', icon: 'bar-chart-3', xpReward: 30 },
  { id: 'trades_50', title: 'Active Trader', description: 'Execute 50 trades', category: 'trading', icon: 'zap', xpReward: 80 },
  { id: 'trades_100', title: 'Century', description: 'Execute 100 trades', category: 'trading', icon: 'award', xpReward: 150 },
  { id: 'trades_250', title: 'Quarter Thousand', description: 'Execute 250 trades', category: 'trading', icon: 'target', xpReward: 200 },
  { id: 'trades_500', title: 'Half-K Trader', description: 'Execute 500 trades', category: 'trading', icon: 'swords', xpReward: 300 },
  { id: 'trades_1000', title: 'Thousand Club', description: 'Execute 1000 trades', category: 'trading', icon: 'medal', xpReward: 500 },
  { id: 'profit_10k', title: 'First ₹10K', description: 'Reach ₹10,000 profit', category: 'trading', icon: 'indian-rupee', xpReward: 50 },
  { id: 'profit_1l', title: 'Lakhpati', description: 'Reach ₹1,00,000 profit', category: 'trading', icon: 'trophy', xpReward: 100 },
  { id: 'profit_10l', title: 'Millionaire', description: 'Reach ₹10,00,000 profit', category: 'trading', icon: 'crown', xpReward: 200 },
  { id: 'win_streak_3', title: 'On a Roll', description: '3 winning trades in a row', category: 'trading', icon: 'flame', xpReward: 30 },
  { id: 'win_streak_5', title: 'Hot Streak', description: '5 winning trades in a row', category: 'trading', icon: 'sparkles', xpReward: 60 },
  { id: 'win_streak_10', title: 'Unstoppable', description: '10 winning trades in a row', category: 'trading', icon: 'shield-check', xpReward: 120 },
  { id: 'long_trade_10', title: 'Bull Run', description: 'Execute 10 long trades', category: 'trading', icon: 'arrow-up-circle', xpReward: 25 },
  { id: 'short_trade_10', title: 'Bear Attack', description: 'Execute 10 short trades', category: 'trading', icon: 'arrow-down-circle', xpReward: 25 },
  // ── New trading
  { id: 'long_trade_50', title: 'Bull Commander', description: 'Execute 50 long trades', category: 'trading', icon: 'rocket', xpReward: 80 },
  { id: 'short_trade_50', title: 'Bear General', description: 'Execute 50 short trades', category: 'trading', icon: 'shield', xpReward: 80 },
  { id: 'profit_50k', title: 'Half Lakh Hero', description: 'Reach ₹50,000 profit', category: 'trading', icon: 'banknote', xpReward: 80 },
  { id: 'profit_5l', title: 'Five Lakh Club', description: 'Reach ₹5,00,000 profit', category: 'trading', icon: 'gem', xpReward: 150 },
  { id: 'profit_1cr', title: 'Crorepati', description: 'Reach ₹1,00,00,000 profit', category: 'trading', icon: 'crown', xpReward: 600 },
  { id: 'win_streak_15', title: 'Unbeatable', description: '15 winning trades in a row', category: 'trading', icon: 'flame', xpReward: 250 },
  { id: 'comeback_kid', title: 'Comeback Kid', description: 'Recover from a losing streak with a winning trade', category: 'trading', icon: 'rotate-ccw', xpReward: 60 },
  { id: 'limit_order_first', title: 'Patient Trader', description: 'Place your first limit order', category: 'trading', icon: 'hourglass', xpReward: 25 },
  { id: 'limit_order_10', title: 'Order Maestro', description: 'Place 10 limit orders', category: 'trading', icon: 'list-ordered', xpReward: 60 },

  // ─── Market (original + new) ───
  { id: 'us_first_trade', title: 'Global Trader', description: 'Make your first US market trade', category: 'market', icon: 'globe', xpReward: 40 },
  { id: 'multi_market', title: 'Multi-Market', description: 'Trade in both Indian & US markets', category: 'market', icon: 'map', xpReward: 60 },
  { id: 'crypto_trader', title: 'Crypto Explorer', description: 'Make a crypto trade', category: 'market', icon: 'bitcoin', xpReward: 40 },
  { id: 'crypto_10', title: 'Crypto Regular', description: 'Make 10 crypto trades', category: 'market', icon: 'coins', xpReward: 60 },
  { id: 'us_trade_10', title: 'Wall Street Regular', description: 'Make 10 US market trades', category: 'market', icon: 'landmark', xpReward: 60 },
  // ── New market
  { id: 'crypto_50', title: 'Crypto Veteran', description: 'Make 50 crypto trades', category: 'market', icon: 'bitcoin', xpReward: 120 },
  { id: 'us_trade_50', title: 'Wall Street Pro', description: 'Make 50 US market trades', category: 'market', icon: 'landmark', xpReward: 120 },
  { id: 'three_markets', title: 'Triple Threat', description: 'Trade in Indian, US & Crypto markets', category: 'market', icon: 'compass', xpReward: 120 },
  { id: 'fundamentals_5', title: 'Fundamentalist', description: 'View fundamentals of 5 stocks', category: 'market', icon: 'book-open', xpReward: 30 },
  { id: 'fundamentals_25', title: 'Research Analyst', description: 'View fundamentals of 25 stocks', category: 'market', icon: 'file-search', xpReward: 80 },
  { id: 'fundamentals_info_5', title: 'Metric Learner', description: 'Read 5 stock fundamental metric guides', category: 'market', icon: 'circle-help', xpReward: 35 },
  { id: 'fundamentals_info_all', title: 'Fundamentals Scholar', description: 'Read every stock fundamental metric guide', category: 'market', icon: 'graduation-cap', xpReward: 80 },
  { id: 'crypto_views_10', title: 'Crypto Curious', description: 'View 10 different crypto pairs', category: 'market', icon: 'binary', xpReward: 30 },
  { id: 'mover_tap_5', title: 'Trend Spotter', description: 'Tap 5 top movers', category: 'market', icon: 'flame', xpReward: 25 },
  { id: 'region_switch', title: 'Globe Trotter', description: 'Switch between Indian & US markets', category: 'market', icon: 'globe-2', xpReward: 20 },
  { id: 'search_pro', title: 'Quick Finder', description: 'Use search 10 times', category: 'market', icon: 'search', xpReward: 25 },

  // ─── Learning (fixed + expanded) ───
  // NOTE: learn_5/10/all now count DISTINCT concepts viewed at least once (not "mastered").
  { id: 'learn_rsi', title: 'RSI Scholar', description: 'View the RSI indicator info', category: 'learning', icon: 'trending-up', xpReward: 20 },
  { id: 'learn_ema', title: 'ADX Learner', description: 'View the ADX indicator info', category: 'learning', icon: 'activity', xpReward: 20 },
  { id: 'learn_5', title: 'Knowledge Seeker', description: 'View 5 different concepts', category: 'learning', icon: 'brain', xpReward: 50 },
  { id: 'learn_10', title: 'Market Scholar', description: 'View 10 different concepts', category: 'learning', icon: 'graduation-cap', xpReward: 100 },
  { id: 'learn_all', title: 'Master of Markets', description: 'View every concept at least once', category: 'learning', icon: 'book-open-check', xpReward: 200 },
  // ── New learning
  { id: 'concept_repeat', title: 'Revising Mind', description: 'Re-read any concept 3 times', category: 'learning', icon: 'repeat', xpReward: 25 },
  { id: 'pattern_view_first', title: 'Pattern Spotter', description: 'Inspect a candlestick pattern', category: 'learning', icon: 'shapes', xpReward: 20 },
  { id: 'pattern_view_10', title: 'Pattern Hunter', description: 'Inspect 10 candlestick patterns', category: 'learning', icon: 'shapes', xpReward: 50 },
  { id: 'strategy_info_3', title: 'Strategy Student', description: 'Read about 3 backtest strategies', category: 'learning', icon: 'lightbulb', xpReward: 30 },
  { id: 'strategy_info_all', title: 'Strategy Scholar', description: 'Read about every preset strategy', category: 'learning', icon: 'book-open-check', xpReward: 80 },
  { id: 'explain_chart_5', title: 'Chart Detective', description: 'Use Explain Chart 5 times', category: 'learning', icon: 'message-circle-question', xpReward: 50 },
  { id: 'explain_chart_25', title: 'Chart Linguist', description: 'Use Explain Chart 25 times', category: 'learning', icon: 'message-circle-question', xpReward: 120 },

  // ─── Features — Charts & Tools (original) ───
  { id: 'used_backtest', title: 'Time Traveler', description: 'Use backtesting for the first time', category: 'features', icon: 'timer', xpReward: 30 },
  { id: 'backtest_5', title: 'Strategy Scientist', description: 'Run 5 backtests', category: 'features', icon: 'flask-conical', xpReward: 50 },
  { id: 'backtest_20', title: 'Backtest Guru', description: 'Run 20 backtests', category: 'features', icon: 'test-tubes', xpReward: 100 },
  { id: 'ai_5', title: 'AI Curious', description: 'Use AI insights 5 times', category: 'features', icon: 'bot', xpReward: 30 },
  { id: 'ai_10', title: 'AI Power User', description: 'Use AI insights 10 times', category: 'features', icon: 'sparkle', xpReward: 60 },
  { id: 'ai_25', title: 'AI Analyst', description: 'Use AI insights 25 times', category: 'features', icon: 'brain-circuit', xpReward: 100 },
  { id: 'watchlist_5', title: 'Watchful Eye', description: 'Add 5 stocks to watchlist', category: 'features', icon: 'eye', xpReward: 20 },
  { id: 'watchlist_15', title: 'Market Tracker', description: 'Add 15 stocks to watchlist', category: 'features', icon: 'list-checks', xpReward: 40 },
  { id: 'streak_7', title: 'Weekly Warrior', description: '7-day login streak', category: 'features', icon: 'flame', xpReward: 50 },
  { id: 'streak_14', title: 'Dedicated Trader', description: '14-day login streak', category: 'features', icon: 'shield', xpReward: 100 },
  { id: 'streak_30', title: 'Monthly Master', description: '30-day login streak', category: 'features', icon: 'calendar-check', xpReward: 200 },
  { id: 'used_drawing', title: 'Chart Artist', description: 'Use a drawing tool on charts', category: 'features', icon: 'pencil-ruler', xpReward: 20 },
  { id: 'drawings_10', title: 'Technical Painter', description: 'Create 10 chart drawings', category: 'features', icon: 'pen-tool', xpReward: 40 },
  { id: 'used_indicator', title: 'Indicator Novice', description: 'Add your first chart indicator', category: 'features', icon: 'activity', xpReward: 15 },
  { id: 'indicators_5', title: 'Indicator Collector', description: 'Use 5 different indicators', category: 'features', icon: 'gauge', xpReward: 40 },
  { id: 'created_sip', title: 'SIP Starter', description: 'Create your first SIP plan', category: 'features', icon: 'calendar-plus', xpReward: 30 },
  { id: 'sip_3', title: 'Disciplined Investor', description: 'Create 3 SIP plans', category: 'features', icon: 'repeat', xpReward: 60 },
  { id: 'used_strategy', title: 'Strategy Crafter', description: 'Save a custom strategy', category: 'features', icon: 'puzzle', xpReward: 30 },
  { id: 'fno_first_trade', title: 'Derivatives Debut', description: 'Place your first F&O practice trade', category: 'features', icon: 'activity', xpReward: 30 },
  { id: 'fno_first_strategy', title: 'Multi-Leg Builder', description: 'Add your first multi-leg F&O strategy', category: 'features', icon: 'puzzle', xpReward: 40 },
  { id: 'fno_profit_squareoff', title: 'Green Square-Off', description: 'Square off an F&O practice position in profit', category: 'features', icon: 'gauge', xpReward: 30 },
  { id: 'fno_payoff_analyzed', title: 'Payoff Reader', description: 'Analyze an F&O strategy payoff with AI Insight', category: 'features', icon: 'sparkle', xpReward: 20 },
  { id: 'used_export', title: 'Data Exporter', description: 'Export trade data as CSV', category: 'features', icon: 'download', xpReward: 15 },
  { id: 'used_price_alert', title: 'Alert Setter', description: 'Set your first price alert', category: 'features', icon: 'bell-ring', xpReward: 15 },
  { id: 'alerts_5', title: 'Alert Pro', description: 'Set 5 price alerts', category: 'features', icon: 'bell-plus', xpReward: 30 },
  { id: 'used_fullscreen', title: 'Full Focus', description: 'Use fullscreen chart mode', category: 'features', icon: 'maximize', xpReward: 10 },
  { id: 'explain_chart', title: 'Chart Whisperer', description: 'Use Explain Chart feature', category: 'features', icon: 'message-circle-question', xpReward: 20 },
  { id: 'viewed_50_stocks', title: 'Stock Scanner', description: 'View 50 different stock details', category: 'features', icon: 'scan-search', xpReward: 50 },
  { id: 'mission_complete_10', title: 'Mission Accomplished', description: 'Complete 10 daily missions', category: 'features', icon: 'check-check', xpReward: 60 },
  // ── New features (engagement, customization, depth)
  { id: 'backtest_50', title: 'Quant Apprentice', description: 'Run 50 backtests', category: 'features', icon: 'flask-conical', xpReward: 200 },
  { id: 'backtest_100', title: 'Quant Master', description: 'Run 100 backtests', category: 'features', icon: 'atom', xpReward: 350 },
  { id: 'ai_50', title: 'AI Devotee', description: 'Use AI insights 50 times', category: 'features', icon: 'brain-circuit', xpReward: 200 },
  { id: 'ai_100', title: 'AI Maximalist', description: 'Use AI insights 100 times', category: 'features', icon: 'cpu', xpReward: 350 },
  { id: 'watchlist_30', title: 'Portfolio Architect', description: 'Add 30 stocks to watchlist', category: 'features', icon: 'list-tree', xpReward: 80 },
  { id: 'streak_60', title: 'Two-Month Trader', description: '60-day login streak', category: 'features', icon: 'flame', xpReward: 350 },
  { id: 'streak_100', title: 'Centurion Login', description: '100-day login streak', category: 'features', icon: 'crown', xpReward: 600 },
  { id: 'drawings_50', title: 'Chart Sculptor', description: 'Create 50 chart drawings', category: 'features', icon: 'palette', xpReward: 100 },
  { id: 'indicators_10', title: 'Indicator Master', description: 'Use 10 different indicators', category: 'features', icon: 'gauge', xpReward: 80 },
  { id: 'sip_executed_first', title: 'First SIP Executed', description: 'Have a SIP execution complete', category: 'features', icon: 'check', xpReward: 30 },
  { id: 'sip_executed_10', title: 'SIP Habit', description: 'Complete 10 SIP executions', category: 'features', icon: 'calendar-check', xpReward: 80 },
  { id: 'strategy_3', title: 'Strategy Library', description: 'Save 3 custom strategies', category: 'features', icon: 'library', xpReward: 60 },
  { id: 'export_5', title: 'Data Hoarder', description: 'Export data 5 times', category: 'features', icon: 'database', xpReward: 40 },
  { id: 'alerts_15', title: 'Alarm Engineer', description: 'Set 15 price alerts', category: 'features', icon: 'bell-plus', xpReward: 80 },
  { id: 'alert_triggered', title: 'Heads Up!', description: 'Have a price alert trigger', category: 'features', icon: 'siren', xpReward: 25 },
  { id: 'mission_complete_25', title: 'Mission Veteran', description: 'Complete 25 daily missions', category: 'features', icon: 'check-check', xpReward: 120 },
  { id: 'mission_complete_50', title: 'Mission Legend', description: 'Complete 50 daily missions', category: 'features', icon: 'medal', xpReward: 250 },
  { id: 'profile_visit', title: 'Profile Pioneer', description: 'Open your profile', category: 'features', icon: 'user-circle', xpReward: 10 },
  { id: 'avatar_changed', title: 'Make It Yours', description: 'Pick a custom avatar', category: 'features', icon: 'image-plus', xpReward: 15 },
  { id: 'notifications_opened', title: 'Stay Tuned', description: 'Open the notifications panel', category: 'features', icon: 'bell', xpReward: 10 },
  { id: 'magnet_used', title: 'Snap to Price', description: 'Use magnet mode on a chart', category: 'features', icon: 'magnet', xpReward: 15 },
  { id: 'crosshair_used', title: 'Pinpoint Precision', description: 'Use precision crosshair', category: 'features', icon: 'crosshair', xpReward: 15 },
  { id: 'timeframe_explorer', title: 'Timeframe Explorer', description: 'Change chart timeframe 10 times', category: 'features', icon: 'clock', xpReward: 25 },
  { id: 'fullscreen_5', title: 'Focus Mode', description: 'Use fullscreen chart 5 times', category: 'features', icon: 'maximize-2', xpReward: 25 },
  { id: 'level_5', title: 'Level 5 Reached', description: 'Reach Level 5', category: 'features', icon: 'star', xpReward: 30 },
  { id: 'level_10', title: 'Level 10 Reached', description: 'Reach Level 10', category: 'features', icon: 'star', xpReward: 60 },
  { id: 'level_25', title: 'Level 25 Reached', description: 'Reach Level 25', category: 'features', icon: 'sparkles', xpReward: 150 },
  { id: 'level_50', title: 'Level 50 Reached', description: 'Reach Level 50 — Expert', category: 'features', icon: 'crown', xpReward: 300 },
  { id: 'level_100', title: 'Grandmaster', description: 'Reach Level 100', category: 'features', icon: 'trophy', xpReward: 750 },
  { id: 'viewed_100_stocks', title: 'Stock Encyclopedia', description: 'View 100 different stock details', category: 'features', icon: 'scan-search', xpReward: 120 },

  // ─── Algo Bot ───
  { id: 'algobot_first_chat', title: 'Meet Algo Bot', description: 'Send your first message to Algo Bot', category: 'features', icon: 'bot', xpReward: 25 },
  { id: 'algobot_10_chats', title: 'Bot Buddy', description: 'Chat with Algo Bot 10 times', category: 'features', icon: 'message-square', xpReward: 60 },
  { id: 'algobot_50_chats', title: 'Bot Whisperer', description: 'Chat with Algo Bot 50 times', category: 'features', icon: 'sparkles', xpReward: 200 },
];

export function getAchievementById(id: string): Achievement | undefined {
  return ACHIEVEMENTS.find(a => a.id === id);
}

// ─── Level Milestones (infinite — every 10/25/50/100 levels) ───
export function getLevelMilestoneMessage(level: number): string | null {
  const milestones: Record<number, string> = {
    2: 'Trading Journey Started',
    5: 'Getting the Hang of It',
    10: 'Serious Trader',
    15: 'Market Navigator',
    20: 'Rising Star',
    25: 'Silver Trader',
    30: 'Pro Status Unlocked',
    40: 'Veteran Trader',
    50: 'Half Century — Expert',
    75: 'Master Trader',
    100: 'Grandmaster Achieved!',
    150: 'Mythic Status!',
    200: 'Immortal Legend!',
  };
  if (milestones[level]) return milestones[level];
  // Dynamic milestones every 50 levels beyond 200
  if (level > 200 && level % 50 === 0) return `Level ${level} — Unstoppable!`;
  // Every 100 levels beyond 200
  if (level > 200 && level % 100 === 0) return `Level ${level} — Legendary!`;
  return null;
}

// ─── Preset Avatars (lucide icon names) ───
export const PRESET_AVATARS = [
  { id: 'default', label: 'Default', gradient: 'from-primary/30 to-primary/10', icon: 'user' },
  { id: 'bull', label: 'Bull', gradient: 'from-primary/30 to-primary/10', icon: 'trending-up' },
  { id: 'bear', label: 'Bear', gradient: 'from-primary/30 to-primary/10', icon: 'trending-down' },
  { id: 'whale', label: 'Whale', gradient: 'from-primary/30 to-primary/10', icon: 'fish' },
  { id: 'diamond', label: 'Diamond', gradient: 'from-primary/30 to-primary/10', icon: 'gem' },
  { id: 'fire', label: 'Fire', gradient: 'from-primary/30 to-primary/10', icon: 'flame' },
  { id: 'star', label: 'Star', gradient: 'from-primary/30 to-primary/10', icon: 'star' },
  { id: 'shield', label: 'Shield', gradient: 'from-primary/30 to-primary/10', icon: 'shield' },
  { id: 'rocket', label: 'Rocket', gradient: 'from-primary/30 to-primary/10', icon: 'rocket' },
  { id: 'crown', label: 'Crown', gradient: 'from-primary/30 to-primary/10', icon: 'crown' },
  { id: 'lightning', label: 'Lightning', gradient: 'from-primary/30 to-primary/10', icon: 'zap' },
  { id: 'trophy', label: 'Trophy', gradient: 'from-primary/30 to-primary/10', icon: 'trophy' },
] as const;

export type PresetAvatarId = typeof PRESET_AVATARS[number]['id'];

export function getAvatarPreset(id: string) {
  return PRESET_AVATARS.find(a => a.id === id) || PRESET_AVATARS[0];
}

// Random non-default preset id. Used to auto-assign a fun avatar to brand new
// accounts so they don't all start as the generic "user" silhouette.
export function pickRandomAvatarPresetId(seed?: string): PresetAvatarId {
  const pool = PRESET_AVATARS.filter(a => a.id !== 'default');
  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    return pool[hash % pool.length].id as PresetAvatarId;
  }
  return pool[Math.floor(Math.random() * pool.length)].id as PresetAvatarId;
}
