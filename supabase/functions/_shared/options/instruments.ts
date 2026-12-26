// F&O instrument specification and expiry calendar.
// Lot sizes / steps follow the exchange revision effective Jan 2026 — verify against
// the latest NSE/BSE circular before each release (exchanges revise them periodically).
import { isTradingDay, specialSession, type Segment } from '../tradingCalendar.ts';

export type InstrumentKind = 'index' | 'stock' | 'commodity';
export type ExpiryRule = { weekday: 1 | 2 | 3 | 4 | 5; weekly: boolean };

export interface FnoInstrument {
  symbol: string;
  name: string;
  kind: InstrumentKind;
  underlyingYahoo: string;
  lotSize: number;
  tickSize: number;
  strikeStep: number;
  exchange: 'NSE' | 'BSE' | 'MCX';
  expiry: ExpiryRule;
  /** Model IV multiplier applied to India VIX (or fallback IV) for this underlying. */
  ivFactor: number;
  fallbackIv: number;
  contractMonths?: Record<string, { lot_size: number; strike_step: number; strike_steps?: number[] }>;
  reviewDue?: string;
}

/** Built-in defaults; public.fno_instrument_specs overrides them at runtime (setFnoInstruments). */
export const FNO_INSTRUMENTS: readonly FnoInstrument[] = [
  { symbol: 'NIFTY', name: 'Nifty 50', kind: 'index', underlyingYahoo: '^NSEI', lotSize: 65, tickSize: 0.05, strikeStep: 50, exchange: 'NSE', expiry: { weekday: 2, weekly: true }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'BANKNIFTY', name: 'Nifty Bank', kind: 'index', underlyingYahoo: '^NSEBANK', lotSize: 30, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.15, fallbackIv: 0.16 },
  { symbol: 'FINNIFTY', name: 'Nifty Financial Services', kind: 'index', underlyingYahoo: 'NIFTY_FIN_SERVICE.NS', lotSize: 60, tickSize: 0.05, strikeStep: 50, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.05, fallbackIv: 0.15 },
  { symbol: 'MIDCPNIFTY', name: 'Nifty Midcap Select', kind: 'index', underlyingYahoo: 'NIFTY_MID_SELECT.NS', lotSize: 120, tickSize: 0.05, strikeStep: 25, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1.25, fallbackIv: 0.18 },
  { symbol: 'SENSEX', name: 'BSE Sensex', kind: 'index', underlyingYahoo: '^BSESN', lotSize: 20, tickSize: 0.05, strikeStep: 100, exchange: 'BSE', expiry: { weekday: 4, weekly: true }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'BANKEX', name: 'BSE Bankex', kind: 'index', underlyingYahoo: '^BSEBANK', lotSize: 15, tickSize: 0.05, strikeStep: 100, exchange: 'BSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1.15, fallbackIv: 0.16 },
  // MCX commodity catalog — only the contracts the upstream actually trades. Each
  // entry was verified against the upstream search endpoint; symbols the upstream does
  // not list (LEAD, COTTON, MENTHAOIL, CARDAMOM, KAPAS, MCXBULLDEX,
  // MCXMETLDEX) were dropped so users can't pick a chartless instrument.
  // Dups removed: GOLDMINI (==GOLDM), SILVERMINI (==SILVERMIC), ALUMINI
  // (==ALUMINIUM), LEADMINI (lead doesn't trade on the upstream).
  { symbol: 'GOLD', name: 'Gold (MCX)', kind: 'commodity', underlyingYahoo: 'GC=F', lotSize: 100, tickSize: 1, strikeStep: 500, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'GOLDM', name: 'Gold Mini (MCX)', kind: 'commodity', underlyingYahoo: 'GC=F', lotSize: 10, tickSize: 1, strikeStep: 500, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'GOLDGUINEA', name: 'Gold Guinea (MCX)', kind: 'commodity', underlyingYahoo: 'GC=F', lotSize: 1, tickSize: 1, strikeStep: 100, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'GOLDPETAL', name: 'Gold Petal (MCX)', kind: 'commodity', underlyingYahoo: 'GC=F', lotSize: 1, tickSize: 1, strikeStep: 10, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'GOLDTEN', name: 'Gold Ten (MCX)', kind: 'commodity', underlyingYahoo: 'GC=F', lotSize: 1, tickSize: 1, strikeStep: 100, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.14 },
  { symbol: 'SILVER', name: 'Silver (MCX)', kind: 'commodity', underlyingYahoo: 'SI=F', lotSize: 30, tickSize: 1, strikeStep: 1000, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'SILVERM', name: 'Silver Mini (MCX)', kind: 'commodity', underlyingYahoo: 'SI=F', lotSize: 5, tickSize: 1, strikeStep: 1000, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'SILVERMIC', name: 'Silver Micro (MCX)', kind: 'commodity', underlyingYahoo: 'SI=F', lotSize: 1, tickSize: 1, strikeStep: 100, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'COPPER', name: 'Copper (MCX)', kind: 'commodity', underlyingYahoo: 'HG=F', lotSize: 2500, tickSize: 0.05, strikeStep: 10, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'ZINC', name: 'Zinc (MCX)', kind: 'commodity', underlyingYahoo: 'HG=F', lotSize: 5000, tickSize: 0.05, strikeStep: 5, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'ZINCMINI', name: 'Zinc Mini (MCX)', kind: 'commodity', underlyingYahoo: 'HG=F', lotSize: 1000, tickSize: 0.05, strikeStep: 5, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'ALUMINIUM', name: 'Aluminium (MCX)', kind: 'commodity', underlyingYahoo: 'HG=F', lotSize: 5000, tickSize: 0.05, strikeStep: 5, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.22 },
  { symbol: 'NICKEL', name: 'Nickel (MCX)', kind: 'commodity', underlyingYahoo: 'HG=F', lotSize: 250, tickSize: 0.1, strikeStep: 10, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.26 },
  { symbol: 'CRUDEOIL', name: 'Crude Oil (MCX)', kind: 'commodity', underlyingYahoo: 'CL=F', lotSize: 100, tickSize: 1, strikeStep: 50, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CRUDEOILM', name: 'Crude Oil Mini (MCX)', kind: 'commodity', underlyingYahoo: 'CL=F', lotSize: 10, tickSize: 1, strikeStep: 50, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NATURALGAS', name: 'Natural Gas (MCX)', kind: 'commodity', underlyingYahoo: 'NG=F', lotSize: 1250, tickSize: 0.1, strikeStep: 5, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.40 },
  { symbol: 'NATGASMINI', name: 'Natural Gas Mini (MCX)', kind: 'commodity', underlyingYahoo: 'NG=F', lotSize: 250, tickSize: 0.1, strikeStep: 5, exchange: 'MCX', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.40 },
  // ── NSE F&O stocks ─────────────────────────────────────────────────────
  // Full 218-stock SEBI F&O list, extracted from ZeroStake's publicly
  // published catalog (lots.zerostake.in/v1/catalog/fno.json) and
  // cross-checked against the upstream's own derivatives endpoint. Lot sizes
  // and strike steps come straight from the same source.
  { symbol: '360ONE', name: '360 One Wam', kind: 'stock', underlyingYahoo: '360ONE.NS', lotSize: 500, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ABB', name: 'ABB India', kind: 'stock', underlyingYahoo: 'ABB.NS', lotSize: 125, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ABCAPITAL', name: 'Aditya Birla Cap', kind: 'stock', underlyingYahoo: 'ABCAPITAL.NS', lotSize: 1550, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ACUTAAS', name: 'Acutaas Chemicals', kind: 'stock', underlyingYahoo: 'ACUTAAS.NS', lotSize: 150, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ADANIENSOL', name: 'Adani Energy Solut.', kind: 'stock', underlyingYahoo: 'ADANIENSOL.NS', lotSize: 675, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ADANIENT', name: 'Adani Enterprises', kind: 'stock', underlyingYahoo: 'ADANIENT.NS', lotSize: 309, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ADANIGREEN', name: 'Adani Green Energy', kind: 'stock', underlyingYahoo: 'ADANIGREEN.NS', lotSize: 600, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ADANIPORTS', name: 'Adani Ports &Special', kind: 'stock', underlyingYahoo: 'ADANIPORTS.NS', lotSize: 475, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ADANIPOWER', name: 'Adani Power', kind: 'stock', underlyingYahoo: 'ADANIPOWER.NS', lotSize: 3550, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ALKEM', name: 'Alkem Laboratories', kind: 'stock', underlyingYahoo: 'ALKEM.NS', lotSize: 125, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'AMBER', name: 'Amber Enterprises', kind: 'stock', underlyingYahoo: 'AMBER.NS', lotSize: 100, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'AMBUJACEM', name: 'Ambuja Cements', kind: 'stock', underlyingYahoo: 'AMBUJACEM.NS', lotSize: 1200, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ANANDRATHI', name: 'Anand Rathi Weal', kind: 'stock', underlyingYahoo: 'ANANDRATHI.NS', lotSize: 250, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ANGELONE', name: 'Angel One', kind: 'stock', underlyingYahoo: 'ANGELONE.NS', lotSize: 2500, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'APARINDS', name: 'Apar Industries', kind: 'stock', underlyingYahoo: 'APARINDS.NS', lotSize: 50, tickSize: 0.05, strikeStep: 500, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'APLAPOLLO', name: 'APL Apollo Tubes', kind: 'stock', underlyingYahoo: 'APLAPOLLO.NS', lotSize: 350, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals', kind: 'stock', underlyingYahoo: 'APOLLOHOSP.NS', lotSize: 125, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ASHOKLEY', name: 'Ashok Leyland', kind: 'stock', underlyingYahoo: 'ASHOKLEY.NS', lotSize: 5000, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ASIANPAINT', name: 'Asian Paints', kind: 'stock', underlyingYahoo: 'ASIANPAINT.NS', lotSize: 250, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ASTRAL', name: 'Astral', kind: 'stock', underlyingYahoo: 'ASTRAL.NS', lotSize: 425, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ATHERENERG', name: 'Ather Energy', kind: 'stock', underlyingYahoo: 'ATHERENERG.NS', lotSize: 375, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'AUBANK', name: 'AU Small Fin. Bank', kind: 'stock', underlyingYahoo: 'AUBANK.NS', lotSize: 500, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'AUROPHARMA', name: 'Aurobindo Pharma', kind: 'stock', underlyingYahoo: 'AUROPHARMA.NS', lotSize: 550, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'AXISBANK', name: 'Axis Bank', kind: 'stock', underlyingYahoo: 'AXISBANK.NS', lotSize: 625, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto', kind: 'stock', underlyingYahoo: 'BAJAJ-AUTO.NS', lotSize: 75, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv', kind: 'stock', underlyingYahoo: 'BAJAJFINSV.NS', lotSize: 300, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance', kind: 'stock', underlyingYahoo: 'BAJFINANCE.NS', lotSize: 750, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BANDHANBNK', name: 'Bandhan Bank', kind: 'stock', underlyingYahoo: 'BANDHANBNK.NS', lotSize: 3600, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BANKBARODA', name: 'Bank of Baroda', kind: 'stock', underlyingYahoo: 'BANKBARODA.NS', lotSize: 2925, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BANKINDIA', name: 'Bank Of India', kind: 'stock', underlyingYahoo: 'BANKINDIA.NS', lotSize: 5200, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BDL', name: 'Bharat Dynamics', kind: 'stock', underlyingYahoo: 'BDL.NS', lotSize: 425, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BEL', name: 'Bharat Electronics', kind: 'stock', underlyingYahoo: 'BEL.NS', lotSize: 1425, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BHARATFORG', name: 'Bharat Forge', kind: 'stock', underlyingYahoo: 'BHARATFORG.NS', lotSize: 500, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel', kind: 'stock', underlyingYahoo: 'BHARTIARTL.NS', lotSize: 475, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BHEL', name: 'Bharat Heavy Elect.', kind: 'stock', underlyingYahoo: 'BHEL.NS', lotSize: 2625, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BIOCON', name: 'Biocon', kind: 'stock', underlyingYahoo: 'BIOCON.NS', lotSize: 2500, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BLUESTARCO', name: 'Blue Star', kind: 'stock', underlyingYahoo: 'BLUESTARCO.NS', lotSize: 325, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BOSCHLTD', name: 'Bosch', kind: 'stock', underlyingYahoo: 'BOSCHLTD.NS', lotSize: 25, tickSize: 0.05, strikeStep: 1000, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BPCL', name: 'Bharat PetroleumCorp', kind: 'stock', underlyingYahoo: 'BPCL.NS', lotSize: 1975, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BRITANNIA', name: 'Britannia Industries', kind: 'stock', underlyingYahoo: 'BRITANNIA.NS', lotSize: 125, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'BSE', name: 'BSE', kind: 'stock', underlyingYahoo: 'BSE.NS', lotSize: 200, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CAMS', name: 'Computer Age Mgmnt.', kind: 'stock', underlyingYahoo: 'CAMS.NS', lotSize: 825, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CANBK', name: 'Canara Bank', kind: 'stock', underlyingYahoo: 'CANBK.NS', lotSize: 6750, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CDSL', name: 'Central Dep. Service', kind: 'stock', underlyingYahoo: 'CDSL.NS', lotSize: 475, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CGPOWER', name: 'CG Power & Ind.Sol.', kind: 'stock', underlyingYahoo: 'CGPOWER.NS', lotSize: 850, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CHOLAFIN', name: 'Cholamandalam Invest', kind: 'stock', underlyingYahoo: 'CHOLAFIN.NS', lotSize: 625, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CIPLA', name: 'Cipla', kind: 'stock', underlyingYahoo: 'CIPLA.NS', lotSize: 425, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'COALINDIA', name: 'Coal India', kind: 'stock', underlyingYahoo: 'COALINDIA.NS', lotSize: 1350, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'COCHINSHIP', name: 'Cochin Shipyard', kind: 'stock', underlyingYahoo: 'COCHINSHIP.NS', lotSize: 400, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'COFORGE', name: 'Coforge', kind: 'stock', underlyingYahoo: 'COFORGE.NS', lotSize: 475, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'COLPAL', name: 'Colgate-Palmolive(I)', kind: 'stock', underlyingYahoo: 'COLPAL.NS', lotSize: 275, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CONCOR', name: 'Container Corporat.', kind: 'stock', underlyingYahoo: 'CONCOR.NS', lotSize: 1250, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'COROMANDEL', name: 'Coromandel Intl', kind: 'stock', underlyingYahoo: 'COROMANDEL.NS', lotSize: 300, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CROMPTON', name: 'Crompton Greaves', kind: 'stock', underlyingYahoo: 'CROMPTON.NS', lotSize: 2150, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CUB', name: 'City Union Bank', kind: 'stock', underlyingYahoo: 'CUB.NS', lotSize: 2325, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'CUMMINSIND', name: 'Cummins India', kind: 'stock', underlyingYahoo: 'CUMMINSIND.NS', lotSize: 100, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DABUR', name: 'Dabur India', kind: 'stock', underlyingYahoo: 'DABUR.NS', lotSize: 1250, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DATAPATTNS', name: 'Data Patterns (I)', kind: 'stock', underlyingYahoo: 'DATAPATTNS.NS', lotSize: 125, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DELHIVERY', name: 'Delhivery', kind: 'stock', underlyingYahoo: 'DELHIVERY.NS', lotSize: 2075, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DIVISLAB', name: 'Divis Laboratories', kind: 'stock', underlyingYahoo: 'DIVISLAB.NS', lotSize: 100, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DIXON', name: 'Dixon Tech. (India)', kind: 'stock', underlyingYahoo: 'DIXON.NS', lotSize: 50, tickSize: 0.05, strikeStep: 500, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DLF', name: 'DLF', kind: 'stock', underlyingYahoo: 'DLF.NS', lotSize: 950, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DMART', name: 'Avenue Supermarts', kind: 'stock', underlyingYahoo: 'DMART.NS', lotSize: 150, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'DRREDDY', name: 'Dr. Reddys Labs.', kind: 'stock', underlyingYahoo: 'DRREDDY.NS', lotSize: 625, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'EICHERMOT', name: 'Eicher Motors', kind: 'stock', underlyingYahoo: 'EICHERMOT.NS', lotSize: 100, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ENRIN', name: 'Siemens Energy India', kind: 'stock', underlyingYahoo: 'ENRIN.NS', lotSize: 175, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ETERNAL', name: 'Eternal (Zomato)', kind: 'stock', underlyingYahoo: 'ETERNAL.NS', lotSize: 2425, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'FEDERALBNK', name: 'The Federal Bank', kind: 'stock', underlyingYahoo: 'FEDERALBNK.NS', lotSize: 2500, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'FORCEMOT', name: 'Force Motors', kind: 'stock', underlyingYahoo: 'FORCEMOT.NS', lotSize: 25, tickSize: 0.05, strikeStep: 500, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'FORTIS', name: 'Fortis Healthcare', kind: 'stock', underlyingYahoo: 'FORTIS.NS', lotSize: 775, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GAIL', name: 'GAIL (India)', kind: 'stock', underlyingYahoo: 'GAIL.NS', lotSize: 3550, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GLENMARK', name: 'Glenmark Pharma.', kind: 'stock', underlyingYahoo: 'GLENMARK.NS', lotSize: 375, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GMRAIRPORT', name: 'GMR Airports', kind: 'stock', underlyingYahoo: 'GMRAIRPORT.NS', lotSize: 6975, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GODFRYPHLP', name: 'Godfrey Phillips Ind', kind: 'stock', underlyingYahoo: 'GODFRYPHLP.NS', lotSize: 275, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GODREJCP', name: 'Godrej Consumer', kind: 'stock', underlyingYahoo: 'GODREJCP.NS', lotSize: 500, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GODREJPROP', name: 'Godrej Properties', kind: 'stock', underlyingYahoo: 'GODREJPROP.NS', lotSize: 325, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GRASIM', name: 'Grasim Industries', kind: 'stock', underlyingYahoo: 'GRASIM.NS', lotSize: 250, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'GVT&D', name: 'GE Vernova T&D India', kind: 'stock', underlyingYahoo: 'GVT&D.NS', lotSize: 125, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HAL', name: 'Hindustan Aeronaut.', kind: 'stock', underlyingYahoo: 'HAL.NS', lotSize: 150, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HAVELLS', name: 'Havells India', kind: 'stock', underlyingYahoo: 'HAVELLS.NS', lotSize: 500, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HCLTECH', name: 'HCL Technologies', kind: 'stock', underlyingYahoo: 'HCLTECH.NS', lotSize: 400, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HDFCAMC', name: 'HDFC Asset Mgmt Co', kind: 'stock', underlyingYahoo: 'HDFCAMC.NS', lotSize: 300, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', kind: 'stock', underlyingYahoo: 'HDFCBANK.NS', lotSize: 650, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HDFCLIFE', name: 'HDFC Life Insurance', kind: 'stock', underlyingYahoo: 'HDFCLIFE.NS', lotSize: 1100, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp', kind: 'stock', underlyingYahoo: 'HEROMOTOCO.NS', lotSize: 150, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HINDALCO', name: 'Hindalco Industries', kind: 'stock', underlyingYahoo: 'HINDALCO.NS', lotSize: 700, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HINDPETRO', name: 'HPCL', kind: 'stock', underlyingYahoo: 'HINDPETRO.NS', lotSize: 2025, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever', kind: 'stock', underlyingYahoo: 'HINDUNILVR.NS', lotSize: 300, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HINDZINC', name: 'Hindustan Zinc', kind: 'stock', underlyingYahoo: 'HINDZINC.NS', lotSize: 1225, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'HYUNDAI', name: 'Hyundai Motor India', kind: 'stock', underlyingYahoo: 'HYUNDAI.NS', lotSize: 275, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', kind: 'stock', underlyingYahoo: 'ICICIBANK.NS', lotSize: 700, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ICICIGI', name: 'ICICI Lombard Gen.', kind: 'stock', underlyingYahoo: 'ICICIGI.NS', lotSize: 325, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ICICILIFE', name: 'ICICI Life Insurance', kind: 'stock', underlyingYahoo: 'ICICILIFE.NS', lotSize: 925, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'IDEA', name: 'Vodafone Idea', kind: 'stock', underlyingYahoo: 'IDEA.NS', lotSize: 71475, tickSize: 0.05, strikeStep: 1, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'IDFCFIRSTB', name: 'IDFC First Bank', kind: 'stock', underlyingYahoo: 'IDFCFIRSTB.NS', lotSize: 9275, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'INDHOTEL', name: 'The Indian Hotels Co', kind: 'stock', underlyingYahoo: 'INDHOTEL.NS', lotSize: 1000, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'INDIANB', name: 'Indian Bank', kind: 'stock', underlyingYahoo: 'INDIANB.NS', lotSize: 1000, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'INDIGO', name: 'Interglobe Aviation', kind: 'stock', underlyingYahoo: 'INDIGO.NS', lotSize: 150, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'INDUSINDBK', name: 'IndusInd Bank', kind: 'stock', underlyingYahoo: 'INDUSINDBK.NS', lotSize: 700, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'INDUSTOWER', name: 'Indus Towers', kind: 'stock', underlyingYahoo: 'INDUSTOWER.NS', lotSize: 1700, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'INFY', name: 'Infosys', kind: 'stock', underlyingYahoo: 'INFY.NS', lotSize: 400, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'INOXWIND', name: 'INOX Wind', kind: 'stock', underlyingYahoo: 'INOXWIND.NS', lotSize: 6400, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'IOC', name: 'Indian Oil Corpn.', kind: 'stock', underlyingYahoo: 'IOC.NS', lotSize: 4875, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'IRFC', name: 'IRFC', kind: 'stock', underlyingYahoo: 'IRFC.NS', lotSize: 5425, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ITC', name: 'ITC', kind: 'stock', underlyingYahoo: 'ITC.NS', lotSize: 1725, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'JINDALSTEL', name: 'Jindal Steel', kind: 'stock', underlyingYahoo: 'JINDALSTEL.NS', lotSize: 625, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'JIOFIN', name: 'JIO Financial Serv.', kind: 'stock', underlyingYahoo: 'JIOFIN.NS', lotSize: 2350, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'JSWENERGY', name: 'JSW Energy', kind: 'stock', underlyingYahoo: 'JSWENERGY.NS', lotSize: 1075, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'JSWSTEEL', name: 'JSW Steel', kind: 'stock', underlyingYahoo: 'JSWSTEEL.NS', lotSize: 675, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'JUBLFOOD', name: 'Jubilant Foodworks', kind: 'stock', underlyingYahoo: 'JUBLFOOD.NS', lotSize: 1250, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'KALYANKJIL', name: 'Kalyan Jewellers', kind: 'stock', underlyingYahoo: 'KALYANKJIL.NS', lotSize: 1350, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'KARURVYSYA', name: 'Karur Vysya Bank', kind: 'stock', underlyingYahoo: 'KARURVYSYA.NS', lotSize: 1550, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'KAYNES', name: 'Kaynes Technology', kind: 'stock', underlyingYahoo: 'KAYNES.NS', lotSize: 150, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'KEI', name: 'KEI Industries', kind: 'stock', underlyingYahoo: 'KEI.NS', lotSize: 175, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'KFINTECH', name: 'KFin Technologies', kind: 'stock', underlyingYahoo: 'KFINTECH.NS', lotSize: 575, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank', kind: 'stock', underlyingYahoo: 'KOTAKBANK.NS', lotSize: 2000, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'KPITTECH', name: 'KPIT Tech', kind: 'stock', underlyingYahoo: 'KPITTECH.NS', lotSize: 775, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LAURUSLABS', name: 'Laurus Labs', kind: 'stock', underlyingYahoo: 'LAURUSLABS.NS', lotSize: 425, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LICHSGFIN', name: 'LIC Housing Finance', kind: 'stock', underlyingYahoo: 'LICHSGFIN.NS', lotSize: 1000, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LICI', name: 'Life Insurance Corp.', kind: 'stock', underlyingYahoo: 'LICI.NS', lotSize: 1400, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LODHA', name: 'Lodha Developers', kind: 'stock', underlyingYahoo: 'LODHA.NS', lotSize: 625, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LT', name: 'L&T', kind: 'stock', underlyingYahoo: 'LT.NS', lotSize: 175, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LTF', name: 'L&T Finance', kind: 'stock', underlyingYahoo: 'LTF.NS', lotSize: 2250, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LTM', name: 'LTM', kind: 'stock', underlyingYahoo: 'LTM.NS', lotSize: 150, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'LUPIN', name: 'Lupin', kind: 'stock', underlyingYahoo: 'LUPIN.NS', lotSize: 425, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'M&M', name: 'Mahindra & Mahindra', kind: 'stock', underlyingYahoo: 'M&M.NS', lotSize: 200, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MAHABANK', name: 'Bank of Maharashtra', kind: 'stock', underlyingYahoo: 'MAHABANK.NS', lotSize: 6500, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MANAPPURAM', name: 'Manappuram Finance', kind: 'stock', underlyingYahoo: 'MANAPPURAM.NS', lotSize: 3000, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MANKIND', name: 'Mankind Pharma', kind: 'stock', underlyingYahoo: 'MANKIND.NS', lotSize: 250, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MARICO', name: 'Marico', kind: 'stock', underlyingYahoo: 'MARICO.NS', lotSize: 1200, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India', kind: 'stock', underlyingYahoo: 'MARUTI.NS', lotSize: 50, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MAXHEALTH', name: 'Max Healthcare Inst.', kind: 'stock', underlyingYahoo: 'MAXHEALTH.NS', lotSize: 525, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MAZDOCK', name: 'Mazagon Dock Ship.', kind: 'stock', underlyingYahoo: 'MAZDOCK.NS', lotSize: 225, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MCX', name: 'MCX', kind: 'stock', underlyingYahoo: 'MCX.NS', lotSize: 225, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MFSL', name: 'Max Financial Serv.', kind: 'stock', underlyingYahoo: 'MFSL.NS', lotSize: 400, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MOTHERSON', name: 'Samvardhana Motherson', kind: 'stock', underlyingYahoo: 'MOTHERSON.NS', lotSize: 6150, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MOTILALOFS', name: 'MO Financial', kind: 'stock', underlyingYahoo: 'MOTILALOFS.NS', lotSize: 775, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MPHASIS', name: 'Mphasis', kind: 'stock', underlyingYahoo: 'MPHASIS.NS', lotSize: 275, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'MUTHOOTFIN', name: 'Muthoot Finance', kind: 'stock', underlyingYahoo: 'MUTHOOTFIN.NS', lotSize: 275, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NAM-INDIA', name: 'Nippon LifeInd.Asset', kind: 'stock', underlyingYahoo: 'NAM-INDIA.NS', lotSize: 625, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NATIONALUM', name: 'NALCO', kind: 'stock', underlyingYahoo: 'NATIONALUM.NS', lotSize: 1875, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NAUKRI', name: 'Info Edge (India)', kind: 'stock', underlyingYahoo: 'NAUKRI.NS', lotSize: 550, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NAVINFLUOR', name: 'Navin Fluorine Intl.', kind: 'stock', underlyingYahoo: 'NAVINFLUOR.NS', lotSize: 75, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NBCC', name: 'NBCC (India)', kind: 'stock', underlyingYahoo: 'NBCC.NS', lotSize: 6500, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NESTLEIND', name: 'Nestle India', kind: 'stock', underlyingYahoo: 'NESTLEIND.NS', lotSize: 500, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NHPC', name: 'NHPC', kind: 'stock', underlyingYahoo: 'NHPC.NS', lotSize: 6950, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NMDC', name: 'NMDC', kind: 'stock', underlyingYahoo: 'NMDC.NS', lotSize: 6750, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NTPC', name: 'NTPC', kind: 'stock', underlyingYahoo: 'NTPC.NS', lotSize: 1500, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'NYKAA', name: 'FSN E-Comm. Ventur.', kind: 'stock', underlyingYahoo: 'NYKAA.NS', lotSize: 3125, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'OBEROIRLTY', name: 'Oberoi Realty', kind: 'stock', underlyingYahoo: 'OBEROIRLTY.NS', lotSize: 350, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'OFSS', name: 'Oracle Finl. Service', kind: 'stock', underlyingYahoo: 'OFSS.NS', lotSize: 50, tickSize: 0.05, strikeStep: 500, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'OIL', name: 'Oil India', kind: 'stock', underlyingYahoo: 'OIL.NS', lotSize: 1400, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ONGC', name: 'ONGC', kind: 'stock', underlyingYahoo: 'ONGC.NS', lotSize: 2250, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PAGEIND', name: 'Page Industries', kind: 'stock', underlyingYahoo: 'PAGEIND.NS', lotSize: 20, tickSize: 0.05, strikeStep: 1000, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PATANJALI', name: 'Patanjali Foods', kind: 'stock', underlyingYahoo: 'PATANJALI.NS', lotSize: 1075, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PAYTM', name: 'Paytm', kind: 'stock', underlyingYahoo: 'PAYTM.NS', lotSize: 725, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PERSISTENT', name: 'Persistent Systems', kind: 'stock', underlyingYahoo: 'PERSISTENT.NS', lotSize: 125, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PETRONET', name: 'Petronet LNG', kind: 'stock', underlyingYahoo: 'PETRONET.NS', lotSize: 1900, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PFC', name: 'Power Finance Corpn.', kind: 'stock', underlyingYahoo: 'PFC.NS', lotSize: 1300, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PGEL', name: 'PG Electroplast', kind: 'stock', underlyingYahoo: 'PGEL.NS', lotSize: 950, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PHOENIXLTD', name: 'Phoenix Mills', kind: 'stock', underlyingYahoo: 'PHOENIXLTD.NS', lotSize: 350, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PIDILITIND', name: 'Pidilite Industries', kind: 'stock', underlyingYahoo: 'PIDILITIND.NS', lotSize: 500, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PIIND', name: 'PI Industries', kind: 'stock', underlyingYahoo: 'PIIND.NS', lotSize: 175, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PNB', name: 'PNB', kind: 'stock', underlyingYahoo: 'PNB.NS', lotSize: 8000, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PNBHOUSING', name: 'PNB Housing Finance', kind: 'stock', underlyingYahoo: 'PNBHOUSING.NS', lotSize: 650, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'POLICYBZR', name: 'PolicyBazaar', kind: 'stock', underlyingYahoo: 'POLICYBZR.NS', lotSize: 350, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'POLYCAB', name: 'Polycab India', kind: 'stock', underlyingYahoo: 'POLYCAB.NS', lotSize: 125, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'POWERGRID', name: 'Power Grid Corpn.', kind: 'stock', underlyingYahoo: 'POWERGRID.NS', lotSize: 1900, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'POWERINDIA', name: 'Hitachi Energy', kind: 'stock', underlyingYahoo: 'POWERINDIA.NS', lotSize: 25, tickSize: 0.05, strikeStep: 1000, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PREMIERENE', name: 'Premier Energies', kind: 'stock', underlyingYahoo: 'PREMIERENE.NS', lotSize: 650, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'PRESTIGE', name: 'Prestige Estates', kind: 'stock', underlyingYahoo: 'PRESTIGE.NS', lotSize: 450, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'RADICO', name: 'Radico Khaitan', kind: 'stock', underlyingYahoo: 'RADICO.NS', lotSize: 150, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'RBLBANK', name: 'RBL Bank', kind: 'stock', underlyingYahoo: 'RBLBANK.NS', lotSize: 3175, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'RECLTD', name: 'RECL', kind: 'stock', underlyingYahoo: 'RECLTD.NS', lotSize: 1575, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'RELIANCE', name: 'Reliance Industries', kind: 'stock', underlyingYahoo: 'RELIANCE.NS', lotSize: 500, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'RVNL', name: 'Rail Vikas Nigam', kind: 'stock', underlyingYahoo: 'RVNL.NS', lotSize: 1925, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SAGILITY', name: 'Sagility', kind: 'stock', underlyingYahoo: 'SAGILITY.NS', lotSize: 12000, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SAIL', name: 'Steel Authority', kind: 'stock', underlyingYahoo: 'SAIL.NS', lotSize: 4700, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SBICARD', name: 'SBI Cards & Payment', kind: 'stock', underlyingYahoo: 'SBICARD.NS', lotSize: 800, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SBILIFE', name: 'SBI Life Insurance', kind: 'stock', underlyingYahoo: 'SBILIFE.NS', lotSize: 375, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SBIN', name: 'State Bank Of India', kind: 'stock', underlyingYahoo: 'SBIN.NS', lotSize: 750, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SHREECEM', name: 'Shree Cement', kind: 'stock', underlyingYahoo: 'SHREECEM.NS', lotSize: 25, tickSize: 0.05, strikeStep: 500, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SHRIRAMFIN', name: 'Shriram Finance', kind: 'stock', underlyingYahoo: 'SHRIRAMFIN.NS', lotSize: 825, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SIEMENS', name: 'Siemens', kind: 'stock', underlyingYahoo: 'SIEMENS.NS', lotSize: 175, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SOLARINDS', name: 'Solar Industries Ind', kind: 'stock', underlyingYahoo: 'SOLARINDS.NS', lotSize: 25, tickSize: 0.05, strikeStep: 500, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SONACOMS', name: 'Sona BLW Precision', kind: 'stock', underlyingYahoo: 'SONACOMS.NS', lotSize: 1225, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SRF', name: 'SRF', kind: 'stock', underlyingYahoo: 'SRF.NS', lotSize: 200, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SUNPHARMA', name: 'Sun Pharma. Inds.', kind: 'stock', underlyingYahoo: 'SUNPHARMA.NS', lotSize: 350, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SUPREMEIND', name: 'Supreme Industries', kind: 'stock', underlyingYahoo: 'SUPREMEIND.NS', lotSize: 175, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SUZLON', name: 'Suzlon Energy', kind: 'stock', underlyingYahoo: 'SUZLON.NS', lotSize: 12700, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SWIGGY', name: 'Swiggy', kind: 'stock', underlyingYahoo: 'SWIGGY.NS', lotSize: 1825, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'SYRMA', name: 'Syrma SGS Technology', kind: 'stock', underlyingYahoo: 'SYRMA.NS', lotSize: 325, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TATACONSUM', name: 'Tata Consumer Prod.', kind: 'stock', underlyingYahoo: 'TATACONSUM.NS', lotSize: 550, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TATAELXSI', name: 'Tata Elxsi', kind: 'stock', underlyingYahoo: 'TATAELXSI.NS', lotSize: 125, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TATAPOWER', name: 'Tata Power', kind: 'stock', underlyingYahoo: 'TATAPOWER.NS', lotSize: 1450, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TATASTEEL', name: 'Tata Steel', kind: 'stock', underlyingYahoo: 'TATASTEEL.NS', lotSize: 2750, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TCS', name: 'TCS', kind: 'stock', underlyingYahoo: 'TCS.NS', lotSize: 225, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TECHM', name: 'Tech Mahindra', kind: 'stock', underlyingYahoo: 'TECHM.NS', lotSize: 1200, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TIINDIA', name: 'Tube Investments', kind: 'stock', underlyingYahoo: 'TIINDIA.NS', lotSize: 200, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TITAN', name: 'Titan Company', kind: 'stock', underlyingYahoo: 'TITAN.NS', lotSize: 175, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TMPV', name: 'Tata Motors Passenger', kind: 'stock', underlyingYahoo: 'TMPV.NS', lotSize: 1600, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TORNTPHARM', name: 'Torrent Pharma', kind: 'stock', underlyingYahoo: 'TORNTPHARM.NS', lotSize: 125, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TRENT', name: 'Trent', kind: 'stock', underlyingYahoo: 'TRENT.NS', lotSize: 225, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'TVSMOTOR', name: 'TVS Motor Company', kind: 'stock', underlyingYahoo: 'TVSMOTOR.NS', lotSize: 175, tickSize: 0.05, strikeStep: 100, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'UJJIVANSFB', name: 'Ujjivan Small Fin', kind: 'stock', underlyingYahoo: 'UJJIVANSFB.NS', lotSize: 8000, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement', kind: 'stock', underlyingYahoo: 'ULTRACEMCO.NS', lotSize: 50, tickSize: 0.05, strikeStep: 200, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'UNIONBANK', name: 'Union Bank of India', kind: 'stock', underlyingYahoo: 'UNIONBANK.NS', lotSize: 4425, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'UNITDSPR', name: 'United Spirits', kind: 'stock', underlyingYahoo: 'UNITDSPR.NS', lotSize: 400, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'UNOMINDA', name: 'UNO Minda', kind: 'stock', underlyingYahoo: 'UNOMINDA.NS', lotSize: 550, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'UPL', name: 'UPL', kind: 'stock', underlyingYahoo: 'UPL.NS', lotSize: 1355, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'VBL', name: 'Varun Beverages', kind: 'stock', underlyingYahoo: 'VBL.NS', lotSize: 1275, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'VEDL', name: 'Vedanta', kind: 'stock', underlyingYahoo: 'VEDL.NS', lotSize: 1150, tickSize: 0.05, strikeStep: 10, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'VMM', name: 'Vishal Mega Mart', kind: 'stock', underlyingYahoo: 'VMM.NS', lotSize: 4850, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'VOLTAS', name: 'Voltas', kind: 'stock', underlyingYahoo: 'VOLTAS.NS', lotSize: 375, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'WAAREEENER', name: 'Waaree Energies', kind: 'stock', underlyingYahoo: 'WAAREEENER.NS', lotSize: 175, tickSize: 0.05, strikeStep: 40, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'WIPRO', name: 'Wipro', kind: 'stock', underlyingYahoo: 'WIPRO.NS', lotSize: 3000, tickSize: 0.05, strikeStep: 5, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'YESBANK', name: 'Yes Bank', kind: 'stock', underlyingYahoo: 'YESBANK.NS', lotSize: 31100, tickSize: 0.05, strikeStep: 2, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
  { symbol: 'ZYDUSLIFE', name: 'Zydus', kind: 'stock', underlyingYahoo: 'ZYDUSLIFE.NS', lotSize: 450, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 4, weekly: false }, ivFactor: 1, fallbackIv: 0.28 },
];

export interface FnoInstrumentSpecRow {
  symbol: string; name: string; kind: string; exchange: string; underlying_yahoo: string;
  lot_size: number; strike_step: number | string; tick_size: number | string; expiry_weekday: number;
  weekly_expiry: boolean; iv_factor: number | string; fallback_iv: number | string; is_active: boolean; sort_order?: number;
  contract_months?: unknown; review_due?: string | null;
}

let registry: FnoInstrument[] = [...FNO_INSTRUMENTS];
let inactive = new Set<string>();

/** Maps admin spec rows onto instruments; invalid rows are skipped. */
export function specRowsToInstruments(rows: FnoInstrumentSpecRow[]): { instruments: FnoInstrument[]; inactive: string[] } {
  const instruments: FnoInstrument[] = [];
  const off: string[] = [];
  for (const r of [...rows].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))) {
    const lot = Number(r.lot_size), step = Number(r.strike_step), tick = Number(r.tick_size), wd = Number(r.expiry_weekday);
    if (!r.symbol || !(lot > 0) || !(step > 0) || !(tick > 0) || !(wd >= 1 && wd <= 5)) continue;
    const kind: InstrumentKind = r.kind === 'commodity' ? 'commodity' : r.kind === 'stock' ? 'stock' : 'index';
    const exchange: FnoInstrument['exchange'] = r.exchange === 'MCX' ? 'MCX' : r.exchange === 'BSE' ? 'BSE' : 'NSE';
    instruments.push({
      symbol: r.symbol, name: r.name, kind, underlyingYahoo: r.underlying_yahoo,
      lotSize: lot, tickSize: tick, strikeStep: step, exchange,
      expiry: { weekday: wd as ExpiryRule['weekday'], weekly: !!r.weekly_expiry },
      ivFactor: Number(r.iv_factor) > 0 ? Number(r.iv_factor) : 1, fallbackIv: Number(r.fallback_iv) > 0 ? Number(r.fallback_iv) : 0.15,
      contractMonths: parseContractMonths(r.contract_months), reviewDue: r.review_due ?? undefined,
    });
    if (!r.is_active) off.push(r.symbol);
  }
  return { instruments, inactive: off };
}

/** Applies the admin-managed instrument list; an empty list keeps the built-in defaults. */
export function setFnoInstruments(rows: FnoInstrumentSpecRow[] | null): void {
  const mapped = rows ? specRowsToInstruments(rows) : { instruments: [], inactive: [] };
  // Merge: DB rows win per symbol, built-ins fill in whatever the DB omits.
  // Lovable's fno_instrument_specs only has indices + stocks (no MCX rows), so
  // replacing wholesale dropped GOLD/SILVER/CRUDEOIL/NATURALGAS/COPPER and broke
  // the /mcx page and the commodity entries in the F&O picker.
  const bySymbol = new Map<string, FnoInstrument>();
  for (const b of FNO_INSTRUMENTS) bySymbol.set(b.symbol, b);
  for (const d of mapped.instruments) bySymbol.set(d.symbol, d);
  registry = [...bySymbol.values()];
  inactive = new Set(mapped.inactive);
}

/** Every known instrument (including inactive ones, so open positions keep their spec). */
export function allInstruments(): readonly FnoInstrument[] { return registry; }
/** Instruments open for new practice orders. */
export function activeInstruments(): FnoInstrument[] { return registry.filter(i => !inactive.has(i.symbol)); }
export function isInstrumentActive(symbol: string): boolean { return !inactive.has(symbol) && registry.some(i => i.symbol === symbol); }

export function findInstrument(symbol: string): FnoInstrument | undefined {
  return registry.find(item => item.symbol === symbol);
}

export function parseContractMonths(value: unknown): NonNullable<FnoInstrument['contractMonths']> {
  const out: NonNullable<FnoInstrument['contractMonths']> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [month, raw] of Object.entries(value)) {
    if (!/^\d{4}-\d{2}$/.test(month) || !raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const lot = Number(entry.lot_size), step = Number(entry.strike_step);
    if (Number.isInteger(lot) && lot > 0 && Number.isFinite(step) && step > 0) out[month] = { lot_size: lot, strike_step: step, strike_steps: Array.isArray(entry.strike_steps) ? entry.strike_steps.filter((v): v is number => typeof v === 'number' && v > 0) : undefined };
  }
  return out;
}

/** Snapshot the selected expiry's metadata; existing ledgers retain their own lots.
 *  For stocks: prefer a per-month contractMonths override (SEBI-approved lot
 *  changes), else fall back to the top-level lotSize / strikeStep that the
 *  catalog ships with. We stopped throwing here because the full 218-stock
 *  catalog ships with a baseline lot size per stock; monthly overrides are
 *  layered on top via admin spec rows when they change. */
export function instrumentForExpiry(inst: FnoInstrument, expiry: string): FnoInstrument {
  const month = inst.contractMonths?.[expiry.slice(0, 7)];
  return month ? { ...inst, lotSize: month.lot_size, strikeStep: month.strike_step } : inst;
}

export const segmentOf = (exchange: FnoInstrument['exchange'] | undefined): Segment => (exchange === 'MCX' ? 'MCX' : 'FNO');

/** The exchange trades at some time of this day: a regular trading day, or one with a special session. */
export const tradesOn = (exchange: FnoInstrument['exchange'] | undefined, day: string): boolean =>
  !!specialSession(segmentOf(exchange), day) || isTradingDay(Date.parse(`${day}T12:00:00+05:30`), 'IN');

/** MCX commodity session: trading day, 09:00–23:30 IST. */
export function isMcxMarketOpen(nowMs: number): boolean {
  const day = istDate(nowMs);
  if (!tradesOn('MCX', day)) return false;
  return nowMs >= sessionOpenMs('MCX', day) && nowMs < sessionCloseMs({ exchange: 'MCX', kind: 'commodity' }, day);
}

/** Market-open check for the instrument's exchange (MCX has longer hours than NSE/BSE). */
export function isMarketOpenFor(inst: FnoInstrument, nowMs: number): boolean {
  return inst.exchange === 'MCX' ? isMcxMarketOpen(nowMs) : isFnoMarketOpen(nowMs);
}

/** Some F&O exchange is trading, so waiting orders have to be checked. */
export const isAnyFnoMarketOpen = (nowMs: number) => isFnoMarketOpen(nowMs) || isMcxMarketOpen(nowMs);

/** When NSE and BSE derivatives stop trading on a day. The exchange has moved this twice in 2026. */
const FNO_CLOSE: readonly [from: string, close: string][] = [['2026-12-07', '15:45'], ['2026-08-03', '15:40'], ['', '15:30']];
const fnoClose = (day: string) => FNO_CLOSE.find(([from]) => day >= from)![1];

const newYorkHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' });
/** Commodities follow the US market: until 23:30 IST in its summer time, until 23:55 in winter. */
const mcxClose = (day: string) => (newYorkHour.format(Date.parse(`${day}T12:00:00Z`)) === '08' ? '23:30' : '23:55');

/** Opening time of a trading day: MCX 09:00, NSE and BSE derivatives 09:15 IST, or that of a special session. */
export function sessionOpenMs(exchange: FnoInstrument['exchange'], day: string): number {
  const opens = specialSession(segmentOf(exchange), day)?.opens ?? (exchange === 'MCX' ? '09:00' : '09:15');
  return Date.parse(`${day}T${opens}:00+05:30`);
}

/** The next opening after `nowMs`, past weekends and holidays. Null when the calendar has none within a month. */
export function nextSessionOpenMs(exchange: FnoInstrument['exchange'], nowMs: number): number | null {
  for (let i = 0; i < 31; i += 1) {
    const day = istDate(nowMs + i * 86_400_000);
    const open = sessionOpenMs(exchange, day);
    if (open > nowMs && tradesOn(exchange, day)) return open;
  }
  return null;
}

/** End of the instrument's session on a day: 15:45 IST for NSE and BSE, late evening for commodities.
 *  With `expiry`, the end for that contract: an index contract stops at 15:30 on its last day.
 *  A special session has its own end. */
export function sessionCloseMs(inst: Pick<FnoInstrument, 'exchange' | 'kind'> | undefined, day: string, expiry?: string): number {
  const own = specialSession(segmentOf(inst?.exchange), day);
  if (own) return Date.parse(`${day}T${own.closes}:00+05:30`);
  const close = inst?.exchange === 'MCX' ? mcxClose(day) : expiry === day && inst?.kind === 'index' ? '15:30' : fnoClose(day);
  return Date.parse(`${day}T${close}:00+05:30`);
}

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Expiry instant: 15:30 IST on the expiry date (YYYY-MM-DD). */
export function expiryMs(expiry: string): number {
  return Date.parse(`${expiry}T15:30:00+05:30`);
}

/** Today's IST calendar date. */
export function istDate(nowMs: number): string {
  return ymd(new Date(nowMs + IST_OFFSET_MS));
}

function isExchangeDay(date: Date): boolean {
  // Noon IST on that calendar date.
  return isTradingDay(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 6, 30), 'IN');
}

/** Moves a holiday expiry to the previous trading day (exchange practice). */
function adjustForHoliday(date: Date): Date {
  const d = new Date(date);
  for (let i = 0; i < 10 && !isExchangeDay(d); i++) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

function lastWeekdayOfMonth(year: number, month0: number, weekday: number): Date {
  const d = new Date(Date.UTC(year, month0 + 1, 0));
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

/**
 * Weekly (when the segment lists weeklies) + next three monthly expiries,
 * holiday-adjusted, excluding any whose 15:30 IST close has passed.
 */
export function listExpiries(inst: FnoInstrument, nowMs: number, weeklyCount = 4): string[] {
  const out = new Set<string>();
  const today = new Date(Date.parse(`${istDate(nowMs)}T00:00:00Z`));
  const live = (d: Date) => expiryMs(ymd(d)) > nowMs;
  if (inst.expiry.weekly) {
    const d = new Date(today);
    while (d.getUTCDay() !== inst.expiry.weekday) d.setUTCDate(d.getUTCDate() + 1);
    for (let guard = 0; out.size < weeklyCount && guard < 20; guard++) {
      const adj = adjustForHoliday(d);
      if (live(adj)) out.add(ymd(adj));
      d.setUTCDate(d.getUTCDate() + 7);
    }
  }
  let months = 0;
  for (let m = 0; months < 3 && m < 6; m++) {
    const adj = adjustForHoliday(lastWeekdayOfMonth(today.getUTCFullYear(), today.getUTCMonth() + m, inst.expiry.weekday));
    if (live(adj)) { out.add(ymd(adj)); months++; }
  }
  return [...out].sort().filter(date => inst.kind !== 'stock' || !!inst.contractMonths?.[date.slice(0, 7)]);
}

/** True if `expiry` is the monthly (last-week) contract for its month. */
export function isMonthlyExpiry(inst: FnoInstrument, expiry: string): boolean {
  const d = new Date(`${expiry}T00:00:00Z`);
  // An empty or malformed date never matches a weekday, so the search below would never end.
  if (Number.isNaN(d.getTime())) return false;
  // MCX lists monthly contracts only, on each commodity's own calendar rather than a fixed weekday.
  if (inst.exchange === 'MCX') return true;
  return ymd(adjustForHoliday(lastWeekdayOfMonth(d.getUTCFullYear(), d.getUTCMonth(), inst.expiry.weekday))) === expiry;
}

/** Error message when an expiry is not tradable for the instrument, else null. */
export function validateFnoExpiry(inst: FnoInstrument, expiry: string, expiries: string[], futuresExpiries: string[]): string | null {
  if (!expiries.includes(expiry) && !futuresExpiries.includes(expiry)) return 'Expiry is not open for trading.';
  return null;
}

/** NSE/BSE derivatives session: trading day, 09:15–15:45 IST (see FNO_CLOSE). */
export function isFnoMarketOpen(nowMs: number): boolean {
  const day = istDate(nowMs);
  if (!tradesOn('NSE', day)) return false;
  return nowMs >= sessionOpenMs('NSE', day) && nowMs < sessionCloseMs(undefined, day);
}
