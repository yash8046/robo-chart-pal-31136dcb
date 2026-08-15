// Algorithmic fake-phone detector — matches the server-side
// `public.is_plausible_phone` check so client and DB agree.
//
// Rejects:
//  - lengths outside 10–15 digits (E.164 practical range)
//  - all-same-digit (e.g. 9999999999)
//  - fewer than 3 unique digits (e.g. 1212121212 → only 2 unique)
//  - purely ascending sequential digits (e.g. 1234567890)
//  - purely descending sequential digits (e.g. 0987654321)
//
// Deliberately does NOT use a blacklist. Any future obvious pattern that fits
// these algorithmic rules is also rejected.

// Minimum digit length is country-aware: India mandates 10-digit mobile
// numbers, while many other countries issue shorter national numbers
// (e.g. 8 digits in Norway/Singapore, 7 in some island nations).
function isIndia(country?: string | null): boolean {
  const c = String(country ?? '').trim().toLowerCase();
  return c === 'india' || c === 'in' || c === 'ind';
}

export function minPhoneDigits(country?: string | null): number {
  return isIndia(country) ? 10 : 7;
}

export function isPlausiblePhone(input: string, country?: string | null): boolean {
  const d = String(input ?? '').replace(/\D/g, '');
  const n = d.length;
  if (n < minPhoneDigits(country) || n > 15) return false;

  const unique = new Set<string>();
  for (const c of d) unique.add(c);
  if (unique.size < 3) return false;

  let ascending = true;
  let descending = true;
  for (let i = 0; i < n - 1; i++) {
    const a = d.charCodeAt(i) - 48;
    const b = d.charCodeAt(i + 1) - 48;
    if (b !== (a + 1) % 10) ascending = false;
    if (b !== (a + 9) % 10) descending = false;
  }
  if (ascending || descending) return false;

  return true;
}
