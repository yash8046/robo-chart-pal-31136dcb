import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

function query(sql: string) {
  const result = JSON.parse(execFileSync('lovable', ['supabase', 'query', sql, '--json'], { encoding: 'utf8' }));
  return result.rows as Array<Record<string, unknown>>;
}

// Reads the live database through the Lovable CLI; skipped where that is not installed.
const hasCli = !spawnSync('lovable', ['--version']).error;
describe.runIf(hasCli)('AI news shutdown — live configuration', () => {
  it('keeps news ingestion and cleanup schedules disabled', () => {
    const jobs = query("select jobname, active from cron.job where jobname in ('news-ingest','news-cleanup') order by jobname");
    expect(jobs).toHaveLength(2);
    for (const job of jobs) expect(job.active).toBe(false);
  });

  it('disables news generation in its separate configuration', () => {
    const rows = query("select value->>'enabled' as enabled from public.news_config where key='ingest'");
    expect(rows).toEqual([{ enabled: 'false' }]);
  });

  it('keeps the separate news model on Gemini 3.1 Flash Lite', () => {
    const rows = query("select value->>'model' as model from public.news_config where key='ingest'");
    expect(rows).toEqual([{ model: 'google/gemini-3.1-flash-lite' }]);
  });

  it('keeps all saved non-secret AI model settings on Gemini 3.1 Flash Lite', () => {
    const rows = query("select value from public.api_settings where key like 'MODEL_%' and is_secret=false");
    expect(rows.length).toBeGreaterThanOrEqual(9);
    for (const row of rows) expect(row.value).toBe('google/gemini-3.1-flash-lite');
  });
});