import { describe, expect, it } from 'vitest';
import { AI_CHAT_MODEL, AI_MODEL_CHOICES, AI_MODEL_SLOTS, fixedAiModelForSetting } from '../../supabase/functions/_shared/ai/modelPolicy';

describe('Gemini 3.1 Flash Lite only', () => {
  it('selects the requested exact model for every AI feature', () => {
    const keys = ['MODEL_AI_ANALYSIS', 'MODEL_AI_EXPLANATION', 'MODEL_EXPLAIN_CHART', 'MODEL_EXPLAIN_TRADE', 'MODEL_COMPARE_CHARTS', 'MODEL_NL_TO_STRATEGY', 'MODEL_ALGO_BOT_CHAT', 'MODEL_ALGO_BOT_REPORT', 'MODEL_FNO_AI_INSIGHT', 'MODEL_JOURNAL_REVIEW', 'MODEL_NOTIFY_INSIGHT'];
    expect(AI_MODEL_SLOTS.map(slot => slot.key)).toEqual(keys);
    for (const key of keys) expect(fixedAiModelForSetting(key)).toBe('google/gemini-3.1-flash-lite');
  });

  it('does not allow Flash Preview or other models in the admin catalogue', () => {
    expect(AI_CHAT_MODEL).toBe('google/gemini-3.1-flash-lite');
    expect(AI_MODEL_CHOICES.map(choice => choice.value)).toEqual(['google/gemini-3.1-flash-lite']);
  });

  it('keeps non-model settings on their existing lookup path', () => {
    expect(fixedAiModelForSetting('YAHOO_FINANCE_BASE')).toBeNull();
    expect(fixedAiModelForSetting('BINANCE_BASE')).toBeNull();
  });
});