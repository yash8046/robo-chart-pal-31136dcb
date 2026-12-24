/**
 * the upstream adapter for fno-live — mirrors the exact endpoints the ZeroStake APK
 * calls (confirmed by reversing libapp.so + live capture against the upstream).
 *
 * APIs the APK uses (all unauthenticated, the same ones the web client hits):
 *
 *   Option chain (NSE/BSE, index + equity):
 *     GET /v1/api/option_chain_service/v1/option_chain/derivatives/{searchId}
 *       ?expiry={YYYY-MM-DD}  (optional; omit for current/all)
 *
 *   Option chain (MCX commodities):
 *     GET /v1/api/commodity_fo/commodity/option_chain_service/v1/option_chain/derivatives/{searchId}
 *
 *   Returns one JSON payload with EVERYTHING:
 *     { optionChain: { optionChains: [{ strikePrice, callOption, putOption }],
 *                       expiryDetailsDto: { currentExpiry, expiryDates, expiryLotSize } },
 *       futures:    [...],   // NSE/BSE
 *       futureDtos: [...],   // MCX
 *       livePrice:  {...},   // underlying spot (LIVE_INDEX for indices)
 *       company:    {...} }
 *   strikePrice is paise (×100). Legs carry { upstreamContractId, token, marketLot,
 *   exchange, ltp, open/high/low/close, dayChange, dayChangePerc, openInterest,
 *   prevOpenInterest, volume, longDisplayName, markers }.
 *
 *   Live refresh (POST with JSON-array body of upstreamContractId):
 *     POST /v1/api/stocks_fo_data/v1/tr_live_prices/exchange/{NSE|BSE}/segment/FNO/latest_prices_batch
 *     POST /v1/api/commodity_fo/v1/tr_live_prices/exchange/MCX/segment/COMMODITY/latest_prices_batch
 *
 * The slug the upstream expects is the `search_id` with dashes, lowercase (NIFTY →
 * "nifty", BANKNIFTY → "nifty-bank", FINNIFTY → "nifty-financial-services", MCX
 * commodities → "mcx_gold"/"mcx_silver"/…). Using the raw symbol like "NIFTY"
 * returns only an optionChainConfig stub, which is what the previous adapter did.
 *
 * NOT a licensed data feed. the upstream can block or reshape these responses.
 *
 * Env:
 *   UPSTREAM_TIMEOUT_MS      – request timeout (default 15000, max 30000)
 *   UPSTREAM_MIN_INTERVAL    – min seconds between fetches per instrument (default 30)
 *   UPSTREAM_DISABLED        – 'true' to force the source off (operational kill)
 */

import { type SourceAdapter } from './adapter.ts';
import { chartAuthHeaders } from './chartAuth.ts';
import { istDate, SourceError, type Contract, type ContractKind, type Instrument, type Rights, type Snapshot, type Underlying } from './model.ts';
import { upstreamBase, upstreamHeaders } from '../upstream/config.ts';

export const SOURCE_ID = 'upstream-api';

interface UpstreamInstrument {
  symbol: string;               // canonical symbol (NIFTY, SENSEX, GOLD, …)
  name: string;
  slug: string;                 // the upstream searchId (nifty, sp-bse-sensex, mcx_gold, …)
  category: 'index' | 'equity' | 'commodity';
  exchange: 'NSE' | 'BSE' | 'MCX';
}

// Confirmed slug → data mapping from the APK's search endpoints.
export const UPSTREAM_INSTRUMENTS: UpstreamInstrument[] = [
  { symbol: 'NIFTY',       name: 'Nifty 50',                   slug: 'nifty',                    category: 'index',     exchange: 'NSE' },
  { symbol: 'BANKNIFTY',   name: 'Nifty Bank',                 slug: 'nifty-bank',               category: 'index',     exchange: 'NSE' },
  { symbol: 'FINNIFTY',    name: 'Nifty Financial Services',   slug: 'nifty-financial-services', category: 'index',     exchange: 'NSE' },
  { symbol: 'MIDCPNIFTY',  name: 'Nifty Midcap Select',        slug: 'nifty-midcap-select',      category: 'index',     exchange: 'NSE' },
  { symbol: 'SENSEX',      name: 'BSE Sensex',                 slug: 'sp-bse-sensex',            category: 'index',     exchange: 'BSE' },
  { symbol: 'BANKEX',      name: 'BSE Bankex',                 slug: 'sp-bse-bankex',            category: 'index',     exchange: 'BSE' },
  // Full MCX catalog — slugs pulled out of ZeroStake's libapp.so. Each one
  // maps to the upstream /commodity_fo/.../derivatives/{slug} endpoint.
  { symbol: 'GOLD',        name: 'Gold (MCX)',                 slug: 'mcx_gold',                 category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDM',       name: 'Gold Mini (MCX)',            slug: 'mcx_goldm',                category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDGUINEA',  name: 'Gold Guinea (MCX)',          slug: 'mcx_goldguinea',           category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDPETAL',   name: 'Gold Petal (MCX)',           slug: 'mcx_goldpetal',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'GOLDTEN',     name: 'Gold Ten (MCX)',             slug: 'mcx_goldten',              category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVER',      name: 'Silver (MCX)',               slug: 'mcx_silver',               category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVERM',     name: 'Silver Mini (MCX)',          slug: 'mcx_silverm',              category: 'commodity', exchange: 'MCX' },
  { symbol: 'SILVERMIC',   name: 'Silver Micro (MCX)',         slug: 'mcx_silvermic',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'COPPER',      name: 'Copper (MCX)',               slug: 'mcx_copper',               category: 'commodity', exchange: 'MCX' },
  { symbol: 'ZINC',        name: 'Zinc (MCX)',                 slug: 'mcx_zinc',                 category: 'commodity', exchange: 'MCX' },
  { symbol: 'ZINCMINI',    name: 'Zinc Mini (MCX)',            slug: 'mcx_zincmini',             category: 'commodity', exchange: 'MCX' },
  { symbol: 'ALUMINIUM',   name: 'Aluminium (MCX)',            slug: 'mcx_aluminium',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'NICKEL',      name: 'Nickel (MCX)',               slug: 'mcx_nickel',               category: 'commodity', exchange: 'MCX' },
  { symbol: 'CRUDEOIL',    name: 'Crude Oil (MCX)',            slug: 'mcx_crudeoil',             category: 'commodity', exchange: 'MCX' },
  { symbol: 'CRUDEOILM',   name: 'Crude Oil Mini (MCX)',       slug: 'mcx_crudeoilm',            category: 'commodity', exchange: 'MCX' },
  { symbol: 'NATURALGAS',  name: 'Natural Gas (MCX)',          slug: 'mcx_naturalgas',           category: 'commodity', exchange: 'MCX' },
  { symbol: 'NATGASMINI',  name: 'Natural Gas Mini (MCX)',     slug: 'mcx_natgasmini',           category: 'commodity', exchange: 'MCX' },
  // ── NSE F&O stocks (218) — slug resolved via the upstream search ───────────
  { symbol: '360ONE', name: '360 One Wam', slug: 'iifl-wealth-management-ltd-1568865430949', category: 'equity', exchange: 'NSE' },
  { symbol: 'ABB', name: 'ABB India', slug: 'abb-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ABCAPITAL', name: 'Aditya Birla Cap', slug: 'aditya-birla-capital-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ACUTAAS', name: 'Acutaas Chemicals', slug: 'ami-organics-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ADANIENSOL', name: 'Adani Energy Solut.', slug: 'adani-transmission-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ADANIENT', name: 'Adani Enterprises', slug: 'adani-enterprises-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ADANIGREEN', name: 'Adani Green Energy', slug: 'adani-green-energy-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ADANIPORTS', name: 'Adani Ports &Special', slug: 'adani-ports-and-special-economic-zone-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ADANIPOWER', name: 'Adani Power', slug: 'adani-power-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ALKEM', name: 'Alkem Laboratories', slug: 'alkem-laboratories-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'AMBER', name: 'Amber Enterprises', slug: 'amber-enterprises-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'AMBUJACEM', name: 'Ambuja Cements', slug: 'ambuja-cements-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ANANDRATHI', name: 'Anand Rathi Weal', slug: 'anand-rathi-wealth-services-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ANGELONE', name: 'Angel One', slug: 'angel-broking-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'APARINDS', name: 'Apar Industries', slug: 'apar-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'APLAPOLLO', name: 'APL Apollo Tubes', slug: 'apl-apollo-tubes-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals', slug: 'apollo-hospitals-enterprise-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ASHOKLEY', name: 'Ashok Leyland', slug: 'ashok-leyland-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ASIANPAINT', name: 'Asian Paints', slug: 'asian-paints-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ASTRAL', name: 'Astral', slug: 'astral-poly-technik-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ATHERENERG', name: 'Ather Energy', slug: 'ather-energy-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'AUBANK', name: 'AU Small Fin. Bank', slug: 'au-small-finance-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'AUROPHARMA', name: 'Aurobindo Pharma', slug: 'aurobindo-pharma-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'AXISBANK', name: 'Axis Bank', slug: 'axis-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto', slug: 'bajaj-auto-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv', slug: 'bajaj-finserv-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance', slug: 'bajaj-finance-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BANDHANBNK', name: 'Bandhan Bank', slug: 'bandhan-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BANKBARODA', name: 'Bank of Baroda', slug: 'bank-of-baroda', category: 'equity', exchange: 'NSE' },
  { symbol: 'BANKINDIA', name: 'Bank Of India', slug: 'bank-of-india', category: 'equity', exchange: 'NSE' },
  { symbol: 'BDL', name: 'Bharat Dynamics', slug: 'bharat-dynamics-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BEL', name: 'Bharat Electronics', slug: 'bharat-electronics-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BHARATFORG', name: 'Bharat Forge', slug: 'bharat-forge-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel', slug: 'bharti-airtel-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BHEL', name: 'Bharat Heavy Elect.', slug: 'bharat-heavy-electricals-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BIOCON', name: 'Biocon', slug: 'biocon-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BLUESTARCO', name: 'Blue Star', slug: 'blue-star-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BOSCHLTD', name: 'Bosch', slug: 'bosch-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BPCL', name: 'Bharat PetroleumCorp', slug: 'bharat-petroleum-corporation-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BRITANNIA', name: 'Britannia Industries', slug: 'britannia-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'BSE', name: 'BSE', slug: 'bse-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CAMS', name: 'Computer Age Mgmnt.', slug: 'computer-age-management-services-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CANBK', name: 'Canara Bank', slug: 'canara-bank', category: 'equity', exchange: 'NSE' },
  { symbol: 'CDSL', name: 'Central Dep. Service', slug: 'central-depository-services-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CGPOWER', name: 'CG Power & Ind.Sol.', slug: 'cg-power-industrial-solutions-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CHOLAFIN', name: 'Cholamandalam Invest', slug: 'cholamandalam-investment-finance-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CIPLA', name: 'Cipla', slug: 'cipla-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'COALINDIA', name: 'Coal India', slug: 'coal-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'COCHINSHIP', name: 'Cochin Shipyard', slug: 'cochin-shipyard-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'COFORGE', name: 'Coforge', slug: 'niit-technologies-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'COLPAL', name: 'Colgate-Palmolive(I)', slug: 'colgatepalmolive-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CONCOR', name: 'Container Corporat.', slug: 'container-corporation-of-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'COROMANDEL', name: 'Coromandel Intl', slug: 'coromandel-international-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CROMPTON', name: 'Crompton Greaves', slug: 'crompton-greaves-consumer-electricals-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CUB', name: 'City Union Bank', slug: 'city-union-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'CUMMINSIND', name: 'Cummins India', slug: 'cummins-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DABUR', name: 'Dabur India', slug: 'dabur-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DATAPATTNS', name: 'Data Patterns (I)', slug: 'data-patterns-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DELHIVERY', name: 'Delhivery', slug: 'delhivery-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DIVISLAB', name: 'Divis Laboratories', slug: 'divis-laboratories-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DIXON', name: 'Dixon Tech. (India)', slug: 'dixon-technologies-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DLF', name: 'DLF', slug: 'dlf-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DMART', name: 'Avenue Supermarts', slug: 'avenue-supermarts-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'DRREDDY', name: 'Dr. Reddys Labs.', slug: 'dr-reddys-laboratories-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'EICHERMOT', name: 'Eicher Motors', slug: 'eicher-motors-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ENRIN', name: 'Siemens Energy India', slug: 'siemens-energy-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ETERNAL', name: 'Eternal (Zomato)', slug: 'zomato-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'FEDERALBNK', name: 'The Federal Bank', slug: 'the-federal-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'FORCEMOT', name: 'Force Motors', slug: 'force-motors-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'FORTIS', name: 'Fortis Healthcare', slug: 'fortis-healthcare-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GAIL', name: 'GAIL (India)', slug: 'gail-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GLENMARK', name: 'Glenmark Pharma.', slug: 'glenmark-pharmaceuticals-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GMRAIRPORT', name: 'GMR Airports', slug: 'gmr-infrastructure-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GODFRYPHLP', name: 'Godfrey Phillips Ind', slug: 'godfrey-phillips-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GODREJCP', name: 'Godrej Consumer', slug: 'godrej-consumer-products-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GODREJPROP', name: 'Godrej Properties', slug: 'godrej-properties-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GRASIM', name: 'Grasim Industries', slug: 'grasim-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'GVT&D', name: 'GE Vernova T&D India', slug: 'ge-td-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HAL', name: 'Hindustan Aeronaut.', slug: 'hindustan-aeronautics-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HAVELLS', name: 'Havells India', slug: 'havells-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HCLTECH', name: 'HCL Technologies', slug: 'hcl-technologies-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HDFCAMC', name: 'HDFC Asset Mgmt Co', slug: 'hdfc-asset-management-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', slug: 'hdfc-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HDFCLIFE', name: 'HDFC Life Insurance', slug: 'hdfc-standard-life-insurance-co-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp', slug: 'hero-motocorp-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HINDALCO', name: 'Hindalco Industries', slug: 'hindalco-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HINDPETRO', name: 'HPCL', slug: 'hindustan-petroleum-corporation-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever', slug: 'hindustan-unilever-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HINDZINC', name: 'Hindustan Zinc', slug: 'hindustan-zinc-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'HYUNDAI', name: 'Hyundai Motor India', slug: 'hyundai-motor-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', slug: 'icici-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ICICIGI', name: 'ICICI Lombard Gen.', slug: 'icici-lombard-general-insurance-co-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ICICILIFE', name: 'ICICI Life Insurance', slug: 'icici-prudential-life-insurance-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'IDEA', name: 'Vodafone Idea', slug: 'vodafone-idea-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'IDFCFIRSTB', name: 'IDFC First Bank', slug: 'idfc-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'INDHOTEL', name: 'The Indian Hotels Co', slug: 'the-indian-hotels-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'INDIANB', name: 'Indian Bank', slug: 'indian-bank', category: 'equity', exchange: 'NSE' },
  { symbol: 'INDIGO', name: 'Interglobe Aviation', slug: 'interglobe-aviation-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'INDUSINDBK', name: 'IndusInd Bank', slug: 'indusind-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'INDUSTOWER', name: 'Indus Towers', slug: 'bharti-infratel-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'INFY', name: 'Infosys', slug: 'infosys-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'INOXWIND', name: 'INOX Wind', slug: 'inox-wind-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'IOC', name: 'Indian Oil Corpn.', slug: 'indian-oil-corporation-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'IRFC', name: 'IRFC', slug: 'indian-railway-finance-corporation-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ITC', name: 'ITC', slug: 'itc-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'JINDALSTEL', name: 'Jindal Steel', slug: 'jindal-steel-power-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'JIOFIN', name: 'JIO Financial Serv.', slug: 'jio-financial-services-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'JSWENERGY', name: 'JSW Energy', slug: 'jsw-energy-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'JSWSTEEL', name: 'JSW Steel', slug: 'jsw-steel-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'JUBLFOOD', name: 'Jubilant Foodworks', slug: 'jubilant-foodworks-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'KALYANKJIL', name: 'Kalyan Jewellers', slug: 'kalyan-jewellers-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'KARURVYSYA', name: 'Karur Vysya Bank', slug: 'karur-vysya-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'KAYNES', name: 'Kaynes Technology', slug: 'kaynes-technology-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'KEI', name: 'KEI Industries', slug: 'kei-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'KFINTECH', name: 'KFin Technologies', slug: 'kfin-technologies-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank', slug: 'kotak-mahindra-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'KPITTECH', name: 'KPIT Tech', slug: 'kpit-engineering-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'LAURUSLABS', name: 'Laurus Labs', slug: 'laurus-labs-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'LICHSGFIN', name: 'LIC Housing Finance', slug: 'lic-housing-finance-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'LICI', name: 'Life Insurance Corp.', slug: 'life-insurance-corporation-of-india', category: 'equity', exchange: 'NSE' },
  { symbol: 'LODHA', name: 'Lodha Developers', slug: 'lodha-developers-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'LT', name: 'L&T', slug: 'larsen-toubro-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'LTF', name: 'L&T Finance', slug: 'lt-finance-holdings-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'LTM', name: 'LTM', slug: 'larsen-toubro-infotech-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'LUPIN', name: 'Lupin', slug: 'lupin-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'M&M', name: 'Mahindra & Mahindra', slug: 'mahindra-mahindra-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MAHABANK', name: 'Bank of Maharashtra', slug: 'bank-of-maharashtra', category: 'equity', exchange: 'NSE' },
  { symbol: 'MANAPPURAM', name: 'Manappuram Finance', slug: 'manappuram-finance-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MANKIND', name: 'Mankind Pharma', slug: 'mankind-pharma-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MARICO', name: 'Marico', slug: 'marico-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India', slug: 'maruti-suzuki-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MAXHEALTH', name: 'Max Healthcare Inst.', slug: 'max-healthcare-institute-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MAZDOCK', name: 'Mazagon Dock Ship.', slug: 'mazagon-dock-shipbuilders-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MCX', name: 'MCX', slug: 'multi-commodity-exchange-of-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MFSL', name: 'Max Financial Serv.', slug: 'max-financial-services-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MOTHERSON', name: 'Samvardhana Motherson', slug: 'motherson-sumi-systems-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MOTILALOFS', name: 'MO Financial', slug: 'motilal-oswal-financial-services-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MPHASIS', name: 'Mphasis', slug: 'mphasis-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'MUTHOOTFIN', name: 'Muthoot Finance', slug: 'muthoot-finance-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NAM-INDIA', name: 'Nippon LifeInd.Asset', slug: 'reliance-nippon-life-asset-management-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NATIONALUM', name: 'NALCO', slug: 'national-aluminium-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NAUKRI', name: 'Info Edge (India)', slug: 'info-edge-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NAVINFLUOR', name: 'Navin Fluorine Intl.', slug: 'navin-fluorine-international-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NBCC', name: 'NBCC (India)', slug: 'nbcc-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NESTLEIND', name: 'Nestle India', slug: 'nestle-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NHPC', name: 'NHPC', slug: 'nhpc-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NMDC', name: 'NMDC', slug: 'nmdc-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NTPC', name: 'NTPC', slug: 'ntpc-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'NYKAA', name: 'FSN E-Comm. Ventur.', slug: 'fsn-ecommerce-ventures-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'OBEROIRLTY', name: 'Oberoi Realty', slug: 'oberoi-realty-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'OFSS', name: 'Oracle Finl. Service', slug: 'oracle-financial-services-software-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'OIL', name: 'Oil India', slug: 'oil-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ONGC', name: 'ONGC', slug: 'oil-natural-gas-corporation-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PAGEIND', name: 'Page Industries', slug: 'page-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PATANJALI', name: 'Patanjali Foods', slug: 'ruchi-soya-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PAYTM', name: 'Paytm', slug: 'one-communications-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PERSISTENT', name: 'Persistent Systems', slug: 'persistent-systems-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PETRONET', name: 'Petronet LNG', slug: 'petronet-lng-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PFC', name: 'Power Finance Corpn.', slug: 'power-finance-corporation-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PGEL', name: 'PG Electroplast', slug: 'pg-electroplast-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PHOENIXLTD', name: 'Phoenix Mills', slug: 'phoenix-mills-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PIDILITIND', name: 'Pidilite Industries', slug: 'pidilite-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PIIND', name: 'PI Industries', slug: 'pi-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PNB', name: 'PNB', slug: 'punjab-national-bank', category: 'equity', exchange: 'NSE' },
  { symbol: 'PNBHOUSING', name: 'PNB Housing Finance', slug: 'pnb-housing-finance-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'POLICYBZR', name: 'PolicyBazaar', slug: 'pb-fintech-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'POLYCAB', name: 'Polycab India', slug: 'polycab-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'POWERGRID', name: 'Power Grid Corpn.', slug: 'power-grid-corporation-of-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'POWERINDIA', name: 'Hitachi Energy', slug: 'abb-power-products-systems-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PREMIERENE', name: 'Premier Energies', slug: 'premier-energies-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'PRESTIGE', name: 'Prestige Estates', slug: 'prestige-estate-projects-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'RADICO', name: 'Radico Khaitan', slug: 'radico-khaitan-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'RBLBANK', name: 'RBL Bank', slug: 'rbl-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'RECLTD', name: 'RECL', slug: 'rec-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'RELIANCE', name: 'Reliance Industries', slug: 'reliance-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'RVNL', name: 'Rail Vikas Nigam', slug: 'rail-vikas-nigam-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SAGILITY', name: 'Sagility', slug: 'sagility-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SAIL', name: 'Steel Authority', slug: 'steel-authority-of-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SBICARD', name: 'SBI Cards & Payment', slug: 'sbi-cards-payment-services-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SBILIFE', name: 'SBI Life Insurance', slug: 'sbi-life-insurance-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SBIN', name: 'State Bank Of India', slug: 'state-bank-of-india', category: 'equity', exchange: 'NSE' },
  { symbol: 'SHREECEM', name: 'Shree Cement', slug: 'shree-cement-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SHRIRAMFIN', name: 'Shriram Finance', slug: 'shriram-transport-finance-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SIEMENS', name: 'Siemens', slug: 'siemens-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SOLARINDS', name: 'Solar Industries Ind', slug: 'solar-industries-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SONACOMS', name: 'Sona BLW Precision', slug: 'sona-blw-precision-forgings-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SRF', name: 'SRF', slug: 'srf-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SUNPHARMA', name: 'Sun Pharma. Inds.', slug: 'sun-pharmaceutical-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SUPREMEIND', name: 'Supreme Industries', slug: 'supreme-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SUZLON', name: 'Suzlon Energy', slug: 'suzlon-energy-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SWIGGY', name: 'Swiggy', slug: 'swiggy-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'SYRMA', name: 'Syrma SGS Technology', slug: 'syrma-sgs-technology-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TATACONSUM', name: 'Tata Consumer Prod.', slug: 'tata-global-beverages-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TATAELXSI', name: 'Tata Elxsi', slug: 'tata-elxsi-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TATAPOWER', name: 'Tata Power', slug: 'tata-power-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TATASTEEL', name: 'Tata Steel', slug: 'tata-steel-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TCS', name: 'TCS', slug: 'tata-consultancy-services-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TECHM', name: 'Tech Mahindra', slug: 'tech-mahindra-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TIINDIA', name: 'Tube Investments', slug: 'tube-investments-of-india-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TITAN', name: 'Titan Company', slug: 'titan-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TMPV', name: 'Tata Motors Passenger', slug: 'tata-motors-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TORNTPHARM', name: 'Torrent Pharma', slug: 'torrent-pharmaceuticals-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TRENT', name: 'Trent', slug: 'trent-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'TVSMOTOR', name: 'TVS Motor Company', slug: 'tvs-motor-company-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'UJJIVANSFB', name: 'Ujjivan Small Fin', slug: 'ujjivan-small-finance-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement', slug: 'ultratech-cement-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'UNIONBANK', name: 'Union Bank of India', slug: 'union-bank-of-india', category: 'equity', exchange: 'NSE' },
  { symbol: 'UNITDSPR', name: 'United Spirits', slug: 'united-spirits-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'UNOMINDA', name: 'UNO Minda', slug: 'minda-industries-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'UPL', name: 'UPL', slug: 'upl-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'VBL', name: 'Varun Beverages', slug: 'varun-beverages-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'VEDL', name: 'Vedanta', slug: 'vedanta-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'VMM', name: 'Vishal Mega Mart', slug: 'vishal-mega-mart-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'VOLTAS', name: 'Voltas', slug: 'voltas-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'WAAREEENER', name: 'Waaree Energies', slug: 'waaree-energies-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'WIPRO', name: 'Wipro', slug: 'wipro-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'YESBANK', name: 'Yes Bank', slug: 'yes-bank-ltd', category: 'equity', exchange: 'NSE' },
  { symbol: 'ZYDUSLIFE', name: 'Zydus', slug: 'cadila-healthcare-ltd', category: 'equity', exchange: 'NSE' },
];


function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined) return fallback;
  const v = parseInt(raw, 10);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function floatEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined) return fallback;
  const v = Number(raw);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

const MONTH_INDEX: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

/** Parses the upstream "29 Dec '26" / "29 Dec 2026" / "2026-12-29T…" expiry
 *  shapes to the canonical YYYY-MM-DD so validSnapshot's isoExpiry accepts
 *  them. Returns null when the input is not recognisable. */
export function parseUpstreamFuturesExpiry(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  // ISO form (possibly with time suffix): take the date half.
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // "DD MMM 'YY" / "DD MMM YYYY" / "DD-MMM-YYYY" / "DD-MMM-YY"
  const m = /^(\d{1,2})[-\s]+([A-Za-z]{3})[-\s]*'?(\d{2,4})'?$/.exec(s);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = MONTH_INDEX[m[2].toLowerCase()];
  if (!month) return null;
  const yr = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${yr}-${month}-${day}`;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

// the upstream consistently reports option strikes as paise (strike × 100).
const unpaise = (raw: number): number => raw / 100;

export function findUpstreamInstrument(symbol: string): UpstreamInstrument | null {
  return UPSTREAM_INSTRUMENTS.find(i => i.symbol === symbol) ?? null;
}

// ── URL builders ───────────────────────────────────────────────────────────
export function upstreamChainUrl(info: UpstreamInstrument, expiry?: string | null): string {
  const base = info.exchange === 'MCX'
    ? `${upstreamBase()}/v1/api/commodity_fo/commodity/option_chain_service/v1/option_chain/derivatives/${info.slug}`
    : `${upstreamBase()}/v1/api/option_chain_service/v1/option_chain/derivatives/${info.slug}`;
  return expiry ? `${base}?expiry=${encodeURIComponent(expiry)}` : base;
}

export function upstreamBatchUrl(exchange: 'NSE' | 'BSE' | 'MCX'): string {
  return exchange === 'MCX'
    ? `${upstreamBase()}/v1/api/commodity_fo/v1/tr_live_prices/exchange/MCX/segment/COMMODITY/latest_prices_batch`
    : `${upstreamBase()}/v1/api/stocks_fo_data/v1/tr_live_prices/exchange/${exchange}/segment/FNO/latest_prices_batch`;
}

/** MCX prices and charts are keyed by the exchange's contract number; asked by contract id, the batch
 *  answers zeros. Numbers never change, so each is looked up once. */
const commodityTokens = new Map<string, string>();
async function commodityToken(contractId: string, timeoutMs: number): Promise<string | null> {
  const known = commodityTokens.get(contractId);
  if (known) return known;
  const product = await fetchJson<Record<string, unknown>>(
    `${upstreamBase()}/v1/api/commodity_fo/v1/product/searchId/${encodeURIComponent(contractId.toLowerCase())}`, undefined, timeoutMs);
  const token = asRecord(product.contractDetails).token;
  if (token === undefined || token === null) return null;
  commodityTokens.set(contractId, String(token));
  return String(token);
}

export interface BatchTick {
  contractId: string;
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;        // previous close
  dayChange: number | null;
  dayChangePerc: number | null;
  volume: number | null;
  openInterest: number | null;
  prevOpenInterest: number | null;
  oiDayChange: number | null;
  tsInMillis: number | null;
  lastTradeTime: number | null;
}

/**
 * Fetches the live price / OHLC / OI / volume for an EXACT list of F&O contract
 * IDs in one POST. The ZeroStake APK uses this endpoint as its hot-path live
 * feed — payload is a few hundred bytes for the 1-3 contracts a user is
 * actively watching, versus ~50-200 KB for the full chain. This is why their
 * terminal can poll at ~400 ms without saturating the upstream or the user's
 * bandwidth.
 *
 * Body shape: a bare JSON array of contract IDs (not an object).
 *   e.g. ["NIFTY26DECFUT", "NIFTY26DEC25900CE"]
 * Response shape: a dict keyed by contract ID.
 *   e.g. { "NIFTY26DECFUT": { type:"LIVE_PRICE", ltp:25970, ... } }
 */
export async function fetchBatchPrices(
  exchange: 'NSE' | 'BSE' | 'MCX',
  contractIds: string[],
  timeoutMs = 10_000,
): Promise<Record<string, BatchTick>> {
  if (!contractIds.length) return {};
  const idByKey = new Map<string, string>();
  await Promise.all(contractIds.map(async id => {
    const key = exchange === 'MCX' ? await commodityToken(id, timeoutMs).catch(() => null) : id;
    if (key) idByKey.set(key, id);
  }));
  // Inject Upstream session cookie + web origin headers so the upstream treats us as a
  // logged-in web client. Unauthenticated calls go to a lagged/coarser cache
  // (~5-10 s behind the live tape), which is why ZeroStake's LTP was 15-25
  // points ahead of ours. With the full auth stack we read the same tick.
  const payload = await fetchJson<Record<string, Record<string, unknown>>>(
    upstreamBatchUrl(exchange),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // MCX prices are public, and an expired saved login gets the whole request refused.
        ...(exchange === 'MCX' ? {} : chartAuthHeaders()),
      },
      body: JSON.stringify([...idByKey.keys()]),
    },
    timeoutMs,
  );
  const out: Record<string, BatchTick> = {};
  for (const [key, raw] of Object.entries(payload)) {
    const id = idByKey.get(key) ?? key;
    const r = raw as Record<string, unknown>;
    out[id] = {
      contractId: id,
      ltp: num(r.ltp),
      open: num(r.open),
      high: num(r.high),
      low: num(r.low),
      close: num(r.close),
      dayChange: num(r.dayChange),
      dayChangePerc: num(r.dayChangePerc),
      volume: num(r.volume),
      openInterest: num(r.openInterest),
      prevOpenInterest: num(r.prevOpenInterest),
      oiDayChange: num(r.oiDayChange),
      tsInMillis: num(r.tsInMillis),
      lastTradeTime: num(r.lastTradeTime),
    };
  }
  // Freshness patch: the upstream latest_prices_batch caches the 15:30:00 tick
  // and MISSES the closing-auction prints (15:30–15:40). When lastTradeTime
  // is more than 90 s stale, pull the 1-min chart's last-bar close — that
  // bar includes the auction fill which is the true final LTP (what ZS and
  // every broker's quote page shows).
  const nowSec = Math.floor(Date.now() / 1000);
  const STALE_SEC = 90;
  const staleIds = Object.entries(out)
    .filter(([, tick]) => exchange !== 'MCX' && tick.lastTradeTime != null && nowSec - tick.lastTradeTime > STALE_SEC)
    .map(([id]) => id);
  if (staleIds.length) {
    const refreshed = await Promise.all(staleIds.map((id) => fetchLastBarClose(exchange, id, timeoutMs).catch(() => null)));
    staleIds.forEach((id, i) => {
      const close = refreshed[i];
      if (close != null && close > 0 && out[id]) {
        out[id] = { ...out[id], ltp: close, close };
      }
    });
  }
  return out;
}

/** Fetches the 1-minute chart's LAST candle close for a contract. the upstream
 *  chart endpoint is updated continuously through the closing-auction window
 *  (15:30–15:40 IST), while its latest_prices_batch caches the 15:30:00 tick.
 *  Used by fetchBatchPrices to back-fill a true closing LTP. */
async function fetchLastBarClose(
  exchange: 'NSE' | 'BSE' | 'MCX',
  contractId: string,
  timeoutMs = 8000,
): Promise<number | null> {
  const now = Date.now();
  const start = now - 2 * 86400_000; // 2 days is enough to catch today + yesterday
  const segment = exchange === 'MCX' ? 'COMMODITY' : 'FNO';
  const base = exchange === 'MCX'
    ? `${upstreamBase()}/v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/${segment}`
    : `${upstreamBase()}/v1/api/stocks_fo_data/v4/charting_service/chart/exchange/${exchange}/segment/${segment}`;
  let chartSymbol = contractId;
  if (exchange === 'MCX') {
    try {
      const prod = await fetchJson<Record<string, unknown>>(
        `${upstreamBase()}/v1/api/commodity_fo/v1/product/searchId/${encodeURIComponent(contractId.toLowerCase())}`,
        { headers: chartAuthHeaders() },
        timeoutMs,
      );
      const token = asRecord(prod.contractDetails).token;
      if (token != null) chartSymbol = String(token);
    } catch { return null; }
  }
  const url = `${base}/${encodeURIComponent(chartSymbol)}?intervalInMinutes=1&startTimeInMillis=${start}&endTimeInMillis=${now}`;
  try {
    const d = await fetchJson<{ candles?: Array<[number, number, number, number, number, number | null]> }>(
      url,
      { headers: chartAuthHeaders() },
      timeoutMs,
    );
    const candles = d.candles ?? [];
    if (!candles.length) return null;
    const lastClose = candles[candles.length - 1]?.[4];
    return Number.isFinite(lastClose as number) && (lastClose as number) > 0 ? (lastClose as number) : null;
  } catch { return null; }
}

/** Previous session's close for a futures contract, derived from the upstream
 *  daily chart. Used only on market-closed snapshots where the batch LTP
 *  endpoint reports dayChange=0 (because its "close" field equals today's
 *  ltp). Cached for 30 minutes per contract. */
const prevCloseCache = new Map<string, { value: number; expiresAt: number }>();
export async function fetchPreviousDailyClose(
  exchange: 'NSE' | 'BSE' | 'MCX',
  contractId: string,
  timeoutMs = 8000,
): Promise<number | null> {
  const cached = prevCloseCache.get(contractId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const now = Date.now();
  const start = now - 7 * 86400_000;
  const segment = exchange === 'MCX' ? 'COMMODITY' : 'FNO';
  const base = exchange === 'MCX'
    ? `${upstreamBase()}/v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/${segment}`
    : `${upstreamBase()}/v1/api/stocks_fo_data/v4/charting_service/chart/exchange/${exchange}/segment/${segment}`;
  // MCX uses numeric token for chart; fetch on demand when needed.
  let chartSymbol = contractId;
  if (exchange === 'MCX') {
    try {
      const prod = await fetchJson<Record<string, unknown>>(
        `${upstreamBase()}/v1/api/commodity_fo/v1/product/searchId/${encodeURIComponent(contractId.toLowerCase())}`,
        undefined,
        timeoutMs,
      );
      const token = (asRecord(prod.contractDetails).token);
      if (token !== undefined && token !== null) chartSymbol = String(token);
    } catch { return null; }
  }
  const url = `${base}/${encodeURIComponent(chartSymbol)}?intervalInMinutes=1440&startTimeInMillis=${start}&endTimeInMillis=${now}`;
  try {
    const d = await fetchJson<{ candles?: Array<[number, number, number, number, number, number | null]> }>(url, undefined, timeoutMs);
    const candles = d.candles ?? [];
    if (candles.length < 2) return null;
    const prev = candles[candles.length - 2]?.[4];
    if (!Number.isFinite(prev as number) || (prev as number) <= 0) return null;
    prevCloseCache.set(contractId, { value: prev as number, expiresAt: Date.now() + 30 * 60_000 });
    return prev as number;
  } catch { return null; }
}

const MONTH_CODES = Object.keys(MONTH_INDEX).map(m => m.toUpperCase());

/** MCX contract id, e.g. MCX_GOLD05FEB27FUT or MCX_GOLD31DEC26124000CE. */
export function commodityContractId(symbol: string, leg: { kind: 'option' | 'future'; strike?: number; optionType?: 'CE' | 'PE' }, expiry: string): string {
  const [year, month, day] = expiry.split('-');
  return `MCX_${symbol}${day}${MONTH_CODES[Number(month) - 1]}${year.slice(2)}${leg.kind === 'future' ? 'FUT' : `${leg.strike}${leg.optionType}`}`;
}

/** Daily close on `ymd` that an MCX contract settles against: a future's own close, or for an option the
 *  close of the future it is written on. Null while that session can still trade (MCX runs to 23:55). */
export async function fetchCommoditySettlement(contractId: string, ymd: string, now = Date.now(), timeoutMs = 8000): Promise<number | null> {
  if (ymd >= istDate(now)) return null;
  // The contract's own page still answers after it has expired, and an option's names its future.
  const product = await fetchJson<Record<string, unknown>>(
    `${upstreamBase()}/v1/api/commodity_fo/v1/product/searchId/${encodeURIComponent(contractId.toLowerCase())}`, undefined, timeoutMs);
  const contract = asRecord(product.contractDetails);
  const token = (contract.equityType === 'OPTION' ? asRecord(product.underlyingDetails) : contract).token;
  if (token === undefined || token === null) return null;
  const dayStart = Date.parse(`${ymd}T00:00:00+05:30`);
  const chart = await fetchJson<{ candles?: Array<[number, number, number, number, number, number | null]> }>(
    `${upstreamBase()}/v1/api/commodity_fo/charting_service/v2/chart/exchange/MCX/segment/COMMODITY/${encodeURIComponent(String(token))}?intervalInMinutes=1440&startTimeInMillis=${dayStart - 86400_000}&endTimeInMillis=${dayStart + 2 * 86400_000}`,
    undefined, timeoutMs);
  const close = (chart.candles ?? []).find(bar => istDate(bar[0] * 1000) === ymd)?.[4];
  return typeof close === 'number' && close > 0 ? close : null;
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...upstreamHeaders(), ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new SourceError('unavailable', `Upstream request failed: ${error instanceof Error ? error.message : 'network error'}`);
  }
  if (res.status === 429) throw new SourceError('rate_limited', 'Market data rate limit reached.');
  if (res.status === 401 || res.status === 403) throw new SourceError('restricted', 'Market data access restricted.');
  if (res.status >= 500) throw new SourceError('unavailable', 'Upstream server error.');
  if (res.status === 404) throw new SourceError('schema_changed', 'the upstream endpoint moved.');
  if (res.status !== 200) throw new SourceError('schema_changed', `Unexpected upstream status ${res.status}.`);
  const text = await res.text();
  try { return JSON.parse(text) as T; }
  catch { throw new SourceError('schema_changed', 'Upstream returned non-JSON.'); }
}

/** Epoch seconds to ISO; the source sends 0 when it has no trade time. */
const tradeTime = (seconds: unknown): string | null => {
  const s = num(seconds);
  return s !== null && s > 0 ? new Date(s * 1000).toISOString() : null;
};

// ── Parsing ────────────────────────────────────────────────────────────────
function readLeg(leg: unknown, info: UpstreamInstrument, expiry: string, strike: number, side: 'CE' | 'PE', ingestedAt: string, exchangeAt: string, chainLot: number | null): Contract | null {
  const l = asRecord(leg);
  if (!Object.keys(l).length) return null;
  const ltp = num(l.ltp);
  const oi = num(l.openInterest ?? l.oi);
  if (ltp === null && oi === null) return null;
  const prevOI = num(l.prevOpenInterest ?? l.prevOI);
  const contractId = typeof l.upstreamContractId === 'string' ? (l.upstreamContractId as string)
    : typeof l.token === 'string' ? (l.token as string)
    : `${info.symbol}-${expiry}-${strike}-${side}`;
  return {
    id: contractId,
    underlying: info.symbol,
    expiry,
    kind: 'options',
    strike,
    optionType: side,
    ltp,
    previousClose: num(l.close),
    change: num(l.dayChange),
    changePercent: num(l.dayChangePerc),
    bid: null,
    ask: null,
    volume: num(l.volume),
    oi,
    oiChange: oi !== null && prevOI !== null ? oi - prevOI : num(l.oiDayChange),
    iv: null, // the upstream chain endpoint does not carry greeks; UI derives from VIX/realized vol.
    lotSize: num(l.marketLot ?? l.market_lot) ?? chainLot,
    exchangeAt,
    ingestedAt,
    source: SOURCE_ID,
    quality: ltp === null ? 'partial' : 'validated',
  };
}

// ── Adapter ────────────────────────────────────────────────────────────────
export function createStocksAdapter(): SourceAdapter {
  const timeoutMs = intEnv('UPSTREAM_TIMEOUT_MS', 15000, 5000, 30000);
  // 0.4 s floor between upstream the upstream calls per instrument (ZeroStake-mirrored
  // pro cadence). The IngestionService is single-flight (one fetch shared across
  // every subscribed REST/WS client), so this caps the upstream load at ~150 req/min
  // per instrument even under heavy fan-out. Raise via UPSTREAM_MIN_INTERVAL if
  // the upstream starts rate-limiting us.
  const minInterval = floatEnv('UPSTREAM_MIN_INTERVAL', 0.4, 0.1, 86400);

  const rights: Rights = {
    evidence: 'the upstream public REST endpoints — the same ones the ZeroStake Android client (libapp.so) and the the upstream web client call: /v1/api/option_chain_service/.../derivatives/{slug} and the commodity_fo mirror; live refresh via /latest_prices_batch POST. No login, no API key. Not a licensed feed — may be rate-limited or reshaped.',
    automatedAccess: true,
    display: true,
    storage: true,
    delayed: false,
    historical: true,
    minIntervalSeconds: minInterval,
  };

  // Options and futures arrive in one payload, so simultaneous reads share the download.
  const chainRequests = new Map<string, Promise<Record<string, unknown>>>();
  function chainPayload(info: UpstreamInstrument): Promise<Record<string, unknown>> {
    const url = upstreamChainUrl(info, null);
    let request = chainRequests.get(url);
    if (!request) {
      request = fetchJson<Record<string, unknown>>(url, undefined, timeoutMs).finally(() => chainRequests.delete(url));
      chainRequests.set(url, request);
    }
    return request;
  }

  async function fetchChain(info: UpstreamInstrument, ingestedAt: string, exchangeAt: string): Promise<Snapshot> {
    const payload = await chainPayload(info);
    const chain = asRecord(payload.optionChain);
    const rows = Array.isArray(chain.optionChains) ? (chain.optionChains as unknown[]) : [];
    const expiryMeta = asRecord(chain.expiryDetailsDto);
    const currentExpiry = typeof expiryMeta.currentExpiry === 'string' ? (expiryMeta.currentExpiry as string) : null;
    const chainLot = num(expiryMeta.expiryLotSize);
    const livePrice = asRecord(payload.livePrice);
    const spot = num(livePrice.value ?? livePrice.indexIndicativePrice ?? livePrice.ltp ?? livePrice.close);

    if (!rows.length) {
      throw new SourceError('unavailable', `the upstream served no option contracts for ${info.symbol}.`);
    }

    const contracts: Contract[] = [];
    for (const row of rows) {
      const r = asRecord(row);
      const strikeRaw = num(r.strikePrice);
      if (strikeRaw === null) continue;
      const strike = unpaise(strikeRaw);
      const expiryForRow = currentExpiry ?? '';
      if (!expiryForRow) continue;
      const ce = readLeg(r.callOption, info, expiryForRow, strike, 'CE', ingestedAt, exchangeAt, chainLot);
      const pe = readLeg(r.putOption, info, expiryForRow, strike, 'PE', ingestedAt, exchangeAt, chainLot);
      if (ce) contracts.push(ce);
      if (pe) contracts.push(pe);
    }

    if (!contracts.length) throw new SourceError('unavailable', `${info.symbol} chain parsed but no live legs.`);

    // (Option change% enrichment removed — broke the chain response. The
    // existing readLeg already gives change% from the upstream when non-zero.)
    contracts.sort((a, b) => a.expiry.localeCompare(b.expiry) || (a.strike ?? 0) - (b.strike ?? 0));

    const underlying: Underlying = {
      exchange: info.exchange === 'MCX' ? 'MCX' : 'NSE',
      symbol: info.symbol,
      name: info.name,
      category: info.category,
      lastPrice: spot,
      marketStatus: 'unknown',
      lastSuccessfulUpdate: ingestedAt,
      lastTradeAt: tradeTime(livePrice.lastTradeTime),
    };
    const allExpiries = Array.isArray(expiryMeta.expiryDates)
      ? (expiryMeta.expiryDates as unknown[]).filter((d): d is string => typeof d === 'string').sort()
      : undefined;
    return {
      source: SOURCE_ID,
      kind: 'options',
      exchangeAt,
      ingestedAt,
      underlying,
      contracts,
      quality: contracts.every(c => c.quality === 'validated') ? 'validated' : 'partial',
      rejectedRows: 0,
      allExpiries,
    };
  }

  interface FuturesEntry {
    contract?: string;
    upstreamContractId?: string;
    contractId?: string;
    expiry?: string;
    expiryDate?: string;
    livePrice?: Record<string, unknown>;
    marketLot?: number;
    lotSize?: number;
    token?: string | number;
  }

  async function fetchFutures(info: UpstreamInstrument, ingestedAt: string, exchangeAt: string): Promise<Snapshot> {
    // The chain endpoint returns futures alongside options in one call.
    let payload = await chainPayload(info).catch(() => ({} as Record<string, unknown>));
    let list = (payload.futures ?? payload.futureDtos ?? []) as FuturesEntry[];
    // Fallback: some MCX commodities (ALUMINIUM, NICKEL, SILVERMIC, the
    // specialty gold variants) are FUTURES-ONLY — no option chain exists,
    // so the option_chain_service returns `{}`. Hit the product endpoint
    // and synthesise a one-entry futures list from the contractDetails.
    if (info.exchange === 'MCX' && !list.length) {
      try {
        // 1. Ask the upstream search for every FUT for this underlying — many MCX
        //    specialty contracts (ALUMINIUM, NICKEL, SILVERMIC, GOLDGUINEA,
        //    etc.) are futures-only and have no option chain. The search
        //    returns 2–3 expiries per underlying in one call.
        // the upstream `/search/v3/query/global/st_query` endpoint ranks by
        // symbol — critical for niche MCX names like ZINCMINI or
        // GOLDGUINEA that the v3 global_v2 endpoint mis-ranks against
        // more popular contracts.
        const searchUrl = `${upstreamBase()}/v1/api/search/v3/query/global/st_query?query=${encodeURIComponent(info.symbol + ' fut')}&web=true`;
        const search = await fetchJson<Record<string, unknown>>(searchUrl, undefined, timeoutMs);
        const hits = (asRecord(search.data).content ?? []) as Array<Record<string, unknown>>;
        const wantRe = new RegExp(`^MCX_${info.symbol}\\d{2}[A-Z]{3}\\d{2}FUT$`, 'i');
        const candidateIds = hits
          .map(h => String(h.id ?? ''))
          .filter(id => wantRe.test(id));
        if (candidateIds.length) {
          // 2. Fetch each candidate's product details and synthesise a futures
          //    entry per expiry. All in parallel to keep latency low.
          const rows = await Promise.all(candidateIds.map(async id => {
            try {
              const prod = await fetchJson<Record<string, unknown>>(
                `${upstreamBase()}/v1/api/commodity_fo/v1/product/searchId/${encodeURIComponent(id.toLowerCase())}`,
                undefined,
                timeoutMs,
              );
              const details = asRecord(prod.contractDetails);
              const live = asRecord(prod.livePriceDetails);
              if (!details.contractId || details.equityType !== 'FUTURE') return null;
              return {
                upstreamContractId: String(details.contractId),
                expiry: String(details.expiryDate ?? details.lastTradingDate ?? ''),
                marketLot: num(details.lotSize) ?? undefined,
                token: details.token,
                livePrice: {
                  ltp: num(live.ltp),
                  open: num(live.open),
                  high: num(live.high),
                  low: num(live.low),
                  close: num(live.close),
                  volume: num(live.volume),
                  openInterest: num(live.openInterest),
                  prevOpenInterest: num(live.prevOpenInterest),
                  dayChange: num(live.dayChange),
                  dayChangePerc: num(live.dayChangePerc ?? live.dayChangePercentage),
                  oiDayChange: num(live.oiDayChange),
                },
              } as unknown as FuturesEntry;
            } catch { return null; }
          }));
          list = rows.filter((r): r is FuturesEntry => r !== null);
          // Give downstream a plausible spot via the first row's close.
          const firstLive = asRecord((list[0] ?? {} as FuturesEntry).livePrice);
          payload = { ...payload, livePrice: { ltp: num(firstLive.ltp), close: num(firstLive.close) } };
        }
      } catch { /* leave list empty — unavailable propagates */ }
    }
    const livePrice = asRecord(payload.livePrice);
    const spot = num(livePrice.value ?? livePrice.indexIndicativePrice ?? livePrice.ltp ?? livePrice.close);
    const chainLot = num(asRecord(asRecord(payload.optionChain).expiryDetailsDto).expiryLotSize);

    // Collect every futures entry with a usable id + expiry. For MCX the
    // chain endpoint returns `livePrice: null` on each futureDto (prices only
    // come through the batch endpoint), so we still want the contract in the
    // snapshot — we'll fill its LTP from the batch endpoint right after.
    //
    // CRITICAL: the upstream commodity chain endpoint for `mcx_gold` returns ALL
    // GOLD variants (GOLD, GOLDGUINEA, GOLDM, GOLDPETAL, GOLDTEN) in one
    // list. The mcx_silver chain even returns "Silver 100" (contract id
    // `MCX_SILVER100{date}FUT`) alongside the plain `MCX_SILVER{date}FUT`.
    // Without a strict filter the wrong variant can sort first and become
    // the "front-month" for the requested symbol. Only keep contracts whose
    // id matches the exact MCX grammar: {SYMBOL}{DD}{MMM}{YY}FUT.
    const idRe = info.exchange === 'MCX'
      ? new RegExp(`^MCX_${info.symbol}\\d{2}[A-Z]{3}\\d{2}FUT$`, 'i')
      // NSE / BSE futures: {SYMBOL}{YY}{MMM}FUT — but BSE SENSEX weekly uses
      // {SYMBOL}{YY}{M}{DD}FUT too; the broader `[A-Z]{3}FUT$|[A-Z]\\d{2}FUT$`
      // covers both monthly and weekly.
      : new RegExp(`^${info.symbol}\\d{2}(?:[A-Z]{3}|[A-Z]\\d{2})FUT$`, 'i');
    interface Pending { id: string; expiryIso: string; entry: FuturesEntry }
    const pending: Pending[] = [];
    for (const entry of list) {
      const id = entry.upstreamContractId ?? entry.contract ?? entry.contractId;
      const expiryRaw = entry.expiry ?? entry.expiryDate;
      if (!id || !expiryRaw) continue;
      if (!idRe.test(String(id).toUpperCase())) continue;
      const expiryIso = parseUpstreamFuturesExpiry(expiryRaw);
      if (!expiryIso) continue;
      if (info.exchange === 'MCX' && entry.token) commodityTokens.set(String(id), String(entry.token));
      pending.push({ id: String(id), expiryIso, entry });
    }

    // MCX chain never publishes futures livePrice — batch-fetch the LTPs for
    // every pending id in one POST so GOLD/SILVER FUT don't fall back to spot.
    // We ALSO batch-fetch NSE/BSE futures that DO have livePrice: fetchBatchPrices
    // detects stale lastTradeTime (closing-auction gap) and back-fills from the
    // chart's last-bar close — the batch result's ltp overrides the chain's ltp
    // below. Previously this was only for MCX, leaving NIFTY/BANKNIFTY futures
    // stuck at the 15:30:00 pre-auction tick.
    let batchFill: Record<string, BatchTick> = {};
    if (pending.length) {
      try {
        batchFill = await fetchBatchPrices(
          info.exchange === 'MCX' ? 'MCX' : info.exchange,
          pending.map(p => p.id),
          timeoutMs,
        );
      } catch {
        /* keep whatever the chain endpoint gave us */
      }
    }

    // Market-closed enrichment: the upstream batch reports dayChange=0 on
    // weekends because its "close" field equals today's ltp. ZeroStake
    // shows the PRIOR SESSION's move (Thu→Fri), so fetch 1D candles for
    // each future and derive prevClose from the second-to-last daily bar.
    // Runs in parallel, 8s timeout per contract, swallowed on error.
    const needsPrev = pending.filter(p => {
      const live = asRecord(p.entry.livePrice);
      const bt = batchFill[p.id];
      const dc = num(live.dayChange) ?? bt?.dayChange ?? 0;
      const ltp = num(live.ltp) ?? bt?.ltp ?? null;
      return ltp !== null && (dc === 0 || dc === null);
    });
    const prevCloseById: Record<string, number> = {};
    if (needsPrev.length) {
      await Promise.all(needsPrev.map(async p => {
        try {
          const close = await fetchPreviousDailyClose(info.exchange === 'MCX' ? 'MCX' : info.exchange, p.id, timeoutMs);
          if (close !== null) prevCloseById[p.id] = close;
        } catch { /* leave empty — change% stays 0 for this one */ }
      }));
    }

    const contracts: Contract[] = [];
    for (const { id, expiryIso, entry } of pending) {
      const live = asRecord(entry.livePrice);
      const bt = batchFill[id];
      // Prefer batch LTP when available — the batch helper already applied the
      // staleness check + chart-close fallback, so bt.ltp is the actual latest
      // tick (incl. the 15:30–15:40 closing auction print the chain misses).
      const ltp = (bt?.ltp != null && bt.ltp > 0) ? bt.ltp : num(live.ltp) ?? null;
      const oi = num(live.openInterest ?? live.oi) ?? bt?.openInterest ?? null;
      const prevOi = num(live.prevOpenInterest ?? live.prevOI) ?? bt?.prevOpenInterest ?? null;

      let prevClose = num(live.close) ?? bt?.close ?? null;
      let change = num(live.dayChange) ?? bt?.dayChange ?? null;
      let changePercent = num(live.dayChangePerc) ?? bt?.dayChangePerc ?? null;
      // Override with chart-derived prev close when batch gave us zero.
      // The "close" field in the batch returns today's ltp when market is
      // closed, which makes change always 0 on weekends — not what the
      // user wants to see.
      const chartPrev = prevCloseById[id];
      if (ltp !== null && chartPrev !== undefined && chartPrev > 0 && (change === 0 || change === null)) {
        prevClose = chartPrev;
        change = Number((ltp - chartPrev).toFixed(2));
        changePercent = Number(((ltp - chartPrev) / chartPrev * 100).toFixed(4));
      }

      contracts.push({
        id,
        underlying: info.symbol,
        expiry: expiryIso,
        kind: 'futures',
        strike: null,
        optionType: null,
        ltp,
        previousClose: prevClose,
        change,
        changePercent,
        bid: null,
        ask: null,
        volume: num(live.volume) ?? bt?.volume ?? null,
        oi,
        oiChange: oi !== null && prevOi !== null ? oi - prevOi : (num(live.oiDayChange) ?? bt?.oiDayChange ?? null),
        iv: null,
        lotSize: num(entry.marketLot ?? entry.lotSize) ?? chainLot ?? null,
        exchangeAt,
        ingestedAt,
        source: SOURCE_ID,
        quality: ltp === null ? 'partial' : 'validated',
      });
    }

    if (!contracts.length) throw new SourceError('unavailable', `${info.symbol} has no live futures contracts.`);
    contracts.sort((a, b) => a.expiry.localeCompare(b.expiry));

    const underlying: Underlying = {
      exchange: info.exchange === 'MCX' ? 'MCX' : 'NSE',
      symbol: info.symbol,
      name: info.name,
      category: info.category,
      lastPrice: spot,
      marketStatus: 'unknown',
      lastSuccessfulUpdate: ingestedAt,
      lastTradeAt: tradeTime(livePrice.lastTradeTime) ?? tradeTime(Math.max(0, ...Object.values(batchFill).map(tick => tick.lastTradeTime ?? 0))),
    };
    return {
      source: SOURCE_ID,
      kind: 'futures',
      exchangeAt,
      ingestedAt,
      underlying,
      contracts,
      quality: 'validated',
      rejectedRows: 0,
    };
  }

  return {
    id: SOURCE_ID,
    rights,
    testOnly: false,

    discover(): Promise<Instrument[]> {
      return Promise.resolve(UPSTREAM_INSTRUMENTS.map(i => ({ symbol: i.symbol, name: i.name, category: i.category, enabled: true })));
    },

    async fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string): Promise<Snapshot> {
      const info = findUpstreamInstrument(instrument.symbol);
      if (!info) throw new SourceError('schema_changed', `No the upstream mapping for ${instrument.symbol}.`);
      const exchangeAt = new Date().toISOString();
      return kind === 'options' ? fetchChain(info, ingestedAt, exchangeAt) : fetchFutures(info, ingestedAt, exchangeAt);
    },
  };
}
