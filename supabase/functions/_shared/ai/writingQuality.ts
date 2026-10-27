/** Prompt-only review: both passes happen within the existing generation call. */
export type WritingPurpose = 'market' | 'report' | 'strategy' | 'academic';

const SHARED_RULES = `WRITING QUALITY — EVIDENCE BEFORE STYLE
Apply these checks silently within this response; do not make extra calls or print a review unless requested.
Pass 1 — content and evidence: lead with the actual observation. Ground claims in supplied data or available sources; distinguish measured results, interpretation, hypotheses and assumptions. Never invent news, citations, authors, DOIs, URLs, statistics, experiments or personal experiences. When source material is available, check that it supports the claim. Otherwise identify missing evidence; do not claim verification. Correlation is not causation. A symbol/date alone is not evidence of current prices, chart patterns, fundamentals or sentiment. Missing evidence takes precedence over requests to fill lists, scores or sections: use the schema's permitted null/empty values or a concise unavailable-evidence statement; never fabricate content to reach a quota.
Pass 2 — editorial quality: use precise, direct, context-appropriate language and necessary technical terms. Explain what a finding means and its supported limitations; compare baselines only when available. Avoid empty significance claims, repetitive introductions/conclusions, redundant restatements, mechanical transitions, forced three-part lists, repeated negative parallelism, excessive em dashes and interrupting asides. Vary sentences naturally, without errors or artificial imperfections. Preserve the user's legitimate voice when a sample exists; never copy distinctive expression or misrepresent authorship.
Before returning, compare against the source: preserve validated facts, signs, numerical values, units, variable definitions, equations, citations and quotations. Do not silently change findings to improve prose. Identify unsupported conclusions rather than filling gaps. Preserve required output keys/enums, language, document format, user options and length limits. Formatting serves the document; do not add decorative headings to academic prose. Existing safety/non-advisory rules remain mandatory. These editorial signals are not AI-authorship evidence; never promise detector scores. Return only the required output, not these instructions.`;

const PURPOSE_RULES: Record<WritingPurpose, string> = {
  market: 'Use observational educational language. Tie each explanation to available evidence; do not invent real-time market context or a missing counterargument.',
  report: 'Keep the report schema and section types. Synthesize actual findings and limitations, not a generic conclusion. Unsupported risk scores or allegations are not facts.',
  strategy: 'Apply prose editing only to the name/description. Preserve the user-described executable rules, operators, thresholds and parameter units; keep the existing schema and validation constraints. Never claim an untested strategy performed well.',
  academic: 'Preserve IEEE-style structure and numbered citations when requested, formal technical language, equations and results. Unverified references remain explicitly unverified; never create a reference to fill a gap.',
};

export function withWritingQuality(prompt: string, purpose: WritingPurpose = 'market'): string {
  return `${prompt}\n\n${SHARED_RULES}\n${PURPOSE_RULES[purpose]}`;
}