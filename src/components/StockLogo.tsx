import { useState, useEffect, useRef, useMemo, memo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import metalGoldImg from '@/assets/metal-gold.jpg';
import metalSilverImg from '@/assets/metal-silver.jpg';
import metalPalladiumImg from '@/assets/metal-palladium.jpg';
import metalPlatinumImg from '@/assets/metal-platinum.jpg';
import nestleAsset from '@/assets/logo-nestle.png.asset.json';
import { US_DOMAIN_MAP } from '@/data/usStockUniverse';

/**
 * Module-level in-memory image cache.
 * Holds decoded HTMLImageElement references so the WebView keeps the bitmap
 * in renderer memory (no re-decode, no re-fetch) across route changes.
 */
const imageMemoryCache = new Map<string, HTMLImageElement>();
function pinImageInMemory(url: string) {
  if (imageMemoryCache.has(url)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  imageMemoryCache.set(url, img);
}

/**
 * Premium stock logo system.
 *
 * Resolution pipeline:
 *   1. Supabase Storage (self-hosted, stable, never expires)
 *   2. On-demand backend-seeded Storage image
 *   3. Instant generated gradient + initials fallback
 *
 * Android WebViews often block/flake external favicon hosts, so the client
 * never depends on Google/DuckDuckGo favicon URLs for visible icons.
 */

// ---------------------------------------------------------------------------
// Domain map (curated for accuracy on Indian + US tickers)
// ---------------------------------------------------------------------------
const SYMBOL_DOMAIN_MAP: Record<string, string> = {
  // ----- India (NSE) -----
  RELIANCE: 'ril.com', TCS: 'tcs.com', INFY: 'infosys.com', HDFCBANK: 'hdfcbank.com',
  ICICIBANK: 'icicibank.com', WIPRO: 'wipro.com', SBIN: 'sbi.co.in', BHARTIARTL: 'airtel.in',
  ITC: 'itcportal.com', KOTAKBANK: 'kotak.com', LT: 'larsentoubro.com', AXISBANK: 'axisbank.com',
  BAJFINANCE: 'bajajfinserv.in', MARUTI: 'marutisuzuki.com', HCLTECH: 'hcltech.com',
  SUNPHARMA: 'sunpharma.com', TITAN: 'titan.co.in', TATASTEEL: 'tatasteel.com',
  ONGC: 'ongcindia.com', NTPC: 'ntpc.co.in', POWERGRID: 'powergrid.in',
  ULTRACEMCO: 'ultratechcement.com', TATAMOTORS: 'tatamotors.com', ADANIENT: 'adani.com',
  COALINDIA: 'coalindia.in', DRREDDY: 'drreddys.com', DIVISLAB: 'divislabs.com',
  BAJAJFINSV: 'bajajfinserv.in', TECHM: 'techmahindra.com', HINDALCO: 'hindalco.com',
  NESTLEIND: 'nestle.in', HINDUNILVR: 'hul.co.in', ASIANPAINT: 'asianpaints.com',
  BAJAJ_AUTO: 'bajajauto.com', BRITANNIA: 'britannia.co.in', CIPLA: 'cipla.com',
  EICHERMOT: 'eichermotors.com', GRASIM: 'grasim.com', HEROMOTOCO: 'heromotocorp.com',
  INDUSINDBK: 'indusind.com', JSWSTEEL: 'jsw.in', M_M: 'mahindra.com',
  TVSMOTOR: 'tvsmotor.com', TVSHLTD: 'tvsholdings.com',
  NIFTY_50: 'nseindia.com', NSEI: 'nseindia.com', BANKNIFTY: 'nseindia.com', NSEBANK: 'nseindia.com',
  SBILIFE: 'sbilife.co.in', SHRIRAMFIN: 'shriramfinance.in', TATACONSUM: 'tataconsumer.com',
  UPL: 'upl-ltd.com', HDFCLIFE: 'hdfclife.com', ADANIPORTS: 'adaniports.com',
  APOLLOHOSP: 'apollohospitals.com', BPCL: 'bharatpetroleum.com',
  'ABB': 'global.abb', 'ABBOTINDIA': 'abbott.co.in', 'ABCAPITAL': 'adityabirlacapital.com',
  'ABFRL': 'abfrl.com', 'ACC': 'acclimited.com', 'ALKEM': 'alkemlabs.com',
  'AMBUJACEM': 'ambujacement.com', 'APOLLOTYRE': 'apollotyres.com', 'ASHOKLEY': 'ashokleyland.com',
  'ASTRAL': 'astralltd.com', 'AUROPHARMA': 'aurobindo.com', 'AUBANK': 'aubank.in',
  'BANDHANBNK': 'bandhanbank.com', 'BANKBARODA': 'bankofbaroda.in', 'BATAINDIA': 'bata.in',
  'BEL': 'bel-india.in', 'BERGEPAINT': 'bergerpaints.com', 'BHARATFORG': 'bharatforge.com',
  'BHEL': 'bhel.com', 'BIOCON': 'biocon.com', 'BOSCHLTD': 'bosch.in',
  'CANBK': 'canarabank.com', 'CHOLAFIN': 'cholamandalam.com', 'COLPAL': 'colgatepalmolive.co.in',
  'CONCOR': 'concorindia.co.in', 'CUMMINSIND': 'cummins.com', 'DABUR': 'dabur.com',
  'DALBHARAT': 'dalmiacement.com', 'DEEPAKNTR': 'deepaknitrite.com', 'DLF': 'dlf.in',
  'DMART': 'dmartindia.com', 'FEDERALBNK': 'federalbank.co.in', 'GAIL': 'gailonline.com',
  'GLAND': 'glandpharma.com', 'GLENMARK': 'glenmarkpharma.com', 'GODREJCP': 'godrejcp.com',
  'GODREJPROP': 'godrejproperties.com', 'HAVELLS': 'havells.com', 'HAL': 'hal-india.co.in',
  'HINDPETRO': 'hindustanpetroleum.com', 'ICICIGI': 'icicilombard.com', 'ICICIPRULI': 'iciciprulife.com',
  'IDFCFIRSTB': 'idfcfirstbank.com', 'IGL': 'iglonline.net', 'INDHOTEL': 'ihcltata.com',
  'INDIGO': 'goindigo.in', 'INDUSTOWER': 'industowers.com', 'IOC': 'iocl.com',
  'IRCTC': 'irctc.co.in', 'JINDALSTEL': 'jindalsteelpower.com', 'JUBLFOOD': 'jublfood.com',
  'LICHSGFIN': 'lichousing.com', 'LTIM': 'ltimindtree.com', 'LTTS': 'ltts.com',
  'LUPIN': 'lupin.com', 'MARICO': 'marico.com', 'MCDOWELL_N': 'diageoindia.com',
  'MFSL': 'maxlifeinsurance.com', 'MOTHERSON': 'motherson.com', 'MPHASIS': 'mphasis.com',
  'MRF': 'mrftyres.com', 'MUTHOOTFIN': 'muthootfinance.com', 'NAUKRI': 'infoedge.in',
  'NMDC': 'nmdc.co.in', 'OBEROIRLTY': 'oberoirealty.com', 'OFSS': 'oracle.com',
  'PAGEIND': 'jockey.in', 'PEL': 'piramal.com', 'PERSISTENT': 'persistent.com',
  'PETRONET': 'petronetlng.in', 'PIDILITIND': 'pidilite.com', 'PIIND': 'piindustries.com',
  'PNB': 'pnbindia.in', 'POLYCAB': 'polycab.com', 'PVRINOX': 'pvrcinemas.com',
  'RAMCOCEM': 'ramcocements.in', 'RECLTD': 'recindia.nic.in', 'SAIL': 'sail.co.in',
  'SBICARD': 'sbicard.com', 'SIEMENS': 'siemens.com', 'SRF': 'srf.com',
  'TATACHEM': 'tatachemicals.com', 'TATAELXSI': 'tataelxsi.com', 'TATAPOWER': 'tatapower.com',
  'TATATECH': 'tatatechnologies.com', 'TORNTPHARM': 'torrentpharma.com', 'TRENT': 'trentlimited.com',
  'VBL': 'varunbeverages.com', 'VEDL': 'vedantalimited.com', 'VOLTAS': 'voltas.com',
  'YESBANK': 'yesbank.in', 'ZEEL': 'zee.com', 'ZYDUSLIFE': 'zyduslife.com',
  'PAYTM': 'paytm.com', 'ZOMATO': 'zomato.com', 'JIOFIN': 'jfs.in', 'IRFC': 'irfc.co.in', 'NHPC': 'nhpcindia.com',
  'SUZLON': 'suzlon.com', 'DIXON': 'dixoninfo.com', 'ADANIGREEN': 'adanigreenenergy.com',
  'NYKAA': 'nykaa.com', 'POLICYBZR': 'pbfintech.in', 'MEESHO': 'meesho.com',
  'SONACOMS': 'sonacomstar.com', 'SUPREMEIND': 'supreme.co.in', 'ESCORTS': 'escortskubota.com',
  'EXIDEIND': 'exideindustries.com', 'IDEA': 'myvi.in', 'JSWENERGY': 'jsw.in',
  'LAURUSLABS': 'lauruslabs.com', 'MAXHEALTH': 'maxhealthcare.in', 'PATANJALI': 'patanjalifoods.com',
  'PHOENIXLTD': 'phoenixmills.com', 'SYNGENE': 'syngeneintl.com', 'UNIONBANK': 'unionbankofindia.co.in',
  'WAAREEENER': 'waareeenergies.com', 'TVSELECT': 'tvs-e.in', 'OLAELEC': 'olaelectric.com',
  'IRMENERGY': 'irmenergy.com',
  // ----- US -----
  AAPL: 'apple.com', MSFT: 'microsoft.com', GOOGL: 'abc.xyz', GOOG: 'abc.xyz',
  AMZN: 'amazon.com', TSLA: 'tesla.com', META: 'meta.com', NVDA: 'nvidia.com',
  NFLX: 'netflix.com', JPM: 'jpmorganchase.com', V: 'visa.com', MA: 'mastercard.com',
  DIS: 'disney.com', PYPL: 'paypal.com', INTC: 'intel.com', AMD: 'amd.com',
  CRM: 'salesforce.com', ORCL: 'oracle.com', CSCO: 'cisco.com', ADBE: 'adobe.com',
  IBM: 'ibm.com', UBER: 'uber.com', SPOT: 'spotify.com', SHOP: 'shopify.com',
  SQ: 'block.xyz', COIN: 'coinbase.com', SNOW: 'snowflake.com', PLTR: 'palantir.com',
  BA: 'boeing.com', KO: 'coca-cola.com', PEP: 'pepsico.com', WMT: 'walmart.com',
  NKE: 'nike.com', SBUX: 'starbucks.com', MCD: 'mcdonalds.com', BRK_B: 'berkshirehathaway.com',
  UNH: 'unitedhealthgroup.com', XOM: 'exxonmobil.com', JNJ: 'jnj.com', LLY: 'lilly.com',
  PG: 'pg.com', AVGO: 'broadcom.com', CVX: 'chevron.com', HD: 'homedepot.com',
  ABBV: 'abbvie.com', PFE: 'pfizer.com', BAC: 'bankofamerica.com', T: 'att.com',
  VZ: 'verizon.com', MRK: 'merck.com', COST: 'costco.com', ABT: 'abbott.com',
  TMO: 'thermofisher.com', ACN: 'accenture.com', WFC: 'wellsfargo.com', QCOM: 'qualcomm.com',
  TXN: 'ti.com', LIN: 'linde.com', NEE: 'nexteraenergy.com', PM: 'pmi.com',
  HON: 'honeywell.com', UNP: 'up.com', AMGN: 'amgen.com', LOW: 'lowes.com',
  NOW: 'servicenow.com', INTU: 'intuit.com', CAT: 'caterpillar.com',
  GS: 'goldmansachs.com', BLK: 'blackrock.com', AXP: 'americanexpress.com',
  DE: 'deere.com', BKNG: 'booking.com', MDLZ: 'mondelezinternational.com',
  GILD: 'gilead.com', ADI: 'analog.com', LMT: 'lockheedmartin.com', SYK: 'stryker.com',
  TJX: 'tjx.com', VRTX: 'vrtx.com', ADP: 'adp.com', MMC: 'mmc.com',
  REGN: 'regeneron.com', ISRG: 'intuitive.com', ZTS: 'zoetis.com', PLD: 'prologis.com',
  SCHW: 'schwab.com', CB: 'chubb.com', MO: 'altria.com', SO: 'southerncompany.com',
  EOG: 'eogresources.com', BSX: 'bostonscientific.com', DUK: 'duke-energy.com',
  ETN: 'eaton.com', SLB: 'slb.com', AON: 'aon.com', CL: 'colgatepalmolive.com',
  ITW: 'itw.com', APD: 'airproducts.com', NSC: 'norfolksouthern.com', ICE: 'ice.com',
  EMR: 'emerson.com', FCX: 'fcx.com', PSX: 'phillips66.com', GM: 'gm.com', F: 'ford.com',
  ROKU: 'roku.com', SNAP: 'snap.com', PINS: 'pinterest.com', LYFT: 'lyft.com',
  ABNB: 'airbnb.com', DASH: 'doordash.com', RBLX: 'roblox.com', U: 'unity.com',
  DDOG: 'datadoghq.com', ZS: 'zscaler.com', NET: 'cloudflare.com', CRWD: 'crowdstrike.com',
  MDB: 'mongodb.com', OKTA: 'okta.com', TEAM: 'atlassian.com', WDAY: 'workday.com',
  CMCSA: 'comcast.com', AMAT: 'appliedmaterials.com', SOFI: 'sofi.com', RIVN: 'rivian.com', LCID: 'lucidmotors.com', HOOD: 'robinhood.com',
  // ----- India (additional 100+) -----
  LICI: 'licindia.in', IRCON: 'ircon.org', RVNL: 'rvnl.org', MAZDOCK: 'mazagondock.in',
  COCHINSHIP: 'cochinshipyard.in', GRSE: 'grse.in', BDL: 'bdl-india.in', BEML: 'bemlindia.in',
  HUDCO: 'hudco.org.in', NBCC: 'nbccindia.com', PFC: 'pfcindia.com', IREDA: 'ireda.in',
  CDSL: 'cdslindia.com', BSE: 'bseindia.com', MCX: 'mcxindia.com', CAMS: 'camsonline.com',
  KFINTECH: 'kfintech.com', ANGELONE: 'angelone.in', MOTILALOFS: 'motilaloswal.com',
  IIFL: 'iifl.com', IIFLSEC: 'iiflcap.com', UTIAMC: 'utimf.com', HDFCAMC: 'hdfcfund.com',
  NAM_INDIA: 'nipponindiamf.com', ABSLAMC: 'mutualfund.adityabirlacapital.com',
  PNBHOUSING: 'pnbhousing.com', MANAPPURAM: 'manappuram.com', CHOLAHLDNG: 'cholafhl.com',
  POONAWALLA: 'poonawallafincorp.com', BAJAJHLDNG: 'bhil.in', BAJAJHFL: 'bajajhousingfinance.in',
  CANFINHOME: 'canfinhomes.com', AAVAS: 'aavas.in', HOMEFIRST: 'homefirstindia.com',
  IDBI: 'idbibank.in', CENTRALBK: 'centralbankofindia.co.in', INDIANB: 'indianbank.in',
  IOB: 'iob.in', UCOBANK: 'ucobank.com', MAHABANK: 'bankofmaharashtra.in',
  KARURVYSYA: 'kvb.co.in', RBLBANK: 'rblbank.com', CSBBANK: 'csb.co.in',
  SOUTHBANK: 'southindianbank.com', CITYUNIONBK: 'cityunionbank.com', DCBBANK: 'dcbbank.com',
  EQUITASBNK: 'equitasbank.com', UJJIVANSFB: 'ujjivansfb.in', UJJIVAN: 'ujjivan.com',
  ESAFSFB: 'esafbank.com', SURYODAY: 'suryodaybank.com',
  GMRINFRA: 'gmrgroup.in', GMRAIRPORT: 'gmrgroup.in', ADANIPOWER: 'adanipower.com',
  ADANIENSOL: 'adanienergysolutions.com', ATGL: 'adanigas.com', NHIT: 'nhai.gov.in',
  TORNTPOWER: 'torrentpower.com', JSWINFRA: 'jsw.in', CESC: 'cesc.co.in',
  ADANITRANS: 'adanitransmission.com', JPPOWER: 'jaypowerventures.com',
  IDEAFORGE: 'ideaforgetech.com', PARAS: 'parasdefence.com', MTARTECH: 'mtar.in',
  ASTRAMICRO: 'astramicrowave.com', DATAPATTNS: 'datapatternsindia.com', ZENTEC: 'zentechnologies.com',
  COFORGE: 'coforge.com', KPITTECH: 'kpit.com', SONATSOFTW: 'sonata-software.com',
  CYIENT: 'cyient.com', BIRLASOFT: 'birlasoft.com', INTELLECT: 'intellectdesign.com',
  RATEGAIN: 'rategain.com', HAPPSTMNDS: 'happiestminds.com', HEXT: 'hexaware.com',
  TATATECHN: 'tatatechnologies.com', NEWGEN: 'newgensoft.com', MASTEK: 'mastek.com',
  ZAGGLE: 'zaggle.in', ROUTE: 'routemobile.com', TANLA: 'tanla.com',
  KAYNES: 'kaynestechnology.com', SYRMA: 'syrmasgs.com', AMBER: 'ambergroupindia.com',
  CGCL: 'capriglobal.in', FIVESTAR: 'fivestargroup.in', SHRIRAMPPS: 'shriramfinance.in',
  CREDITACC: 'creditaccessgrameen.in', SPANDANA: 'spandanasphoorty.com', FUSION: 'fusionmicrofinance.com',
  ASTERDM: 'asterdmhealthcare.com', FORTIS: 'fortishealthcare.com', NARAYANHRD: 'narayanahealth.org',
  KRISHNADEF: 'krishnadefence.com', RAINBOW: 'rainbowhospitals.in', GLOBALH: 'globalhospitals.com',
  KIMS: 'kimshospitals.com', YATHARTH: 'yatharthhospital.com', JUBLPHARMA: 'jubilantpharmova.com',
  GRANULES: 'granulesindia.com', AJANTPHARM: 'ajantapharma.com', IPCALAB: 'ipca.com',
  ABBOTINDIA2: 'abbott.co.in', PFIZER: 'pfizer.co.in', GLAXO: 'gsk-ch.in',
  SANOFI: 'sanofi.in', NATCOPHARM: 'natcopharma.co.in', ERIS: 'eris.co.in',
  SUVENPHAR: 'suvenpharm.com', JBCHEPHARM: 'jbpharma.com', CAPLIPOINT: 'caplinpoint.net',
  MANKIND: 'mankindpharma.com', WOCKPHARMA: 'wockhardt.com',
  HONASA: 'honasaconsumer.com', CAMPUS: 'campusactivewear.com', METROBRAND: 'metrobrands.com',
  RELAXO: 'relaxofootwear.com', KALYANKJIL: 'kalyanjewellers.net', SENCO: 'sencogoldanddiamonds.com',
  RAJESHEXPO: 'rajeshindia.com', VAIBHAVGBL: 'vaibhavglobal.com', ETERNAL: 'zomato.com',
  SWIGGY: 'swiggy.com', DELHIVERY: 'delhivery.com', BLUEDART: 'bluedart.com',
  TCIEXP: 'tciexpress.in', VRLLOG: 'vrlgroup.in', ALLCARGO: 'allcargologistics.com',
  CONTAINER: 'concorindia.co.in', GATI: 'gati.com', MAHLOG: 'mahindralogistics.com',
  GMDC: 'gmdcltd.com', NLCINDIA: 'nlcindia.in', MOIL: 'moil.nic.in',
  HINDCOPPER: 'hindustancopper.com', NATIONALUM: 'nalcoindia.com', RATNAMANI: 'ratnamani.com',
  WELCORP: 'welcorp.com', JINDALSAW: 'jindalsaw.com', APLAPOLLO: 'aplapollo.com',
  RAINBOWENT: 'rainbowsindia.com', ELGIEQUIP: 'elgi.com', GRINDWELL: 'grindwellnorton.co.in',
  TIINDIA: 'tii.in', TIMKEN: 'timken.com', SKFINDIA: 'skf.com',
  KSB: 'ksbindia.co.in', KIRLOSBROS: 'kirloskar.com', KIRLOSENG: 'koel.kirloskar.com',
  THERMAX: 'thermaxglobal.com', AIAENG: 'aiaengineering.com', CARBORUNIV: 'cumi-murugappa.com',
  ASTRAZEN: 'astrazeneca.com', GLAXO_PH: 'gsk.com',
  ZFCVINDIA: 'zf.com', ENDURANCE: 'endurancegroup.com', SCHAEFFLER: 'schaeffler.co.in',
  GREAVESCOT: 'greavescotton.com', BHARATFORG2: 'bharatforge.com', JBM: 'jbmgroup.com',
  RKFORGE: 'ramkrishnaforgings.com', SANSERA: 'sansera.in', MINDACORP: 'minda.co',
  SHRIYAM: 'shriramgroup.com', MAHSCOOTER: 'mahindra.com',
  // ----- US (additional) -----
  WBA: 'walgreensbootsalliance.com', CVS: 'cvshealth.com', UPS: 'ups.com', FDX: 'fedex.com',
  DAL: 'delta.com', UAL: 'united.com', AAL: 'aa.com', LUV: 'southwest.com',
  MAR: 'marriott.com', HLT: 'hilton.com', WYNN: 'wynnresorts.com', LVS: 'sands.com',
  MGM: 'mgmresorts.com', CCL: 'carnivalcorp.com', RCL: 'royalcaribbeangroup.com', NCLH: 'nclhltd.com',
  TGT: 'target.com', TGT2: 'target.com', BBY: 'bestbuy.com', M: 'macysinc.com',
  DLTR: 'dollartree.com', DG: 'dollargeneral.com', KR: 'kroger.com', SYY: 'sysco.com',
  YUM: 'yum.com', CMG: 'chipotle.com', DPZ: 'biz.dominos.com', QSR: 'rbi.com',
  HSY: 'thehersheycompany.com', K: 'kelloggcompany.com', GIS: 'generalmills.com', CAG: 'conagrabrands.com',
  STZ: 'cbrands.com', BUD: 'ab-inbev.com', TAP: 'molsoncoors.com', DEO: 'diageo.com',
  PM2: 'pmi.com', MO2: 'altria.com',
  EBAY: 'ebay.com', ETSY: 'etsy.com', W: 'wayfair.com', CHWY: 'chewy.com',
  CART: 'instacart.com', PTON: 'onepeloton.com', SQSP: 'squarespace.com', WIX: 'wix.com',
  ZM: 'zoom.us', DOCU: 'docusign.com', TWLO: 'twilio.com', ZEN: 'zendesk.com',
  ESTC: 'elastic.co', MDB2: 'mongodb.com', SPLK: 'splunk.com', PANW: 'paloaltonetworks.com',
  FTNT: 'fortinet.com', CYBR: 'cyberark.com', S: 'sentinelone.com', SNPS: 'synopsys.com',
  CDNS: 'cadence.com', LRCX: 'lamresearch.com', KLAC: 'kla.com', ASML: 'asml.com',
  MU: 'micron.com', WDC: 'westerndigital.com', STX: 'seagate.com', NXPI: 'nxp.com',
  ON: 'onsemi.com', MCHP: 'microchip.com', SWKS: 'skyworksinc.com', QRVO: 'qorvo.com',
  ARM: 'arm.com', AVAV: 'avinc.com', RKLB: 'rocketlabusa.com', SPCE: 'virgingalactic.com',
  LMT2: 'lockheedmartin.com', RTX: 'rtx.com', NOC: 'northropgrumman.com', GD: 'gd.com',
  HII: 'hii.com', LHX: 'l3harris.com', BAH: 'boozallen.com', LDOS: 'leidos.com',
  TMUS: 'about.t-mobile.com', CHTR: 'corporate.charter.com', PARA: 'paramount.com', WBD: 'wbd.com',
  EA: 'ea.com', TTWO: 'take2games.com', ATVI: 'activisionblizzard.com',
  PYPL2: 'paypal.com', AFRM: 'affirm.com', MELI: 'mercadolibre.com', SE: 'sea.com',
  BABA: 'alibabagroup.com', JD: 'jd.com', PDD: 'pddholdings.com', BIDU: 'home.baidu.com',
  NIO: 'nio.com', LI: 'lixiang.com', XPEV: 'xpeng.com', TM: 'toyota-global.com',
  HMC: 'global.honda', SONY: 'sony.com', NTES: 'ir.netease.com', TSM: 'tsmc.com',
  // ----- US (50 more originals) -----
  SMCI: 'supermicro.com', MRVL: 'marvell.com', CEG: 'constellationenergy.com', VST: 'vistracorp.com',
  APP: 'applovin.com', DELL: 'dell.com', HPQ: 'hp.com', HPE: 'hpe.com',
  WMB: 'williams.com', TRV: 'travelers.com', PRU: 'prudential.com', MET: 'metlife.com',
  AIG: 'aig.com', ALL: 'allstate.com', HIG: 'thehartford.com', STT: 'statestreet.com',
  BK: 'bnymellon.com', NTRS: 'northerntrust.com', TFC: 'truist.com', FIS: 'fisglobal.com',
  FISV: 'fiserv.com', GPN: 'globalpayments.com', MSCI: 'msci.com', SPGI: 'spglobal.com',
  MCO: 'moodys.com', NDAQ: 'nasdaq.com', CME: 'cmegroup.com', CBOE: 'cboe.com',
  FICO: 'fico.com', ANSS: 'ansys.com', PTC: 'ptc.com', TYL: 'tylertech.com',
  TDY: 'teledyne.com', ROP: 'ropertech.com', RSG: 'republicservices.com', WM: 'wm.com',
  XYL: 'xylem.com', DOV: 'dovercorporation.com', PH: 'parker.com', IR: 'irco.com',
  ETR: 'entergy.com', XEL: 'xcelenergy.com', AEP: 'aep.com', D: 'dominionenergy.com',
  PCG: 'pgecorp.com', EXC: 'exeloncorp.com', SRE: 'sempra.com', WEC: 'wecenergygroup.com',
  VLO: 'valero.com', MPC: 'marathonpetroleum.com', DVN: 'devonenergy.com', FANG: 'diamondbackenergy.com',
  // ----- 50 more originals (India + US) — additive, no overrides -----
  // India
  POLYMED: 'polymedicure.com', JWL: 'titagarh.in', TITAGARH: 'titagarh.in',
  JYOTICNC: 'jyoti.com', AZAD: 'azad.co.in', INOXINDIA: 'inoxindia.com',
  PREMIERENE: 'premierenergies.com', GOKEX: 'gokaldasexports.com', KPIL: 'kalpatarupowertransmission.com',
  AFCONS: 'afcons.com', NCC: 'ncclimited.com', KEC: 'kecrpg.com',
  ENGINERSIN: 'engineersindia.com', RITES: 'rites.com', IRCTC2: 'irctc.co.in',
  RAILTEL: 'railtelindia.com', TEXRAIL: 'texmacorail.com', JKCEMENT: 'jkcement.com',
  HEIDELBERG: 'mycemco.com', BIRLACORPN: 'birlacorporation.com', SHREECEM: 'shreecement.com',
  CENTURYTEX: 'centurytextind.com', GREENPLY: 'greenply.com', CENTURYPLY: 'centuryply.com',
  KAJARIACER: 'kajariaceramics.com', SOMANYCERA: 'somanyceramics.com', CERA: 'cera-india.com',
  HINDWAREAP: 'hindwarehomes.com', VGUARD: 'vguard.in', CROMPTON: 'crompton.co.in',
  WHIRLPOOL: 'whirlpoolindia.com', BLUESTARCO: 'bluestarindia.com', SYMPHONY: 'symphonylimited.com',
  TTKPRESTIG: 'ttkprestige.com', HAWKINCOOK: 'hawkinscookers.com', BAJAJELEC: 'bajajelectricals.com',
  // US
  ACGL: 'archgroup.com', CINF: 'cinfin.com', WRB: 'wrberkley.com', AFL: 'aflac.com',
  PGR: 'progressive.com', DHR: 'danaher.com', BDX: 'bd.com', BAX: 'baxter.com',
  EW: 'edwards.com', IDXX: 'idexx.com', ALGN: 'aligntech.com', DXCM: 'dexcom.com',
  RMD: 'resmed.com', BIIB: 'biogen.com', MRNA: 'modernatx.com',
};

const STORAGE_KEY = 'stock-logo-resolved-v24';
/**
 * Single logo asset version for the whole app (stocks + crypto).
 *
 * Bump this whenever a logo file in Storage / `public/stock-logos` is replaced.
 * It does two jobs, so no separate cache system is needed:
 *   1. it is appended to every Storage URL (`?v=`) → the HTTP/WebView cache
 *      cannot serve the previous image bytes;
 *   2. it is stamped into the persisted resolution map below → stale entries
 *      (including sticky `__fallback__` results) are dropped on first load, so
 *      existing users pick up an updated logo without clearing app storage.
 */
export const LOGO_ASSET_VERSION = '20260917-logo-refresh';
const STORAGE_ASSET_VERSION = LOGO_ASSET_VERSION;
/** Version marker stored alongside the symbol→URL entries under STORAGE_KEY. */
const VERSION_FIELD = '__logoVersion';
const BUCKET = 'stock-logos';
const ROOT_STORAGE_PRIORITY_SYMBOLS = new Set(['SBIN', 'BAJFINANCE', 'BAJAJ_AUTO', 'SUNPHARMA']);
const LOCAL_MANUAL_LOGOS: Record<string, string> = {
  TATASTEEL: '/stock-logos/TATASTEEL.png',
  TATAINVEST: '/stock-logos/TATAINVEST.png',
  M_M: '/stock-logos/M_M.svg',
  META: '/stock-logos/META.svg',
  MU: '/stock-logos/MU.svg',
};

// In-memory + persisted resolution map: symbol → final working URL (or "fallback").
// The map carries the asset version it was built with; when the version changes
// the whole map is discarded so no previously resolved (or failed) logo sticks.
const resolved: Record<string, string> = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object') return { [VERSION_FIELD]: STORAGE_ASSET_VERSION };
    if (parsed[VERSION_FIELD] !== STORAGE_ASSET_VERSION) {
      const fresh = { [VERSION_FIELD]: STORAGE_ASSET_VERSION };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh)); } catch {}
      return fresh;
    }
    return parsed;
  } catch { return { [VERSION_FIELD]: STORAGE_ASSET_VERSION }; }
})();

// Force-reset cached resolutions for any symbol with a local manual logo so the
// local SVG takes effect even if a previous Storage/fallback URL was cached.
try {
  let changed = false;
  for (const sym of Object.keys(LOCAL_MANUAL_LOGOS)) {
    const expected = LOCAL_MANUAL_LOGOS[sym];
    if (resolved[sym] && !resolved[sym].startsWith(expected)) {
      delete resolved[sym];
      changed = true;
    }
  }
  if (changed) localStorage.setItem(STORAGE_KEY, JSON.stringify(resolved));
} catch {}

// Debounced persistence
let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(resolved)); } catch {}
  }, 500);
}

function cleanSymbol(symbol: string): string {
  return symbol.replace(/\.NS$|\.BO$/, '').replace(/[^A-Z0-9]/gi, '_').replace(/_+/g, '_').toUpperCase();
}

function getDomain(symbol: string): string | null {
  const clean = cleanSymbol(symbol);
  // US universe is keyed on raw ticker (e.g. "BRK-B"), so try raw first.
  const raw = symbol.replace(/\.NS$|\.BO$/, '').toUpperCase();
  return SYMBOL_DOMAIN_MAP[clean] || US_DOMAIN_MAP[raw] || US_DOMAIN_MAP[clean] || null;
}

function getInitials(symbol: string, name?: string): string {
  if (name && name.length > 1) {
    const words = name.replace(/(Ltd|Limited|Inc|Corp|Corporation|Co|Company|Plc)\.?/gi, '').trim().split(/\s+/);
    if (words.length >= 2 && words[0] && words[1]) return (words[0][0] + words[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }
  return cleanSymbol(symbol).slice(0, 2);
}

// Public URLs for a symbol — Storage may host any of svg/png/jpg/webp depending on source
function versionStorageUrl(url: string, sym: string): string {
  return `${url}?v=${encodeURIComponent(`${STORAGE_ASSET_VERSION}-${sym}`)}`;
}

function storageUrlsFor(sym: string): string[] {
  const localManualLogo = LOCAL_MANUAL_LOGOS[sym];
  const localUrls = localManualLogo ? [versionStorageUrl(localManualLogo, sym)] : [];

  if (sym === 'BAJFINANCE') {
    return [...localUrls, ...[`${sym}.svg`, `${sym}.png`, `logos/${sym}.svg`, `logos/${sym}.png`, `${sym}.jpg`, `${sym}.webp`, `logos/${sym}.jpg`, `logos/${sym}.webp`].map(
      path => versionStorageUrl(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, sym)
    )];
  }

  const rootPaths = [`${sym}.png`, `${sym}.svg`, `${sym}.jpg`, `${sym}.webp`];
  const logoPaths = [`logos/${sym}.png`, `logos/${sym}.svg`, `logos/${sym}.jpg`, `logos/${sym}.webp`];
  const paths = ROOT_STORAGE_PRIORITY_SYMBOLS.has(sym) ? [...rootPaths, ...logoPaths] : [...logoPaths, ...rootPaths];

  return [...localUrls, ...paths.map(
    path => versionStorageUrl(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, sym)
  )];
}
function legacyStorageUrlsFor(sym: string): string[] {
  return ['svg', 'png', 'jpg', 'webp'].map(
    ext => versionStorageUrl(supabase.storage.from(BUCKET).getPublicUrl(`${sym}.${ext}`).data.publicUrl, sym)
  );
}
const STORAGE_STAGE_COUNT = 8;

// Track in-flight on-demand server seeds (Firecrawl + Wikipedia)
const serverSeedRequested = new Set<string>();

const MANUAL_LOGO_SYMBOLS = new Set([
  'NVDA', 'AMZN', 'BHARTIARTL', 'RELIANCE', 'TCS', 'INFY', 'TATAMOTORS', 'KOTAKBANK', 'NTPC', 'TITAN',
  'AXISBANK', 'SBIN', 'BOSCHLTD', 'DRREDDY', 'ONGC', 'ICICIBANK', 'AAPL', 'ZOMATO', 'LT', 'BAJFINANCE',
  'BAJAJFINSV', 'BAJAJ_AUTO', 'HDFCBANK', 'META', 'MSFT', 'GOOGL', 'GOOG', 'TSLA', 'NFLX',
  'WIPRO', 'SUNPHARMA', 'HCLTECH', 'MARUTI', 'ADANIENT', 'HINDUNILVR', 'ITC', 'POWERGRID',
  'TATASTEEL', 'COALINDIA', 'ASIANPAINT', 'NESTLEIND', 'JSWSTEEL', 'CIPLA', 'TECHM',
  'TATACOMM', 'ABCAPITAL',
  'WAAREEENER', 'TVSELECT', 'OLAELEC', 'IRMENERGY', 'SYLPH',
  'V', 'VISA',
  'GC_F', 'SI_F', 'PA_F', 'PL_F', 'GOLD', 'SILVER', 'PALLADIUM', 'PLATINUM',
  'M_M',
]);

async function requestServerSeed(sym: string, domain: string | null, name?: string) {
  if (MANUAL_LOGO_SYMBOLS.has(sym)) return;
  if (serverSeedRequested.has(sym)) return;
  serverSeedRequested.add(sym);
  try {
    // seed-logo requires a valid signed-in session; skip otherwise (avoids 401s).
    const { data: sess } = await supabase.auth.getSession();
    const token = sess?.session?.access_token;
    const exp = sess?.session?.expires_at ?? 0;
    if (!token || exp * 1000 < Date.now() + 5000) {
      serverSeedRequested.delete(sym);
      return;
    }
    const { data, error } = await supabase.functions.invoke('seed-logo', {
      body: { symbol: sym, domain, name, assetType: 'stock' },
    });
    if (error) return;
    if (data?.success) {
      // Bust cached fallback so the component re-renders and picks up Storage URL
      delete resolved[sym];
      persist();
      // Force a reload across all mounted instances of this symbol via storage event
      window.dispatchEvent(new CustomEvent('stock-logo-seeded', { detail: { sym } }));
    }
  } catch {
    // best-effort
  }
}

// Premium gradient palette — soft, modern, distinct per symbol
const GRADIENTS: Array<{ from: string; to: string; text: string }> = [
  { from: '#3b82f6', to: '#06b6d4', text: '#ffffff' },
  { from: '#8b5cf6', to: '#ec4899', text: '#ffffff' },
  { from: '#10b981', to: '#06b6d4', text: '#ffffff' },
  { from: '#f59e0b', to: '#ef4444', text: '#ffffff' },
  { from: '#6366f1', to: '#8b5cf6', text: '#ffffff' },
  { from: '#14b8a6', to: '#22c55e', text: '#ffffff' },
  { from: '#f43f5e', to: '#a855f7', text: '#ffffff' },
  { from: '#0ea5e9', to: '#6366f1', text: '#ffffff' },
];

function pickGradient(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (seed.charCodeAt(i) + ((hash << 5) - hash)) | 0;
  return GRADIENTS[Math.abs(hash) % GRADIENTS.length];
}

type BuiltInLogoKind = 'axis' | 'reliance' | 'sbi' | 'airtel' | 'bosch' | 'drreddy' | 'ongc' | 'infy' | 'icici' | 'sensex' | 'apple' | 'zomato' | 'lt' | 'bajajfin' | 'bajajauto' | 'tcs' | 'hdfcbank' | 'kotakbank' | 'tatamotors' | 'ntpc' | 'titan' | 'nvda' | 'amzn' | 'meta' | 'msft' | 'googl' | 'tsla' | 'nflx' | 'wipro' | 'sunpharma' | 'hcltech' | 'maruti' | 'adanient' | 'hindunilvr' | 'itc' | 'powergrid' | 'tatasteel' | 'tatainvest' | 'coalindia' | 'asianpaint' | 'nestleind' | 'jswsteel' | 'cipla' | 'techm' | 'tatacomm' | 'abcapital' | 'mahindra' | 'visa'
  | 'aal' | 'dal' | 'ual' | 'luv' | 'ba' | 'jpm' | 'bac' | 'wfc' | 'gs' | 'ms'
  | 'axp' | 'mastercard' | 'pypl' | 'coin' | 'hood' | 'sofi' | 'pltr' | 'snow' | 'crm' | 'adbe'
  | 'orcl' | 'csco' | 'ibm' | 'intc' | 'amd' | 'qcom' | 'avgo' | 'ko' | 'pep' | 'wmt'
  | 'cost' | 'tgt' | 'hd' | 'nke' | 'sbux' | 'mcd' | 'dis' | 'spot' | 'uber' | 'jnj'
  | 'pfe' | 'lly' | 'unh' | 'cvs' | 'baba' | 'tsm' | 'paytm' | 'irctc' | 'lici' | 'nykaa'
  // ---- 50 more (batch 2) ----
  | 'ge' | 'ford' | 'gm' | 'att' | 'vz' | 'tmus' | 'cmcsa' | 'xom' | 'cvx' | 'cop'
  | 'oxy' | 'blk' | 'schw' | 'citi' | 'usb' | 'pnc' | 'brkb' | 'cat' | 'deere' | 'hon'
  | 'rtx' | 'lmt' | 'noc' | 'mmm' | 'dg' | 'dltr' | 'kr' | 'mdlz' | 'mo' | 'pm'
  | 'cl' | 'el' | 'abt' | 'mrk' | 'bmy' | 'amgn' | 'gild' | 'dhr' | 'tmo' | 'abbv'
  | 'amt' | 'pld' | 'btc' | 'eth' | 'bnb' | 'sol' | 'doge' | 'xrp' | 'ada' | 'matic'
  // ---- 50 more (batch 3) ----
  | 'ultracem' | 'britannia' | 'hero' | 'eicher' | 'tvs' | 'motherson' | 'indusind' | 'indigo' | 'irfc' | 'jiofin'
  | 'suzlon' | 'dixon' | 'adanigreen' | 'adaniports' | 'adanipower' | 'gail' | 'ioc' | 'bpcl' | 'hpcl' | 'dabur'
  | 'marico' | 'godrejcp' | 'pidilite' | 'havells' | 'siemens' | 'bhel' | 'bel' | 'hal' | 'muthoot' | 'bob'
  | 'pnb' | 'canbk' | 'yesbank' | 'idfc' | 'hdfclife' | 'sbilife'
  | 'shop' | 'sq' | 'abnb' | 'dash' | 'rblx' | 'zm' | 'ddog' | 'roku' | 'snap' | 'pins'
  | 'lyft' | 'net' | 'crwd' | 'mdb'
  // ---- Precious metals (Yahoo futures) ----
  | 'gold' | 'silver' | 'palladium' | 'platinum';

function getBuiltInLogo(symbol: string): BuiltInLogoKind | null {
  const sym = cleanSymbol(symbol);
  const map: Record<string, BuiltInLogoKind> = {
    RELIANCE: 'reliance', BHARTIARTL: 'airtel', AXISBANK: 'axis', SBIN: 'sbi', SBI: 'sbi',
    BOSCHLTD: 'bosch', BOSCH: 'bosch', DRREDDY: 'drreddy', DRREDDYS: 'drreddy',
    ONGC: 'ongc', INFY: 'infy', INFOSYS: 'infy', ICICIBANK: 'icici', ICICI: 'icici',
    SENSEX: 'sensex', BSESN: 'sensex', AAPL: 'apple', APPLE: 'apple',
    ZOMATO: 'zomato', ETERNAL: 'zomato',
    LT: 'lt', LARSENTOUBRO: 'lt', L_T: 'lt',
    BAJFINANCE: 'bajajfin', BAJAJFINSV: 'bajajfin', BAJAJ_AUTO: 'bajajauto',
    TCS: 'tcs', HDFCBANK: 'hdfcbank', KOTAKBANK: 'kotakbank',
    TATAMOTORS: 'tatamotors', NTPC: 'ntpc', TITAN: 'titan',
    NVDA: 'nvda', AMZN: 'amzn', META: 'meta', MSFT: 'msft',
    GOOGL: 'googl', GOOG: 'googl', TSLA: 'tsla', NFLX: 'nflx',
    WIPRO: 'wipro', SUNPHARMA: 'sunpharma', HCLTECH: 'hcltech',
    MARUTI: 'maruti', ADANIENT: 'adanient', HINDUNILVR: 'hindunilvr',
    ITC: 'itc', POWERGRID: 'powergrid', TATASTEEL: 'tatasteel', TATAINVEST: 'tatainvest',
    COALINDIA: 'coalindia', ASIANPAINT: 'asianpaint', NESTLEIND: 'nestleind',
    JSWSTEEL: 'jswsteel', CIPLA: 'cipla', TECHM: 'techm',
    TATACOMM: 'tatacomm', ABCAPITAL: 'abcapital',
    M_M: 'mahindra', MAHINDRA: 'mahindra',
    V: 'visa', VISA: 'visa',
    // ---- 50 new brand wordmarks ----
    AAL: 'aal', DAL: 'dal', UAL: 'ual', LUV: 'luv', BA: 'ba',
    JPM: 'jpm', BAC: 'bac', WFC: 'wfc', GS: 'gs', MS: 'ms',
    AXP: 'axp', MA: 'mastercard', MASTERCARD: 'mastercard',
    PYPL: 'pypl', COIN: 'coin', HOOD: 'hood', SOFI: 'sofi', PLTR: 'pltr',
    SNOW: 'snow', CRM: 'crm', ADBE: 'adbe', ORCL: 'orcl', CSCO: 'csco',
    IBM: 'ibm', INTC: 'intc', AMD: 'amd', QCOM: 'qcom', AVGO: 'avgo',
    KO: 'ko', PEP: 'pep', WMT: 'wmt', COST: 'cost', TGT: 'tgt',
    HD: 'hd', NKE: 'nke', SBUX: 'sbux', MCD: 'mcd', DIS: 'dis',
    SPOT: 'spot', UBER: 'uber', JNJ: 'jnj', PFE: 'pfe', LLY: 'lly',
    UNH: 'unh', CVS: 'cvs', BABA: 'baba', TSM: 'tsm',
    PAYTM: 'paytm', IRCTC: 'irctc', LICI: 'lici', NYKAA: 'nykaa',
    // ---- 50 more (batch 2) ----
    GE: 'ge', F: 'ford', GM: 'gm', T: 'att', VZ: 'vz', TMUS: 'tmus', CMCSA: 'cmcsa',
    XOM: 'xom', CVX: 'cvx', COP: 'cop', OXY: 'oxy',
    BLK: 'blk', SCHW: 'schw', C: 'citi', USB: 'usb', PNC: 'pnc', BRKB: 'brkb', 'BRK.B': 'brkb',
    CAT: 'cat', DE: 'deere', HON: 'hon', RTX: 'rtx', LMT: 'lmt', NOC: 'noc', MMM: 'mmm',
    DG: 'dg', DLTR: 'dltr', KR: 'kr', MDLZ: 'mdlz', MO: 'mo', PM: 'pm',
    CL: 'cl', EL: 'el',
    ABT: 'abt', MRK: 'mrk', BMY: 'bmy', AMGN: 'amgn', GILD: 'gild',
    DHR: 'dhr', TMO: 'tmo', ABBV: 'abbv', AMT: 'amt', PLD: 'pld',
    BTC: 'btc', BTCUSDT: 'btc', ETH: 'eth', ETHUSDT: 'eth', BNB: 'bnb', BNBUSDT: 'bnb',
    SOL: 'sol', SOLUSDT: 'sol', DOGE: 'doge', DOGEUSDT: 'doge',
    XRP: 'xrp', XRPUSDT: 'xrp', ADA: 'ada', ADAUSDT: 'ada',
    MATIC: 'matic', MATICUSDT: 'matic', POL: 'matic', POLUSDT: 'matic',
    // ---- 50 more (batch 3) ----
    ULTRACEMCO: 'ultracem', BRITANNIA: 'britannia', HEROMOTOCO: 'hero', EICHERMOT: 'eicher',
    TVSMOTOR: 'tvs', MOTHERSON: 'motherson', INDUSINDBK: 'indusind', INDIGO: 'indigo',
    IRFC: 'irfc', JIOFIN: 'jiofin', SUZLON: 'suzlon', DIXON: 'dixon',
    ADANIGREEN: 'adanigreen', ADANIPORTS: 'adaniports', ADANIPOWER: 'adanipower',
    GAIL: 'gail', IOC: 'ioc', BPCL: 'bpcl', HINDPETRO: 'hpcl',
    DABUR: 'dabur', MARICO: 'marico', GODREJCP: 'godrejcp', PIDILITIND: 'pidilite',
    HAVELLS: 'havells', SIEMENS: 'siemens', BHEL: 'bhel', BEL: 'bel', HAL: 'hal',
    MUTHOOTFIN: 'muthoot', BANKBARODA: 'bob', PNB: 'pnb', CANBK: 'canbk',
    YESBANK: 'yesbank', IDFCFIRSTB: 'idfc', HDFCLIFE: 'hdfclife', SBILIFE: 'sbilife',
    SHOP: 'shop', SQ: 'sq', ABNB: 'abnb', DASH: 'dash', RBLX: 'rblx',
    ZM: 'zm', DDOG: 'ddog', ROKU: 'roku', SNAP: 'snap', PINS: 'pins',
    LYFT: 'lyft', NET: 'net', CRWD: 'crwd', MDB: 'mdb',
    // ---- Precious metals (Yahoo futures symbols become GC_F / SI_F / PA_F / PL_F after cleanSymbol) ----
    GC_F: 'gold', GOLD: 'gold', XAUUSD_X: 'gold', XAUUSD: 'gold', XAU: 'gold',
    SI_F: 'silver', SILVER: 'silver',
    PA_F: 'palladium', PALLADIUM: 'palladium',
    PL_F: 'platinum', PLATINUM: 'platinum',
  };
  return map[sym] || null;
}

// Compact reusable wordmark renderer for simple text-on-brand-color logos.
// Mirrors the look of the existing hand-coded marks (TCS, AMZN, NFLX, etc.).
function Wordmark({
  bg, fg = '#FFFFFF', text, size = 14, accent, accentColor,
  sub, subColor, italic, weight = 900, letterSpacing = -0.3,
}: {
  bg: string; fg?: string; text: string; size?: number;
  accent?: boolean; accentColor?: string;
  sub?: string; subColor?: string; italic?: boolean;
  weight?: number; letterSpacing?: number;
}) {
  return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill={bg} />
      <text
        x="32" y={sub ? 28 : 36} textAnchor="middle" dominantBaseline="middle"
        fill={fg} fontFamily="Inter, Arial, sans-serif"
        fontSize={size} fontWeight={weight} fontStyle={italic ? 'italic' : 'normal'}
        letterSpacing={letterSpacing}
      >{text}</text>
      {accent && <rect x="14" y={sub ? 36 : 44} width="36" height="2.5" rx="1.25" fill={accentColor || fg} opacity="0.85" />}
      {sub && (
        <text x="32" y={46} textAnchor="middle" dominantBaseline="middle"
          fill={subColor || fg} fontFamily="Inter, Arial, sans-serif"
          fontSize="7" fontWeight="700" letterSpacing="0.6" opacity="0.85"
        >{sub}</text>
      )}
    </svg>
  );
}


function BuiltInLogoMark({ kind }: { kind: NonNullable<ReturnType<typeof getBuiltInLogo>> }) {
  if (kind === 'mahindra') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <path d="M31.9 10.5c7.9 11.8 14.4 25.3 18.3 40.3h-9.4C38.7 40.7 35.7 31.4 31.9 23c-3.8 8.4-6.8 17.7-8.9 27.8h-9.3c3.9-15 10.3-28.5 18.2-40.3Z" fill="#E31837" />
        <path d="M32 29.1c2.5 6.5 4.6 13.8 6.1 21.7H25.9c1.5-7.9 3.6-15.2 6.1-21.7Z" fill="#B5122B" opacity="0.95" />
      </svg>
    );
  }

  if (kind === 'axis') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#8A1538" />
        <path d="M13 49 32 13l19 36h-9l-3.6-7.4H25.6L22 49h-9Zm15.7-14.3h6.6L32 27.6l-3.3 7.1Z" fill="#fff" />
        <path d="M39 18h12l-6 11.3L39 18Z" fill="#EC9BB3" opacity=".95" />
      </svg>
    );
  }

  if (kind === 'reliance') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#F7F9FC" />
        <circle cx="32" cy="32" r="20" fill="#0A4EA3" />
        <path d="M18 34c7.5-11.5 20.2-15 31-10.4-6.2-1.1-12.7 1.4-17 6.2-4.4 4.8-8.8 6.5-14 4.2Z" fill="#F59E0B" />
        <path d="M20 39c9.2 3.1 18.9-.1 25.2-8.3-1.7 10.9-13.6 17.3-25.2 8.3Z" fill="#D71920" />
      </svg>
    );
  }

  if (kind === 'sbi') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#F8FBFF" />
        <circle cx="32" cy="30" r="18" fill="#1B75BB" />
        <circle cx="32" cy="30" r="6" fill="#F8FBFF" />
        <path d="M28 35h8v15h-8z" fill="#F8FBFF" />
      </svg>
    );
  }

  if (kind === 'airtel') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#E40000" />
        <path d="M40.8 15.2c6 3.8 4.7 12.5-2.5 17.1-4.2 2.7-9.8 3-12.7.8-2.3-1.8-1.6-5 1.6-7.2 2.8-1.9 6.6-1.8 8.4.2 1.2 1.3 1 3.2-.7 4.5 3.5-1.4 5.8-4.2 5.2-7-.7-3.6-5.8-5-11.6-3.1C20.8 23 15.5 29.2 17 35c1.9 7.4 13.6 9.8 25 5-8.9 8.3-23.3 7.6-28.8-1.4-4.8-7.8.3-18.5 11-23.1 6-2.6 12.3-2.7 16.6-.3Z" fill="#fff" />
      </svg>
    );
  }

  if (kind === 'bosch') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#F8FAFC" />
        <circle cx="32" cy="32" r="19" fill="none" stroke="#E20015" strokeWidth="5" />
        <path d="M22 22h8v20h-8V22Zm12 0h8v20h-8V22Z" fill="#1F2937" />
        <path d="M17 49h30" stroke="#E20015" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'drreddy') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FDF7F7" />
        <circle cx="24" cy="28" r="10" fill="#E31E24" />
        <circle cx="40" cy="28" r="10" fill="#0057A8" />
        <path d="M22 43c4.5-5 15.5-5 20 0" stroke="#10A651" strokeWidth="6" strokeLinecap="round" fill="none" />
      </svg>
    );
  }

  if (kind === 'ongc') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#F8FBFF" />
        <path d="M32 10c8 8 13 15.5 13 24a13 13 0 0 1-26 0c0-8.5 5-16 13-24Z" fill="#E31B23" />
        <path d="M32 22c4 4.6 6.2 8.6 6.2 13a6.2 6.2 0 0 1-12.4 0c0-4.4 2.2-8.4 6.2-13Z" fill="#F59E0B" />
        <path d="M18 49h28" stroke="#0B4EA2" strokeWidth="6" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'infy') {
    // Infosys — blue wordmark on white background
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="32" y="30" textAnchor="middle" dominantBaseline="middle" fill="#007CC3" fontFamily="Inter, Arial, sans-serif" fontSize="11" fontWeight="800" letterSpacing="-0.3">Infosys</text>
        <rect x="14" y="38" width="36" height="3" rx="1.5" fill="#007CC3" />
        <rect x="14" y="43" width="22" height="3" rx="1.5" fill="#007CC3" opacity="0.5" />
      </svg>
    );
  }

  if (kind === 'bajajfin') {
    // Bajaj Finance / Bajaj Finserv — navy blue with "Bajaj" wordmark
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="32" y="28" textAnchor="middle" dominantBaseline="middle" fill="#00308F" fontFamily="Inter, Arial, sans-serif" fontSize="13" fontWeight="900" letterSpacing="-0.5">Bajaj</text>
        <rect x="14" y="36" width="36" height="2.5" rx="1.25" fill="#00308F" />
        <text x="32" y="48" textAnchor="middle" dominantBaseline="middle" fill="#00308F" fontFamily="Inter, Arial, sans-serif" fontSize="7" fontWeight="600" letterSpacing="0.5" opacity="0.7">FINSERV</text>
      </svg>
    );
  }

  if (kind === 'bajajauto') {
    // Bajaj Auto — the classic Bajaj blue shield style
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <path d="M32 10 L50 20 L50 40 L32 54 L14 40 L14 20 Z" fill="#00308F" />
        <text x="32" y="34" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="10" fontWeight="800" letterSpacing="-0.3">BAJAJ</text>
        <text x="32" y="44" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="6" fontWeight="600" letterSpacing="1" opacity="0.85">AUTO</text>
      </svg>
    );
  }

  if (kind === 'icici') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FDF4EF" />
        <circle cx="32" cy="32" r="19" fill="#F58220" />
        <circle cx="32" cy="32" r="11" fill="#A41E22" />
        <path d="M23 42c7-2 14-9 18-20 3 11-2 22-11 24-3 .7-5.4-.2-7-4Z" fill="#fff" opacity=".9" />
      </svg>
    );
  }

  if (kind === 'sensex') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#0F172A" />
        <path d="M14 44 25 33l8 6 17-20" fill="none" stroke="#22C55E" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14 50h36" stroke="#38BDF8" strokeWidth="4" strokeLinecap="round" opacity=".9" />
      </svg>
    );
  }

  if (kind === 'apple') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#F8FAFC" />
        <g transform="translate(4 0)">
          <path d="M38.6 10.5c.4 4.2-2.9 8.1-6.9 8.6-.3-4.1 3-8 6.9-8.6Z" fill="#111827" />
          <path d="M45.8 42.4c-1.1 2.8-1.7 4-3.1 6.2-2 3.1-4.8 7-8.2 7.1-3.1.1-3.9-2.1-8.1-2.1s-5.1 2.2-8.2 2.1c-3.5-.1-6.2-3.6-8.2-6.7-5.5-8.5-6.1-18.6-2.7-23.9 2.4-3.8 6.1-6 9.7-6.1 3.8-.1 6.2 2.2 9.4 2.2 3.1 0 5-2.2 9.5-1.9 3.4.3 6.9 1.8 9.2 4.9-7.9 4.4-6.7 15.7.7 18.2Z" fill="#111827" />
        </g>
      </svg>
    );
  }

  if (kind === 'zomato') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#E23744" />
        <text
          x="32"
          y="36"
          textAnchor="middle"
          dominantBaseline="middle"
          fill="#FFFFFF"
          fontFamily="Inter, Arial, sans-serif"
          fontSize="15"
          fontWeight="800"
          letterSpacing="0"
        >
          zomato
        </text>
      </svg>
    );
  }

  if (kind === 'lt') {
    // Larsen & Toubro — official wordmark style: white "LT" on signature L&T blue square.
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#0072BC" />
        <text
          x="32"
          y="38"
          textAnchor="middle"
          dominantBaseline="middle"
          fill="#FFFFFF"
          fontFamily="Inter, Arial, sans-serif"
          fontSize="22"
          fontWeight="900"
          letterSpacing="-0.5"
        >
          L&amp;T
        </text>
      </svg>
    );
  }

  // ---- TCS ----
  if (kind === 'tcs') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="32" y="28" textAnchor="middle" dominantBaseline="middle" fill="#2B2D42" fontFamily="Inter, Arial, sans-serif" fontSize="14" fontWeight="900" letterSpacing="-0.5">TCS</text>
        <rect x="14" y="36" width="36" height="2.5" rx="1.25" fill="#E31937" />
        <text x="32" y="48" textAnchor="middle" dominantBaseline="middle" fill="#6B7280" fontFamily="Inter, Arial, sans-serif" fontSize="5.5" fontWeight="600" letterSpacing="0.8">TATA CONSULTANCY</text>
      </svg>
    );
  }

  // ---- HDFC Bank ----
  if (kind === 'hdfcbank') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#004B8D" />
        <text x="32" y="28" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="11" fontWeight="900" letterSpacing="-0.3">HDFC</text>
        <rect x="16" y="34" width="32" height="2" rx="1" fill="#ED1C24" />
        <text x="32" y="46" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="8" fontWeight="700" letterSpacing="0.5" opacity="0.85">BANK</text>
      </svg>
    );
  }

  // ---- Kotak Bank ----
  if (kind === 'kotakbank') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#ED1C24" />
        <text x="32" y="34" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="12" fontWeight="900" letterSpacing="-0.3">Kotak</text>
        <rect x="16" y="44" width="32" height="2" rx="1" fill="#FFFFFF" opacity="0.5" />
      </svg>
    );
  }

  // ---- Tata Motors ----
  if (kind === 'tatamotors') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#1A1F71" />
        <ellipse cx="32" cy="28" rx="16" ry="12" fill="none" stroke="#FFFFFF" strokeWidth="2.5" />
        <text x="32" y="48" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="7" fontWeight="700" letterSpacing="1">TATA</text>
      </svg>
    );
  }

  // ---- NTPC ----
  if (kind === 'ntpc') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#1B3C73" />
        <text x="32" y="30" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="14" fontWeight="900" letterSpacing="-0.5">NTPC</text>
        <rect x="16" y="38" width="32" height="3" rx="1.5" fill="#F7941D" />
        <rect x="16" y="43" width="22" height="3" rx="1.5" fill="#F7941D" opacity="0.5" />
      </svg>
    );
  }

  // ---- Titan ----
  if (kind === 'titan') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="32" y="34" textAnchor="middle" dominantBaseline="middle" fill="#1A1A2E" fontFamily="Inter, Arial, sans-serif" fontSize="14" fontWeight="900" letterSpacing="1">TITAN</text>
        <rect x="14" y="42" width="36" height="2" rx="1" fill="#C5A55A" />
      </svg>
    );
  }

  // ---- NVIDIA ----
  if (kind === 'nvda') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#76B900" />
        <path d="M24 20c3-1 6.5-.5 9.5 1.5C36 23.5 38 27 38 31c0 5-3.5 9-8 10v-6c2.5-.8 4-3 4-5.5 0-3.5-3-6.5-6.5-6.5H24V20Z" fill="#FFFFFF" />
        <path d="M27 23v18c-4-1.5-7-5.5-7-10s3-8.5 7-8Z" fill="#FFFFFF" />
        <text x="32" y="52" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="6" fontWeight="800" letterSpacing="1">NVIDIA</text>
      </svg>
    );
  }

  // ---- Amazon ----
  if (kind === 'amzn') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#232F3E" />
        <text x="32" y="30" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="11" fontWeight="800" letterSpacing="-0.3">amazon</text>
        <path d="M18 38c8 6 20 6 28 0" fill="none" stroke="#FF9900" strokeWidth="3" strokeLinecap="round" />
        <path d="M42 35l4 3-4 3" fill="none" stroke="#FF9900" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // ---- Meta ----
  if (kind === 'meta') {
    return (
      <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
        <rect width="24" height="24" rx="5" fill="#FFFFFF" />
        <path fill="#0467DF" d="M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973.073.314.16.599.265.86.108.267.23.52.371.761.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325.183.3 2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843.33-.278.604-.606.81-.973.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303Zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98l.211-.327c1.12-1.667 2.118-2.602 3.358-2.602Zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533.342-.184.704-.285 1.088-.285Z" />
      </svg>
    );
  }

  // ---- Microsoft ----
  if (kind === 'msft') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#F3F3F3" />
        <rect x="14" y="14" width="16" height="16" fill="#F25022" />
        <rect x="34" y="14" width="16" height="16" fill="#7FBA00" />
        <rect x="14" y="34" width="16" height="16" fill="#00A4EF" />
        <rect x="34" y="34" width="16" height="16" fill="#FFB900" />
      </svg>
    );
  }

  // ---- Google ----
  if (kind === 'googl') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="9" y="42" fill="#4285F4" fontFamily="Inter, Arial, sans-serif" fontSize="30" fontWeight="800">G</text>
        <text x="26" y="42" fill="#EA4335" fontFamily="Inter, Arial, sans-serif" fontSize="30" fontWeight="800">o</text>
        <text x="38" y="42" fill="#FBBC05" fontFamily="Inter, Arial, sans-serif" fontSize="30" fontWeight="800">o</text>
        <text x="50" y="42" fill="#34A853" fontFamily="Inter, Arial, sans-serif" fontSize="22" fontWeight="800">g</text>
      </svg>
    );
  }

  // ---- Tesla ----
  if (kind === 'tsla') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#CC0000" />
        <text x="32" y="36" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="28" fontWeight="900" letterSpacing="-1">T</text>
        <rect x="18" y="16" width="28" height="3" rx="1.5" fill="#FFFFFF" />
      </svg>
    );
  }

  // ---- Netflix ----
  if (kind === 'nflx') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#000000" />
        <text x="32" y="36" textAnchor="middle" dominantBaseline="middle" fill="#E50914" fontFamily="Inter, Arial, sans-serif" fontSize="22" fontWeight="900" letterSpacing="-0.5">N</text>
      </svg>
    );
  }

  // ---- Wipro ----
  if (kind === 'wipro') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <path d="M14 38c6-14 12-20 18-20s12 6 18 20" fill="none" stroke="#3B1F8C" strokeWidth="4" strokeLinecap="round" />
        <circle cx="32" cy="24" r="4" fill="#3B1F8C" />
        <text x="32" y="52" textAnchor="middle" dominantBaseline="middle" fill="#3B1F8C" fontFamily="Inter, Arial, sans-serif" fontSize="8" fontWeight="700" letterSpacing="0.5">Wipro</text>
      </svg>
    );
  }

  // ---- Sun Pharma ----
  if (kind === 'sunpharma') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <circle cx="32" cy="28" r="10" fill="#F7941D" />
        <path d="M32 14v4M32 38v4M22 28h-4M46 28h-4M24.3 20.3l2.8 2.8M36.9 32.9l2.8 2.8M39.7 20.3l-2.8 2.8M27.1 32.9l-2.8 2.8" stroke="#F7941D" strokeWidth="2.5" strokeLinecap="round" />
        <text x="32" y="50" textAnchor="middle" dominantBaseline="middle" fill="#1A1A2E" fontFamily="Inter, Arial, sans-serif" fontSize="6" fontWeight="700" letterSpacing="0.5">SUN PHARMA</text>
      </svg>
    );
  }

  // ---- HCL Tech ----
  if (kind === 'hcltech') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#0070AD" />
        <text x="32" y="30" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="16" fontWeight="900" letterSpacing="-0.5">HCL</text>
        <text x="32" y="46" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="7" fontWeight="600" letterSpacing="1" opacity="0.8">TECH</text>
      </svg>
    );
  }

  // ---- Maruti Suzuki ----
  if (kind === 'maruti') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#1A1F71" />
        <text x="32" y="28" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="18" fontWeight="900" letterSpacing="-1">S</text>
        <text x="32" y="48" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="6" fontWeight="600" letterSpacing="1.5" opacity="0.8">SUZUKI</text>
      </svg>
    );
  }

  // ---- Adani Enterprises ----
  if (kind === 'adanient') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#003B71" />
        <text x="32" y="28" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="20" fontWeight="900" letterSpacing="-1">A</text>
        <rect x="18" y="36" width="28" height="2.5" rx="1.25" fill="#8DC63F" />
        <text x="32" y="48" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="6" fontWeight="600" letterSpacing="1" opacity="0.8">ADANI</text>
      </svg>
    );
  }

  // ---- Hindustan Unilever ----
  if (kind === 'hindunilvr') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="32" y="34" textAnchor="middle" dominantBaseline="middle" fill="#1F36C7" fontFamily="Inter, Arial, sans-serif" fontSize="24" fontWeight="900" letterSpacing="-1">U</text>
        <text x="32" y="52" textAnchor="middle" dominantBaseline="middle" fill="#1F36C7" fontFamily="Inter, Arial, sans-serif" fontSize="5.5" fontWeight="600" letterSpacing="0.5">UNILEVER</text>
      </svg>
    );
  }

  // ---- ITC ----
  if (kind === 'itc') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#003B73" />
        <text x="32" y="34" textAnchor="middle" dominantBaseline="middle" fill="#D4AF37" fontFamily="Inter, Arial, sans-serif" fontSize="20" fontWeight="900" letterSpacing="1">ITC</text>
        <rect x="16" y="44" width="32" height="2" rx="1" fill="#D4AF37" opacity="0.6" />
      </svg>
    );
  }

  // ---- Power Grid ----
  if (kind === 'powergrid') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#1B5E20" />
        <path d="M32 14l-4 18h8l-4 18" fill="none" stroke="#FFEB3B" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="32" y="56" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="5" fontWeight="700" letterSpacing="0.8">POWERGRID</text>
      </svg>
    );
  }

  // ---- Tata Steel / Tata Investment use official image files in public/stock-logos ----
  if (kind === 'tatasteel') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#0A0A0A" />
        <image href="/stock-logos/TATASTEEL.png" x="5" y="20" width="54" height="16" preserveAspectRatio="xMidYMid meet" />
      </svg>
    );
  }

  if (kind === 'tatainvest') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <image href="/stock-logos/TATAINVEST.png" x="4" y="24" width="56" height="12" preserveAspectRatio="xMidYMid meet" />
      </svg>
    );
  }

  // ---- Coal India ----
  if (kind === 'coalindia') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#1A1A1A" />
        <text x="32" y="28" textAnchor="middle" dominantBaseline="middle" fill="#F7941D" fontFamily="Inter, Arial, sans-serif" fontSize="10" fontWeight="900" letterSpacing="-0.3">COAL</text>
        <text x="32" y="42" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="10" fontWeight="900" letterSpacing="-0.3">INDIA</text>
      </svg>
    );
  }

  // ---- Asian Paints ----
  // Rendered as inline vector art: the previously used uploaded PNG asset URL
  // is not resolvable in every runtime (dev preview / Capacitor WebView) and
  // silently fell back to a blank white tile.
  if (kind === 'asianpaint') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <rect x="0.5" y="0.5" width="63" height="63" rx="13.5" fill="none" stroke="#E5E7EB" />
        <path d="M32 12c7.2 6.6 12 12.6 12 18.6C44 38.2 38.6 44 32 44s-12-5.8-12-13.4C20 24.6 24.8 18.6 32 12z" fill="#E4002B" />
        <path d="M32 12c7.2 6.6 12 12.6 12 18.6C44 38.2 38.6 44 32 44V12z" fill="#B8001F" />
        <text x="32" y="55" textAnchor="middle" fill="#1A1A1A" fontFamily="Inter, Arial, sans-serif" fontSize="11" fontWeight="900" letterSpacing="-0.4">AP</text>
      </svg>
    );
  }

  // ---- Nestlé India (official brand logo) ----
  if (kind === 'nestleind') {
    return (
      <div className="h-full w-full rounded-[14px] bg-white flex items-center justify-center overflow-hidden">
        <img
          src={nestleAsset.url}
          alt="Nestlé"
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-[88%] w-[88%] object-contain"
        />
      </div>
    );
  }

  // ---- JSW Steel ----
  if (kind === 'jswsteel') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#003366" />
        <text x="32" y="30" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="16" fontWeight="900" letterSpacing="-0.5">JSW</text>
        <rect x="16" y="38" width="32" height="2.5" rx="1.25" fill="#E31937" />
        <text x="32" y="50" textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontFamily="Inter, Arial, sans-serif" fontSize="7" fontWeight="600" letterSpacing="1" opacity="0.8">STEEL</text>
      </svg>
    );
  }

  // ---- Cipla ----
  if (kind === 'cipla') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="32" y="34" textAnchor="middle" dominantBaseline="middle" fill="#E31937" fontFamily="Inter, Arial, sans-serif" fontSize="16" fontWeight="900" letterSpacing="-0.3">Cipla</text>
        <rect x="18" y="42" width="28" height="2" rx="1" fill="#E31937" opacity="0.4" />
      </svg>
    );
  }

  // ---- Tech Mahindra ----
  if (kind === 'techm') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <text x="32" y="28" textAnchor="middle" dominantBaseline="middle" fill="#E31937" fontFamily="Inter, Arial, sans-serif" fontSize="11" fontWeight="900" letterSpacing="-0.3">Tech</text>
        <text x="32" y="42" textAnchor="middle" dominantBaseline="middle" fill="#E31937" fontFamily="Inter, Arial, sans-serif" fontSize="8" fontWeight="700" letterSpacing="0.5">Mahindra</text>
        <path d="M14 50h36" stroke="#1A1F71" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'tatacomm') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <ellipse cx="32" cy="24" rx="14" ry="10" fill="#486AAE" />
        <rect x="29" y="14" width="6" height="12" fill="#FFFFFF" />
        <text x="32" y="44" textAnchor="middle" dominantBaseline="middle" fill="#486AAE" fontFamily="Inter, Arial, sans-serif" fontSize="7" fontWeight="800" letterSpacing="0.3">TATA COMM</text>
      </svg>
    );
  }

  if (kind === 'abcapital') {
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#FFFFFF" />
        <g transform="translate(12,12)">
          <path d="M20 0 L24 8 L20 6 L16 8 Z" fill="#F5A623" />
          <path d="M20 6 L28 14 L24 8 Z" fill="#F5A623" />
          <path d="M20 6 L12 14 L16 8 Z" fill="#F5A623" />
          <path d="M12 14 L8 18 L16 8 Z" fill="#F7C948" />
          <path d="M28 14 L32 18 L24 8 Z" fill="#F7C948" />
          <path d="M8 18 L4 24 L12 14 Z" fill="#F7C948" />
          <path d="M32 18 L36 24 L28 14 Z" fill="#F7C948" />
        </g>
        <text x="32" y="50" textAnchor="middle" dominantBaseline="middle" fill="#C0392B" fontFamily="Inter, Arial, sans-serif" fontSize="5.5" fontWeight="800" letterSpacing="0.2">AB CAPITAL</text>
      </svg>
    );
  }

  if (kind === 'visa') {
    // Official Visa wordmark — white on signature navy field so it stays
    // visible on both light and dark surfaces.
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#1434CB" />
        <svg x="6" y="22" width="52" height="20" viewBox="0 0 1000 324.68" preserveAspectRatio="xMidYMid meet">
          <path fill="#FFFFFF" d="m651.19.5c-70.93,0-134.32,36.77-134.32,104.69,0,77.9,112.42,83.28,112.42,122.42,0,16.48-18.88,31.23-51.14,31.23-45.77,0-79.98-20.61-79.98-20.61l-14.64,68.55s39.41,17.41,91.73,17.41c77.55,0,138.58-38.57,138.58-107.66,0-82.32-112.89-87.54-112.89-123.86,0-12.91,15.5-27.05,47.66-27.05,36.29,0,65.89,14.99,65.89,14.99l14.33-66.2S696.61.5,651.18.5h0ZM2.22,5.5L.5,15.49s29.84,5.46,56.72,16.36c34.61,12.49,37.07,19.77,42.9,42.35l63.51,244.83h85.14L379.93,5.5h-84.94l-84.28,213.17-34.39-180.7c-3.15-20.68-19.13-32.48-38.68-32.48,0,0-135.41,0-135.41,0Zm411.87,0l-66.63,313.53h81L494.85,5.5h-80.76Zm451.76,0c-19.53,0-29.88,10.46-37.47,28.73l-118.67,284.8h84.94l16.43-47.47h103.48l9.99,47.47h74.95L934.12,5.5h-68.27Zm11.05,84.71l25.18,117.65h-67.45l42.28-117.65h0Z"/>
        </svg>
        <rect x="10" y="46" width="44" height="2.5" rx="1.25" fill="#F7B600" />
      </svg>
    );
  }

  // ---- 50 brand wordmarks (stylized text in brand colors) ----
  if (kind === 'aal') return <Wordmark bg="#0078D2" text="AA" size={22} sub="AMERICAN" />;
  if (kind === 'dal') return <Wordmark bg="#003366" text="DELTA" size={12} accent accentColor="#E01933" />;
  if (kind === 'ual') return <Wordmark bg="#002244" text="UNITED" size={11} accent accentColor="#3399CC" />;
  if (kind === 'luv') return <Wordmark bg="#304CB2" text="SOUTHWEST" size={7.5} accent accentColor="#F9B612" />;
  if (kind === 'ba') return <Wordmark bg="#0033A0" text="BOEING" size={11} accent accentColor="#FFFFFF" />;
  if (kind === 'jpm') return <Wordmark bg="#0F4C81" text="JPM" size={18} sub="CHASE" />;
  if (kind === 'bac') return <Wordmark bg="#012169" text="BofA" size={16} accent accentColor="#E31837" />;
  if (kind === 'wfc') return <Wordmark bg="#B31B1B" fg="#FFCD41" text="WF" size={22} sub="WELLS FARGO" subColor="#FFFFFF" />;
  if (kind === 'gs') return <Wordmark bg="#7399C6" text="GS" size={22} sub="GOLDMAN" />;
  if (kind === 'ms') return <Wordmark bg="#00355E" text="MS" size={22} sub="MORGAN STANLEY" />;
  if (kind === 'axp') return <Wordmark bg="#006FCF" text="AMEX" size={13} accent accentColor="#FFFFFF" />;
  if (kind === 'mastercard') return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#FFFFFF" />
      <circle cx="26" cy="32" r="13" fill="#EB001B" />
      <circle cx="38" cy="32" r="13" fill="#F79E1B" opacity="0.92" />
      <path d="M32 23a13 13 0 0 1 0 18 13 13 0 0 1 0-18Z" fill="#FF5F00" />
    </svg>
  );
  if (kind === 'pypl') return <Wordmark bg="#003087" fg="#009CDE" text="P" size={28} sub="PayPal" subColor="#FFFFFF" />;
  if (kind === 'coin') return <Wordmark bg="#0052FF" text="COIN" size={14} accent />;
  if (kind === 'hood') return <Wordmark bg="#00C805" text="Hood" size={14} accent accentColor="#FFFFFF" />;
  if (kind === 'sofi') return <Wordmark bg="#00A4E4" text="SoFi" size={16} accent accentColor="#FFFFFF" />;
  if (kind === 'pltr') return <Wordmark bg="#101113" text="PLTR" size={13} accent accentColor="#26B6E8" />;
  if (kind === 'snow') return <Wordmark bg="#29B5E8" text="snow" size={14} accent accentColor="#FFFFFF" />;
  if (kind === 'crm') return <Wordmark bg="#00A1E0" text="CRM" size={15} sub="salesforce" />;
  if (kind === 'adbe') return <Wordmark bg="#FA0F00" text="A" size={32} sub="Adobe" />;
  if (kind === 'orcl') return <Wordmark bg="#C74634" text="ORACLE" size={10} accent accentColor="#FFFFFF" />;
  if (kind === 'csco') return <Wordmark bg="#1BA0D7" text="cisco" size={14} accent accentColor="#FFFFFF" />;
  if (kind === 'ibm') return <Wordmark bg="#052FAD" text="IBM" size={20} accent accentColor="#FFFFFF" />;
  if (kind === 'intc') return <Wordmark bg="#0071C5" text="intel" size={16} italic />;
  if (kind === 'amd') return <Wordmark bg="#000000" fg="#77B900" text="AMD" size={18} />;
  if (kind === 'qcom') return <Wordmark bg="#3253DC" text="Q" size={30} sub="Qualcomm" />;
  if (kind === 'avgo') return <Wordmark bg="#CC092F" text="AVGO" size={13} sub="BROADCOM" />;
  if (kind === 'ko') return <Wordmark bg="#F40009" text="Coca" size={14} sub="COLA" italic />;
  if (kind === 'pep') return <Wordmark bg="#004B93" fg="#FFFFFF" text="PEPSI" size={11} accent accentColor="#E32934" />;
  if (kind === 'wmt') return <Wordmark bg="#0071CE" fg="#FFC220" text="Walmart" size={11} accent accentColor="#FFC220" />;
  if (kind === 'cost') return <Wordmark bg="#E32129" fg="#FFFFFF" text="COSTCO" size={11} accent accentColor="#005DAA" />;
  if (kind === 'tgt') return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#CC0000" />
      <circle cx="32" cy="32" r="16" fill="#FFFFFF" />
      <circle cx="32" cy="32" r="10" fill="#CC0000" />
      <circle cx="32" cy="32" r="4.5" fill="#FFFFFF" />
    </svg>
  );
  if (kind === 'hd') return <Wordmark bg="#F96302" text="HD" size={24} sub="HOME DEPOT" />;
  if (kind === 'nke') return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#111111" />
      <path d="M14 38c8-9 21-15 32-12-9 1-19 7-26 13-3 2.5-5 2-6-1Z" fill="#FFFFFF" />
    </svg>
  );
  if (kind === 'sbux') return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#006241" />
      <circle cx="32" cy="32" r="16" fill="none" stroke="#FFFFFF" strokeWidth="3" />
      <text x="32" y="36" textAnchor="middle" fill="#FFFFFF" fontFamily="Inter" fontSize="14" fontWeight="900">★</text>
    </svg>
  );
  if (kind === 'mcd') return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#DA291C" />
      <path d="M14 50V22c0-5 4-8 8-8s7 3 10 10c3-7 6-10 10-10s8 3 8 8v28h-8V28l-6 22h-8L22 28v22h-8Z" fill="#FFC72C" />
    </svg>
  );
  if (kind === 'dis') return <Wordmark bg="#1A237E" text="Disney" size={13} italic letterSpacing={-0.5} />;
  if (kind === 'spot') return <Wordmark bg="#1DB954" fg="#000000" text="Spotify" size={11} weight={800} />;
  if (kind === 'uber') return <Wordmark bg="#000000" text="Uber" size={16} weight={800} />;
  if (kind === 'jnj') return <Wordmark bg="#FFFFFF" fg="#D71921" text="J&amp;J" size={20} italic sub="Johnson" subColor="#D71921" />;
  if (kind === 'pfe') return <Wordmark bg="#0093D0" text="Pfizer" size={14} italic accent accentColor="#FFFFFF" />;
  if (kind === 'lly') return <Wordmark bg="#D52B1E" text="Lilly" size={16} italic accent accentColor="#FFFFFF" />;
  if (kind === 'unh') return <Wordmark bg="#002677" text="UNH" size={18} sub="UnitedHealth" />;
  if (kind === 'cvs') return <Wordmark bg="#CC0000" text="CVS" size={20} sub="Health" />;
  if (kind === 'baba') return <Wordmark bg="#FF6A00" text="Alibaba" size={11} accent accentColor="#FFFFFF" />;
  if (kind === 'tsm') return <Wordmark bg="#C8102E" text="tsmc" size={16} accent accentColor="#FFFFFF" />;
  if (kind === 'paytm') return <Wordmark bg="#FFFFFF" fg="#002970" text="Paytm" size={14} accent accentColor="#00BAF2" />;
  if (kind === 'irctc') return <Wordmark bg="#F47216" text="IRCTC" size={13} accent accentColor="#FFFFFF" />;
  if (kind === 'lici') return <Wordmark bg="#FFFFFF" fg="#002F6C" text="LIC" size={22} sub="of India" subColor="#FBB116" />;
  if (kind === 'nykaa') return <Wordmark bg="#FFFFFF" fg="#FC2779" text="Nykaa" size={14} accent accentColor="#FC2779" />;

  // ---- 50 more (batch 2) ----
  if (kind === 'ge') return <Wordmark bg="#3A6CB4" text="GE" size={26} />;
  if (kind === 'ford') return <Wordmark bg="#003478" text="Ford" size={16} italic />;
  if (kind === 'gm') return <Wordmark bg="#FFFFFF" fg="#005DAA" text="GM" size={24} accent accentColor="#005DAA" />;
  if (kind === 'att') return <Wordmark bg="#FFFFFF" fg="#00A8E0" text="AT&T" size={18} />;
  if (kind === 'vz') return <Wordmark bg="#000000" text="verizon" size={11} accent accentColor="#EE0000" />;
  if (kind === 'tmus') return <Wordmark bg="#E20074" text="T" size={32} sub="MOBILE" />;
  if (kind === 'cmcsa') return <Wordmark bg="#000000" text="Comcast" size={11} />;
  if (kind === 'xom') return <Wordmark bg="#FFFFFF" fg="#E32119" text="Exxon" size={13} sub="MOBIL" subColor="#003B71" />;
  if (kind === 'cvx') return <Wordmark bg="#0066B2" text="Chevron" size={10} accent accentColor="#ED1B2D" />;
  if (kind === 'cop') return <Wordmark bg="#A6192E" text="COP" size={20} sub="CONOCO" />;
  if (kind === 'oxy') return <Wordmark bg="#D71921" text="OXY" size={22} />;
  if (kind === 'blk') return <Wordmark bg="#000000" text="BlackRock" size={9} />;
  if (kind === 'schw') return <Wordmark bg="#00A0DF" text="schwab" size={11} />;
  if (kind === 'citi') return <Wordmark bg="#FFFFFF" fg="#003B70" text="citi" size={22} accent accentColor="#EE2E24" />;
  if (kind === 'usb') return <Wordmark bg="#0C2074" text="U.S." size={16} sub="BANK" />;
  if (kind === 'pnc') return <Wordmark bg="#F58025" text="PNC" size={22} />;
  if (kind === 'brkb') return <Wordmark bg="#FFFFFF" fg="#1C1C1C" text="BRK" size={20} sub="BERKSHIRE" />;
  if (kind === 'cat') return <Wordmark bg="#FFCD11" fg="#000000" text="CAT" size={22} />;
  if (kind === 'deere') return <Wordmark bg="#367C2B" text="JOHN" size={14} sub="DEERE" subColor="#FFDE00" />;
  if (kind === 'hon') return <Wordmark bg="#EE2A24" text="Honeywell" size={9} />;
  if (kind === 'rtx') return <Wordmark bg="#C8102E" text="RTX" size={22} />;
  if (kind === 'lmt') return <Wordmark bg="#0033A0" text="LM" size={20} sub="LOCKHEED" />;
  if (kind === 'noc') return <Wordmark bg="#005EB8" text="NG" size={20} sub="NORTHROP" />;
  if (kind === 'mmm') return <Wordmark bg="#E2231A" text="3M" size={26} />;
  if (kind === 'dg') return <Wordmark bg="#FFD400" fg="#000000" text="DG" size={22} sub="DOLLAR" subColor="#000000" />;
  if (kind === 'dltr') return <Wordmark bg="#1B5E20" text="$" size={28} sub="TREE" />;
  if (kind === 'kr') return <Wordmark bg="#004785" text="Kroger" size={11} />;
  if (kind === 'mdlz') return <Wordmark bg="#7C2D8C" text="Mondelez" size={9} />;
  if (kind === 'mo') return <Wordmark bg="#003F87" text="Altria" size={13} />;
  if (kind === 'pm') return <Wordmark bg="#005EB8" text="PMI" size={22} />;
  if (kind === 'cl') return <Wordmark bg="#E1251B" text="Colgate" size={10} />;
  if (kind === 'el') return <Wordmark bg="#000000" text="ESTÉE" size={13} sub="LAUDER" />;
  if (kind === 'abt') return <Wordmark bg="#009CDE" text="Abbott" size={12} />;
  if (kind === 'mrk') return <Wordmark bg="#00857C" text="Merck" size={13} />;
  if (kind === 'bmy') return <Wordmark bg="#BE2BBB" text="BMS" size={20} sub="SQUIBB" />;
  if (kind === 'amgn') return <Wordmark bg="#0063C3" text="Amgen" size={13} />;
  if (kind === 'gild') return <Wordmark bg="#EE3424" text="GILEAD" size={11} />;
  if (kind === 'dhr') return <Wordmark bg="#005DAA" text="Danaher" size={11} />;
  if (kind === 'tmo') return <Wordmark bg="#D71920" text="Thermo" size={11} sub="FISHER" />;
  if (kind === 'abbv') return <Wordmark bg="#071D49" text="abbvie" size={11} />;
  if (kind === 'amt') return <Wordmark bg="#E31837" text="AMT" size={22} sub="TOWER" />;
  if (kind === 'pld') return <Wordmark bg="#0033A0" text="Prologis" size={10} />;
  if (kind === 'btc') return <Wordmark bg="#F7931A" text="₿" size={32} sub="BITCOIN" />;
  if (kind === 'eth') return <Wordmark bg="#627EEA" text="Ξ" size={32} sub="ETHEREUM" />;
  if (kind === 'bnb') return <Wordmark bg="#F3BA2F" fg="#000000" text="BNB" size={20} />;
  if (kind === 'sol') return <Wordmark bg="#000000" text="SOL" size={20} sub="SOLANA" subColor="#14F195" />;
  if (kind === 'doge') return <Wordmark bg="#C2A633" text="Ð" size={32} sub="DOGE" />;
  if (kind === 'xrp') return <Wordmark bg="#000000" text="XRP" size={22} />;
  if (kind === 'ada') return <Wordmark bg="#0033AD" text="ADA" size={22} sub="CARDANO" />;
  if (kind === 'matic') return <Wordmark bg="#8247E5" text="POL" size={20} sub="POLYGON" />;

  // ---- 50 more (batch 3) ----
  if (kind === 'ultracem') return <Wordmark bg="#003366" text="UltraTech" size={9} sub="CEMENT" subColor="#F58025" />;
  if (kind === 'britannia') return <Wordmark bg="#E2231A" text="Britannia" size={9} accent accentColor="#FFFFFF" />;
  if (kind === 'hero') return <Wordmark bg="#ED1C24" text="HERO" size={14} sub="MOTOCORP" />;
  if (kind === 'eicher') return <Wordmark bg="#000000" text="Royal" size={12} sub="ENFIELD" subColor="#C8A415" />;
  if (kind === 'tvs') return <Wordmark bg="#0033A0" text="TVS" size={22} accent accentColor="#E31937" />;
  if (kind === 'motherson') return <Wordmark bg="#003B71" text="MSSL" size={16} sub="MOTHERSON" />;
  if (kind === 'indusind') return <Wordmark bg="#7B1818" text="IndusInd" size={10} sub="BANK" />;
  if (kind === 'indigo') return <Wordmark bg="#0B2E61" text="IndiGo" size={13} accent accentColor="#0099CC" />;
  if (kind === 'irfc') return <Wordmark bg="#1B4E9B" text="IRFC" size={16} sub="RAILWAY FIN" />;
  if (kind === 'jiofin') return <Wordmark bg="#0F3CC9" text="Jio" size={20} sub="FINANCIAL" />;
  if (kind === 'suzlon') return <Wordmark bg="#E31937" text="Suzlon" size={13} accent accentColor="#FFFFFF" />;
  if (kind === 'dixon') return <Wordmark bg="#003B71" text="DIXON" size={13} sub="TECH" />;
  if (kind === 'adanigreen') return <Wordmark bg="#0E8C3A" text="Adani" size={12} sub="GREEN" />;
  if (kind === 'adaniports') return <Wordmark bg="#003B71" text="Adani" size={12} sub="PORTS" />;
  if (kind === 'adanipower') return <Wordmark bg="#231F20" text="Adani" size={12} sub="POWER" subColor="#F7941D" />;
  if (kind === 'gail') return <Wordmark bg="#0066B3" text="GAIL" size={16} sub="INDIA" />;
  if (kind === 'ioc') return <Wordmark bg="#F58220" text="IOC" size={22} sub="INDIANOIL" />;
  if (kind === 'bpcl') return <Wordmark bg="#FFD200" fg="#003B71" text="BPCL" size={14} accent accentColor="#003B71" />;
  if (kind === 'hpcl') return <Wordmark bg="#0072BC" text="HPCL" size={14} accent accentColor="#FFD200" />;
  if (kind === 'dabur') return <Wordmark bg="#E2231A" text="Dabur" size={13} accent accentColor="#FFFFFF" />;
  if (kind === 'marico') return <Wordmark bg="#00A651" text="Marico" size={12} accent accentColor="#FFFFFF" />;
  if (kind === 'godrejcp') return <Wordmark bg="#00B5E2" text="Godrej" size={11} accent accentColor="#FFFFFF" />;
  if (kind === 'pidilite') return <Wordmark bg="#E2231A" text="Pidilite" size={10} accent accentColor="#FFFFFF" />;
  if (kind === 'havells') return <Wordmark bg="#E2231A" text="Havells" size={11} accent accentColor="#FFFFFF" />;
  if (kind === 'siemens') return <Wordmark bg="#009999" text="SIEMENS" size={8} accent accentColor="#FFFFFF" />;
  if (kind === 'bhel') return <Wordmark bg="#003B71" text="BHEL" size={16} sub="BHARAT HEAVY" />;
  if (kind === 'bel') return <Wordmark bg="#003B71" text="BEL" size={20} sub="ELECTRONICS" />;
  if (kind === 'hal') return <Wordmark bg="#003B71" text="HAL" size={20} sub="AERONAUTICS" />;
  if (kind === 'muthoot') return <Wordmark bg="#E2231A" text="Muthoot" size={10} sub="FINANCE" />;
  if (kind === 'bob') return <Wordmark bg="#F58025" text="BoB" size={20} sub="BARODA" subColor="#003B71" />;
  if (kind === 'pnb') return <Wordmark bg="#9F1D3A" text="PNB" size={22} sub="PUNJAB NB" />;
  if (kind === 'canbk') return <Wordmark bg="#FFD200" fg="#003B71" text="Canara" size={11} accent accentColor="#003B71" />;
  if (kind === 'yesbank') return <Wordmark bg="#00518B" text="YES" size={20} sub="BANK" />;
  if (kind === 'idfc') return <Wordmark bg="#7C1D6F" text="IDFC" size={14} sub="FIRST" />;
  if (kind === 'hdfclife') return <Wordmark bg="#004B8D" text="HDFC" size={12} sub="LIFE" subColor="#ED1C24" />;
  if (kind === 'sbilife') return <Wordmark bg="#1B75BB" text="SBI" size={20} sub="LIFE" />;
  if (kind === 'shop') return <Wordmark bg="#96BF48" text="shop" size={15} sub="SHOPIFY" />;
  if (kind === 'sq') return <Wordmark bg="#000000" text="Block" size={14} accent accentColor="#FFFFFF" />;
  if (kind === 'abnb') return <Wordmark bg="#FF5A5F" text="airbnb" size={12} accent accentColor="#FFFFFF" />;
  if (kind === 'dash') return <Wordmark bg="#FF3008" text="DoorDash" size={9} accent accentColor="#FFFFFF" />;
  if (kind === 'rblx') return <Wordmark bg="#E2231A" text="Roblox" size={12} accent accentColor="#FFFFFF" />;
  if (kind === 'zm') return <Wordmark bg="#2D8CFF" text="zoom" size={15} accent accentColor="#FFFFFF" />;
  if (kind === 'ddog') return <Wordmark bg="#632CA6" text="Datadog" size={10} accent accentColor="#FFFFFF" />;
  if (kind === 'roku') return <Wordmark bg="#662D91" text="Roku" size={15} accent accentColor="#FFFFFF" />;
  if (kind === 'snap') return <Wordmark bg="#FFFC00" fg="#000000" text="Snap" size={15} />;
  if (kind === 'pins') return <Wordmark bg="#E60023" text="Pinterest" size={9} accent accentColor="#FFFFFF" />;
  if (kind === 'lyft') return <Wordmark bg="#FF00BF" text="lyft" size={18} accent accentColor="#FFFFFF" />;
  if (kind === 'net') return <Wordmark bg="#F38020" text="Cloudflare" size={9} />;
  if (kind === 'crwd') return <Wordmark bg="#E2231A" text="CrowdStrike" size={8} />;
  if (kind === 'mdb') return <Wordmark bg="#00684A" text="Mongo" size={12} sub="DB" />;


  if (kind === 'gold' || kind === 'silver' || kind === 'palladium' || kind === 'platinum') {
    const src =
      kind === 'gold' ? metalGoldImg :
      kind === 'silver' ? metalSilverImg :
      kind === 'palladium' ? metalPalladiumImg :
      metalPlatinumImg;
    return (
      <img
        src={src}
        alt={kind}
        loading="lazy"
        decoding="async"
        draggable={false}
        className="h-full w-full object-cover"
      />
    );
  }

  return null;
}


interface Props {
  symbol: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export default memo(function StockLogo({ symbol, name, size = 'md', className = '' }: Props) {
  const sym = cleanSymbol(symbol);
  const domain = getDomain(symbol);
  const builtInLogo = getBuiltInLogo(symbol);
  const fallbackGradient = pickGradient(sym + (name || ''));
  const fallbackInitials = getInitials(symbol, name);

  // Prioritized sources: Storage-hosted image only. External favicon hosts are
  // intentionally excluded because Android WebViews frequently block them.
  const sources = useMemo(() => {
    return [...new Set([...storageUrlsFor(sym), ...legacyStorageUrlsFor(sym)])];
  }, [sym]);

  const cached = resolved[sym];
  const cachedIsFallback = cached === '__fallback__';
  const cachedIndex = cached && !cachedIsFallback ? sources.indexOf(cached) : -1;
  const hasResolvedUrl = cachedIndex >= 0;

  const [stage, setStage] = useState<number>(
    cachedIsFallback ? sources.length : (hasResolvedUrl ? cachedIndex : 0)
  );
  // If we already know the URL works, start fully loaded — no skeleton, no fade.
  const [loaded, setLoaded] = useState(hasResolvedUrl);
  const [reloadKey, setReloadKey] = useState(0);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  // Pin the resolved image in module memory so the WebView keeps the decoded
  // bitmap alive across route changes — eliminates re-fetch / re-decode flicker.
  useEffect(() => {
    if (hasResolvedUrl) pinImageInMemory(sources[cachedIndex]);
  }, [hasResolvedUrl, cachedIndex, sources]);

  // Listen for server-seed completion events from other instances
  useEffect(() => {
    const onSeeded = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.sym === sym) {
        setStage(0);
        setLoaded(false);
        setReloadKey(k => k + 1);
      }
    };
    window.addEventListener('stock-logo-seeded', onSeeded);
    return () => window.removeEventListener('stock-logo-seeded', onSeeded);
  }, [sym]);

  // If we previously cached as fallback, kick off a server seed once.
  useEffect(() => {
    if (cachedIsFallback && (domain || name)) {
      requestServerSeed(sym, domain, name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- size tokens -----------------------------------------------------
  const sizeMap = {
    sm: { box: 'w-8 h-8', text: 'text-[10px]', px: 32 },
    md: { box: 'w-10 h-10', text: 'text-[11px]', px: 40 },
    lg: { box: 'w-12 h-12', text: 'text-[13px]', px: 48 },
    xl: { box: 'w-16 h-16', text: 'text-[16px]', px: 64 },
  }[size];

  const containerBase =
    `${sizeMap.box} rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden ` +
    `transition-transform duration-200 ease-out group-hover:scale-[1.04] ${className}`;

  // ---- Top-priority built-ins: only V/VISA + the 50 newly-added wordmarks.
  // Older built-ins (sbi, tsla, apple, nvda, msft, ...) stay in the FALLBACK
  // slot below so their real fetched image logos win when available.
  const TOP_PRIORITY_BUILTINS = new Set<BuiltInLogoKind>([
    'mahindra', 'meta', 'visa',
    'aal','dal','ual','luv','ba','jpm','bac','wfc','gs','ms','axp','mastercard',
    'pypl','coin','hood','sofi','pltr','snow','crm','adbe','orcl','csco','ibm',
    'intc','amd','qcom','avgo','ko','pep','wmt','cost','tgt','hd','nke','sbux',
    'mcd','dis','spot','uber','jnj','pfe','lly','unh','cvs','baba','tsm',
    'paytm','irctc','lici','nykaa',
    // batch 2
    'ge','ford','gm','att','vz','tmus','cmcsa','xom','cvx','cop','oxy',
    'blk','schw','citi','usb','pnc','brkb','cat','deere','hon','rtx','lmt','noc','mmm',
    'dg','dltr','kr','mdlz','mo','pm','cl','el',
    'abt','mrk','bmy','amgn','gild','dhr','tmo','abbv','amt','pld',
    'btc','eth','bnb','sol','doge','xrp','ada','matic',
    // batch 3
    'ultracem','britannia','hero','eicher','tvs','motherson','indusind','indigo','irfc','jiofin',
    'suzlon','dixon','adanigreen','adaniports','adanipower','gail','ioc','bpcl','hpcl','dabur',
    'marico','godrejcp','pidilite','havells','siemens','bhel','bel','hal','muthoot','bob',
    'pnb','canbk','yesbank','idfc','hdfclife','sbilife',
    'shop','sq','abnb','dash','rblx','zm','ddog','roku','snap','pins','lyft','net','crwd','mdb',
    // Tata group wordmarks
    'tatasteel','tatainvest',
    // Brands whose favicon/storage logos resolve to blank white tiles
    'asianpaint',

    // Precious metals — always use the bundled premium artwork, never storage favicons
    'gold','silver','palladium','platinum',
  ]);
  if (builtInLogo && TOP_PRIORITY_BUILTINS.has(builtInLogo)) {
    return (
      <div
        className={`${containerBase} bg-background ring-1 ring-white/10 shadow-[0_2px_10px_rgba(0,0,0,0.25)]`}
        aria-label={name || symbol}
      >
        <BuiltInLogoMark kind={builtInLogo} />
      </div>
    );
  }



  // ---- Image attempt ---------------------------------------------------
  if (stage < sources.length) {
    const src = sources[stage];
    const renderPx = sizeMap.px * 3; // 3x for retina sharpness
    const isLastStage = stage === sources.length - 1;
    // If this exact URL was resolved before, render instantly — no skeleton, no fade.
    const isKnownGood = hasResolvedUrl && src === cached;
    const showImage = loaded || isKnownGood;

    return (
      <div
        className={`${containerBase} relative overflow-hidden font-sans font-bold ${sizeMap.text} ring-1 ring-white/10 shadow-[0_2px_10px_rgba(0,0,0,0.25)]`}
        style={{
          background: showImage ? '#ffffff' : `linear-gradient(135deg, ${fallbackGradient.from} 0%, ${fallbackGradient.to} 100%)`,
          color: fallbackGradient.text,
        }}
      >
        {!showImage && (
          <span className="absolute inset-0 flex items-center justify-center drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)]">
            {fallbackInitials}
          </span>
        )}
        <img
          key={`${src}-${reloadKey}`}
          src={src}
          alt={name || symbol}
          width={renderPx}
          height={renderPx}
          loading="eager"
          decoding={isKnownGood ? 'sync' : 'async'}
          fetchPriority={isKnownGood ? 'high' : 'auto'}
          draggable={false}
          className={`relative w-full h-full object-contain p-[2px] ${isKnownGood ? '' : 'transition-opacity duration-150'} ${showImage ? 'opacity-100' : 'opacity-0'}`}
          onLoad={(e) => {
            const img = e.currentTarget;
            // Reject tiny favicons (<24px) — Google sometimes returns 16x16
            if (img.naturalWidth > 0 && img.naturalWidth < 24 && !isLastStage) {
              setLoaded(false);
              setStage(s => s + 1);
              return;
            }
            if (!mounted.current) return;
            setLoaded(true);
            resolved[sym] = src;
            pinImageInMemory(src);
            persist();
          }}
          onError={() => {
            if (!mounted.current) return;
            const next = stage + 1;
            setStage(next);
            if (next >= sources.length) {
              resolved[sym] = '__fallback__';
              persist();
              if (domain || name) requestServerSeed(sym, domain, name);
            }
          }}
        />
      </div>
    );
  }

  // ---- Beautiful generated fallback -----------------------------------
  if (builtInLogo) {
    return (
      <div
        className={`${containerBase} bg-background ring-1 ring-white/10 shadow-[0_2px_10px_rgba(0,0,0,0.25)]`}
        aria-label={name || symbol}
      >
        <BuiltInLogoMark kind={builtInLogo} />
      </div>
    );
  }

  const g = pickGradient(sym + (name || ''));
  const initials = getInitials(symbol, name);

  return (
    <div
      className={`${containerBase} font-sans font-bold ${sizeMap.text} ring-1 ring-white/10 shadow-[0_2px_10px_rgba(0,0,0,0.25)]`}
      style={{
        background: `linear-gradient(135deg, ${g.from} 0%, ${g.to} 100%)`,
        color: g.text,
        letterSpacing: '-0.02em',
      }}
      aria-label={name || symbol}
    >
      <span className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)]">{initials}</span>
    </div>
  );
});
