/** Build Groww's `upstreamContractId` from (symbol, type, expiry, strike).
 *  Observed URL format on groww.in:
 *    Weekly option : NIFTY26D2225700CE  → {SYM}{YY}{M}{DD}{STRIKE}{CE|PE}
 *    Monthly option: NIFTY26DEC25700CE  → {SYM}{YY}{MMM}{STRIKE}{CE|PE}
 *    Monthly future: NIFTY26DECFUT      → {SYM}{YY}{MMM}FUT
 *
 *  Month-letter code (weekly / weekly futures): Jan..Sep → '1'..'9',
 *  Oct→'O', Nov→'N', Dec→'D'. For NSE, options are typically weekly
 *  (unless the expiry is on the monthly series last Thursday) and
 *  futures are monthly. The caller marks `monthly` when known;
 *  otherwise we default to weekly for options and monthly for futures,
 *  which matches Groww's own URL scheme for 95 %+ of contracts.
 *
 *  Returns null for inputs we can't code up — the caller should treat
 *  that as "live depth unavailable". */

const MONTH_ABBR = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const WEEKLY_MONTH_CHAR = ['1','2','3','4','5','6','7','8','9','O','N','D'];

type Kind = 'FUT' | 'CE' | 'PE';

export function fnoContractCode(args: {
  symbol: string;
  type: Kind;
  expiry: string;          // YYYY-MM-DD
  strike?: number | null;
  monthly?: boolean;       // force monthly format; else auto-pick
  mcx?: boolean;           // commodities: MCX_{SYM}{DD}{MMM}{YY}{STRIKE}{CE|PE} or …FUT
}): string | null {
  const { symbol, type, expiry, strike, monthly, mcx } = args;
  if (!symbol || !expiry) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiry);
  if (!m) return null;
  const year = m[1].slice(-2);          // 26
  const monthIdx = Number(m[2]) - 1;    // 0..11
  const day = m[3];                     // 22
  if (monthIdx < 0 || monthIdx > 11) return null;
  const monthAbbr = MONTH_ABBR[monthIdx];
  const monthChar = WEEKLY_MONTH_CHAR[monthIdx];
  // As listed: M&M26DECFUT, BAJAJ-AUTO26DECFUT, 360ONE26DECFUT.
  const sym = symbol.toUpperCase().trim();
  if (!sym) return null;

  if (mcx) {
    const stem = `MCX_${sym}${day}${monthAbbr}${year}`;
    if (type === 'FUT') return `${stem}FUT`;
    return strike != null && strike > 0 ? `${stem}${strike}${type}` : null;
  }
  if (type === 'FUT') {
    // Futures are monthly on NSE; weekly futures don't exist for these symbols.
    return `${sym}${year}${monthAbbr}FUT`;
  }
  if (strike == null || !Number.isFinite(strike) || strike <= 0) return null;
  // Groww's weekly URLs use the integer strike (25700 not 25700.00).
  const strikeStr = String(Math.round(strike));
  if (monthly) return `${sym}${year}${monthAbbr}${strikeStr}${type}`;
  return `${sym}${year}${monthChar}${day}${strikeStr}${type}`;
}
