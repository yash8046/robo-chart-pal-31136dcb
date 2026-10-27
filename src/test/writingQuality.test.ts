import { describe, expect, it } from 'vitest';
import { withWritingQuality } from '../../supabase/functions/_shared/ai/writingQuality';
import { reviewRevision } from '../../supabase/functions/_shared/ai/editorialReview';

describe('optional editorial evidence review', () => {
  it('preserves IEEE citations and flags a removed numbered citation', () => {
    const original = 'The close return was −5.84% [12].';
    expect(reviewRevision(original, 'Close return: −5.84% [12].', { spans: ['−5.84%'] }).evidencePreserved).toBe(true);
    const changed = reviewRevision(original, 'Close return: −5.84%.', { spans: ['−5.84%'] });
    expect(changed.issues.some(issue => issue.original === '[12]')).toBe(true);
    expect(changed.citationSupportVerified).toBe(false);
  });

  it('rejects changes to numerical sign, units and equation definitions', () => {
    const original = 'Return −5.84%; capital ₹1,000,000; R = (E1 − E0) / E0.';
    const spans = ['−5.84%', '₹1,000,000', 'R = (E1 − E0) / E0'];
    const result = reviewRevision(original, 'Return +5.84%; capital $1,000,000; R = E1 / E0.', { spans });
    expect(result.evidencePreserved).toBe(false);
    expect(result.issues.map(issue => issue.original)).toEqual(spans);
  });

  it('never approves meaning solely because numbers are unchanged', () => {
    const result = reviewRevision('Activity was not associated with results (ρ=0.025).', 'Activity caused results (ρ=0.025).', { spans: ['ρ=0.025'] });
    expect(result.evidencePreserved).toBe(true);
    expect(result.requiresHumanMeaningReview).toBe(true);
  });

  it('rejects changes to a protected qualification or quotation', () => {
    const original = 'The result is an assumption, not a measurement. “No daily equity snapshots exist.”';
    const result = reviewRevision(original, 'The result is measured. “Daily equity snapshots exist.”', { spans: ['an assumption, not a measurement', '“No daily equity snapshots exist.”'] });
    expect(result.evidencePreserved).toBe(false);
    expect(result.issues).toHaveLength(2);
  });

  it('rejects invalid protection manifests rather than silently passing', () => {
    expect(reviewRevision('Return 42.8%.', 'Return 42.8%.', { spans: ['42.9%'] }).evidencePreserved).toBe(false);
  });

  it('keeps source formatting intact and does not mutate either passage', () => {
    const original = '## Methods\n\n\\(R = (E_1-E_0)/E_0\\)\n\n> “Observed only.” [1–3]\n';
    const result = reviewRevision(original, original, { spans: ['\\(R = (E_1-E_0)/E_0\\)', '> “Observed only.” [1–3]'] });
    expect(result.issues).toEqual([]);
    expect(result.requiresHumanMeaningReview).toBe(false);
    expect(original).toBe('## Methods\n\n\\(R = (E_1-E_0)/E_0\\)\n\n> “Observed only.” [1–3]\n');
  });

  it('returns concrete editorial issues without authorship scores or rewrites', () => {
    const original = 'It is important to note that the win rate was 42.8%.';
    const result = reviewRevision(original, original, { spans: ['42.8%'] });
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].original).toBe('It is important to note that');
    expect(result.issues[0].proposedRevision).toBe('');
    expect(result.evidencePreserved).toBe(true);
  });
});

describe('prompt composition preserves existing instructions', () => {
  it('keeps the original schema, thresholds and language instruction verbatim', () => {
    const source = 'Output JSON {"threshold":30,"operator":"<"}. Language: Hindi. Preserve [12].';
    for (const purpose of ['market', 'report', 'strategy', 'academic'] as const) {
      expect(withWritingQuality(source, purpose).slice(0, source.length)).toBe(source);
    }
  });
});