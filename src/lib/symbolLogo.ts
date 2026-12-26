import { SHARE_LOGOS } from '@/data/symbolLogos';

/**
 * Logos of indices, commodities and F&O shares that are not in our own store. They come through our own
 * function `tools-symbol-logo`, so the app talks to no outside host. The list is fixed: a name that is
 * only guessed is asked for again on every visit and never answered.
 */
const GOLD = 'metal/gold', SILVER = 'metal/silver', ZINC = 'metal/zinc', ALUMINIUM = 'metal/aluminum', LEAD = 'metal/lead', CRUDE = 'crude-oil', GAS = 'natural-gas';
const NIFTY = 'indices/nifty-50', BANK = 'indices/nifty-bank-index', FIN = 'indices/nifty-financial-services-index', MIDCAP = 'indices/nifty-midcap', SENSEX = 'indices/bse-sensex', BANKEX = 'sector/financial';

const LOGOS: Record<string, string> = {
  NIFTY, BANKNIFTY: BANK, FINNIFTY: FIN, MIDCPNIFTY: MIDCAP, SENSEX, BANKEX,
  GOLD, GOLDM: GOLD, GOLDGUINEA: GOLD, GOLDPETAL: GOLD, GOLDTEN: GOLD,
  SILVER, SILVERM: SILVER, SILVERMIC: SILVER,
  COPPER: 'metal/copper', NICKEL: 'metal/nickel', ZINC, ZINCMINI: ZINC, ALUMINIUM, ALUMINI: ALUMINIUM, LEAD, LEADMINI: LEAD,
  CRUDEOIL: CRUDE, CRUDEOILM: CRUDE, NATURALGAS: GAS, NATGASMINI: GAS,
  // The same markets under the names of the price source.
  '^NSEI': NIFTY, '^NSEBANK': BANK, '^CNXFIN': FIN, '^NSEMIDCP': MIDCAP, '^BSESN': SENSEX, '^BSEBANK': BANKEX,
  '^GSPC': 'indices/s-and-p-500', '^IXIC': 'indices/nasdaq-composite', '^DJI': 'indices/dow-30', '^RUT': 'indices/russell-2000', '^VIX': 'indices/volatility-s-and-p-500',
  'GC=F': GOLD, 'SI=F': SILVER, 'PA=F': 'metal/palladium', 'PL=F': 'metal/platinum',
};

const shares = new Map(SHARE_LOGOS.split(' ').map(entry => { const at = entry.indexOf(':'); return [entry.slice(0, at), entry.slice(at + 1)] as const; }));

// F&O can live in a project of its own; the function is there.
const base = import.meta.env.VITE_FNO_SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL;
const address = (id: string | undefined) => (id && base ? `${base}/functions/v1/tools-symbol-logo?path=${encodeURIComponent(`${id}--big.svg`)}` : null);

/** Picture of an index or a commodity, null when there is none. */
export const symbolLogoUrl = (symbol: string): string | null => address(LOGOS[symbol]);

/** Picture of an F&O share under its cleaned name (M_M, BAJAJ_AUTO); null when our own store has the file. */
export const shareLogoUrl = (cleaned: string): string | null => address(shares.get(cleaned));
