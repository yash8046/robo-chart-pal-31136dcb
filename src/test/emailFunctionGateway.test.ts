import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// These two functions treat a token whose role claim is "service_role" as the
// server. Only the platform's own signature check (verify_jwt) makes that claim
// trustworthy; without it anyone could send email in the app's name.
describe('email functions behind the platform token check', () => {
  const config = readFileSync('supabase/config.toml', 'utf8');
  it.each(['send-transactional-email', 'process-email-queue'])('%s keeps verify_jwt on', (name) => {
    const section = config.split(/\[functions\./).find((part) => part.startsWith(`${name}]`));
    expect(section).toMatch(/verify_jwt\s*=\s*true/);
  });
});
