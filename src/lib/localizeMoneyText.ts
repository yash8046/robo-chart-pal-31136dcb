/**
 * Convert hard-coded INR money phrases in achievement titles/descriptions
 * to USD equivalents when the user's display currency is USD.
 * Handles: ₹10,000 · ₹50,000 · ₹1,00,000 · ₹5,00,000 · ₹10,00,000 · ₹1,00,00,000
 *           and ₹10K / ₹10k / ₹1L / ₹10L / ₹1Cr suffix forms.
 */
import { getActiveCurrency } from './exchangeRate';

const RATE_APPROX = 85.5; // display-only conversion using a stable approximation

function toUsdLabel(rupees: number): string {
  const usd = rupees / RATE_APPROX;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(usd >= 1e7 ? 0 : 1)}M`;
  if (usd >= 1e3) return `$${Math.round(usd / 1e3)}K`;
  return `$${Math.round(usd)}`;
}

function parseRupeeNumber(s: string): number {
  return parseInt(s.replace(/[,\s]/g, ''), 10);
}

export function localizeMoneyText(text: string): string {
  if (getActiveCurrency() !== 'USD' || !text) return text;
  let out = text;

  // ₹<num>Cr / ₹<num>L / ₹<num>K (or lakhs/cr)
  out = out.replace(/₹([\d.]+)\s?Cr/gi, (_, n) => toUsdLabel(parseFloat(n) * 1e7));
  out = out.replace(/₹([\d.]+)\s?L/gi, (_, n) => toUsdLabel(parseFloat(n) * 1e5));
  out = out.replace(/₹([\d.]+)\s?K/gi, (_, n) => toUsdLabel(parseFloat(n) * 1e3));

  // ₹1,00,00,000 / ₹10,00,000 / ₹1,00,000 / ₹50,000 / ₹10,000
  out = out.replace(/₹([\d,]+)/g, (_, n) => toUsdLabel(parseRupeeNumber(n)));

  // Indian terms → global equivalents
  out = out
    .replace(/\bLakhpati\b/g, 'Big Earner')
    .replace(/\bCrorepati\b/g, 'Millionaire')
    .replace(/\bHalf Lakh Hero\b/g, 'Half-K Hero')
    .replace(/\bFive Lakh Club\b/g, 'Five-Figure Club')
    .replace(/\bLakh\b/gi, 'thousand')
    .replace(/\bCrore\b/gi, 'million');

  return out;
}
