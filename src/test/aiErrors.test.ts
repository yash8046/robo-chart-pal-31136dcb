import { describe, expect, it } from 'vitest';
import { aiErrorMessage, aiPausedError, aiPayloadMessage } from '@/lib/aiErrors';

const refused = (status: number, body?: unknown) => ({
  message: 'Edge Function returned a non-2xx status code',
  context: new Response(body === undefined ? 'not json' : JSON.stringify(body), { status }),
});

describe('messages for a failed AI request', () => {
  it.each([
    ['paused by the admin', refused(423, { error: 'AI_PAUSED' }), /paused right now/],
    ['paused in the app', aiPausedError(), /paused right now/],
    ['no credits left', refused(402, { error: 'INSUFFICIENT_CREDITS', credits: 0 }), /Not enough AI credits/],
    ['daily limit', refused(429, { error: 'DAILY_AI_LIMIT_REACHED' }), /today's AI limit/],
    ['a sentence from the server', refused(429, { error: 'Rate limited. Try again in a moment.' }), /^Rate limited\. Try again/],
    ['only a status', refused(429), /Too many requests/],
  ])('%s', async (_name, error, expected) => {
    expect(await aiErrorMessage(error, 'fallback')).toMatch(expected);
  });

  it('uses the fallback for codes and network failures', async () => {
    expect(await aiErrorMessage(refused(500, { error: 'server_error' }), 'fallback')).toBe('fallback');
    expect(await aiErrorMessage(new TypeError('Failed to fetch'), 'fallback')).toBe('fallback');
  });

  it("does not blame the user when the service's own balance is empty", () => {
    expect(aiPayloadMessage({ error: 'AI_CREDITS_EXHAUSTED' })).toMatch(/service is unavailable/);
  });
});
