/** One model policy shared by generation settings and the admin catalogue. */
export const AI_CHAT_MODEL = 'google/gemini-3.1-flash-lite';

export const AI_MODEL_CHOICES = [
  { value: AI_CHAT_MODEL, label: 'Gemini 3.1 Flash Lite', hint: 'Selected for every AI feature' },
];

export const AI_MODEL_SLOTS = [
  { key: 'MODEL_AI_ANALYSIS', title: 'AI Analysis (AI Insight)', description: 'Stock and crypto chart insights.' },
  { key: 'MODEL_AI_EXPLANATION', title: 'AI Explanation', description: 'Market insight explanations.' },
  { key: 'MODEL_EXPLAIN_CHART', title: 'Explain Chart', description: 'Observational chart summaries.' },
  { key: 'MODEL_EXPLAIN_TRADE', title: 'Explain Trade', description: 'Explanations of your practice trades.' },
  { key: 'MODEL_COMPARE_CHARTS', title: 'Compare Charts', description: 'Side-by-side chart observations.' },
  { key: 'MODEL_NL_TO_STRATEGY', title: 'Strategy Builder', description: 'Strategy generation from your description.' },
  { key: 'MODEL_ALGO_BOT_CHAT', title: 'Algo Bot — Chat', description: 'Streaming chat replies.' },
  { key: 'MODEL_ALGO_BOT_REPORT', title: 'Algo Bot — Long-form Report', description: 'Detailed observational reports.' },
  { key: 'MODEL_FNO_AI_INSIGHT', title: 'F&O AI Insight', description: 'Option chain and strategy observations.' },
  { key: 'MODEL_JOURNAL_REVIEW', title: 'Journal AI Insight', description: 'Observations on your documented reasoning and practice behavior.' },
  { key: 'MODEL_NOTIFY_INSIGHT', title: 'Notification Copy', description: 'Model setting for AI-generated notification copy.' },
];

/** Reject stale saved/environment model overrides without touching other settings. */
export function fixedAiModelForSetting(key: string): string | null {
  return key.startsWith('MODEL_') ? AI_CHAT_MODEL : null;
}