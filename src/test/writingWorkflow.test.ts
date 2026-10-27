import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tryParseReport } from '../components/AlgoBot/AlgoReportRenderer';

describe('writing workflow compatibility', () => {
  it('covers every existing generation entrypoint without adding a second gateway request', () => {
    for (const name of ['ai-analysis', 'ai-explanation', 'algo-bot', 'compare-charts', 'explain-chart', 'explain-trade', 'nl-to-strategy']) {
      const source = readFileSync(`supabase/functions/${name}/index.ts`, 'utf8');
      expect(source).toMatch(/import \{ withWritingQuality \} from/);
      expect(source.match(/withWritingQuality\(/g)).toHaveLength(1);
      expect(source.match(/https:\/\/ai\.gateway\.lovable\.dev\/v1\/chat\/completions/g)).toHaveLength(1);
    }
  });

  it('keeps validated report numbers, signs, citations and tables through the existing parser', () => {
    const fixture = {
      title: 'Observed returns', summary: 'Win rate 42.8% [12]; this is not causal evidence.',
      verdict: 'NEUTRAL', sections: [{ title: 'Results', type: 'table', table: { headers: ['Return', 'Capital'], rows: [['−5.84%', '₹1,000,000']] } }],
      disclaimer: 'AI Insight — observational and educational only. Not investment advice.',
    };
    expect(tryParseReport(JSON.stringify(fixture))).toEqual(fixture);
    expect(tryParseReport('```json\n' + JSON.stringify(fixture) + '\n```')).toEqual(fixture);
  });

  it('does not treat incomplete streaming JSON as a completed report', () => {
    expect(tryParseReport('{"title":"Observed returns","summary":')).toBeNull();
  });
});