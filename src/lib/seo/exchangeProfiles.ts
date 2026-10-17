// Hand-written reference content for each exchange landing page. Facts here
// are limited to publicly documented, stable market structure — session
// times, settlement convention, regulator, order types and holiday
// behaviour. No traded volumes, listing counts or rankings are quoted,
// because those change and would be inaccurate the moment they were written.

export interface ExchangeDetail {
  summary: string;
  structure: string;
  sessions: { label: string; detail: string }[];
  settlement: string;
  orderTypes: { term: string; meaning: string }[];
  considerations: string;
  research: string;
  faqs: { q: string; a: string }[];
}

export const EXCHANGE_DETAILS: Record<string, ExchangeDetail> = {
  nasdaq: {
    summary:
      "A US electronic securities market operating a dealer-based, fully screen-traded model, widely associated with technology and growth listings.",
    structure:
      "NASDAQ has no physical trading floor. Orders are matched electronically, and multiple registered market makers may quote the same security, competing on price. That structure means liquidity in a given stock comes from several quoting participants rather than a single designated specialist, and quotes update continuously through the session. Listings are grouped into market tiers with different financial and governance requirements, so two NASDAQ-listed companies are not necessarily held to the same standards.",
    sessions: [
      { label: "Pre-market", detail: "Trading is possible before the regular session, typically from 04:00 ET, with thinner liquidity and wider spreads." },
      { label: "Regular session", detail: "09:30–16:00 Eastern Time, Monday to Friday, excluding US market holidays." },
      { label: "After-hours", detail: "Extends past the close, commonly to 20:00 ET; earnings released after the bell often trade here first." },
    ],
    settlement:
      "US equities settle on a T+1 basis, meaning the transfer of shares and cash completes one business day after the trade. Regulation is by the US Securities and Exchange Commission, with FINRA overseeing broker conduct.",
    orderTypes: [
      { term: "Market order", meaning: "Executes immediately at the best available price, with no control over the price achieved." },
      { term: "Limit order", meaning: "Executes only at your specified price or better, and may not execute at all." },
      { term: "Stop order", meaning: "Becomes a market order once a trigger price trades, commonly used to cap a loss." },
      { term: "Opening and closing auctions", meaning: "Concentrated price-forming events at the start and end of the session, when a large share of daily volume prints." },
    ],
    considerations:
      "Extended-hours trading carries materially wider spreads and less depth, so a price seen before the open may not be reachable in size. Trading halts can be triggered for volatility or pending news. Indian residents investing in US-listed securities do so under the Liberalised Remittance Scheme and should understand the currency exposure and the tax treatment in their own jurisdiction — Algo Insight does not provide tax advice.",
    research:
      "Algo Insight covers NASDAQ-listed companies with live quotes, day and 52-week ranges, market capitalisation, valuation statistics where available, and an observational AI Insight. Because after-hours prices are not part of the regular session, treat a large pre-open move as provisional until the opening auction has printed.",
    faqs: [
      { q: "Is NASDAQ only for technology companies?", a: "No. Technology names are prominent and heavily weighted in its best-known indices, but companies from healthcare, consumer, financial and industrial sectors are also listed there." },
      { q: "What does T+1 settlement mean for a US trade?", a: "The exchange of shares and money completes one business day after the trade date. The trade itself is executed immediately; only the final transfer is deferred." },
      { q: "Can I trade NASDAQ stocks outside 09:30–16:00 ET?", a: "Many brokers offer pre-market and after-hours access, but liquidity is thinner and spreads wider, so execution quality is usually worse than during the regular session." },
    ],
  },

  nyse: {
    summary:
      "The largest US listing venue by market value of listed companies, operating a hybrid model that combines electronic matching with a designated market maker on the floor.",
    structure:
      "The New York Stock Exchange runs an auction market. Each listed security has a designated market maker responsible for maintaining an orderly two-sided market, particularly at the open and close and during unusual volatility, alongside the electronic order book that handles the bulk of continuous trading. This hybrid arrangement is the main structural difference from a purely electronic venue, and it is most visible in the opening and closing auctions.",
    sessions: [
      { label: "Pre-market", detail: "Electronic trading before the bell, with reduced depth and wider spreads." },
      { label: "Regular session", detail: "09:30–16:00 Eastern Time, Monday to Friday, excluding US market holidays." },
      { label: "Closing auction", detail: "A single price-forming event at 16:00 ET that concentrates significant volume, widely used by index funds." },
    ],
    settlement:
      "Trades settle on a T+1 cycle. Oversight sits with the US Securities and Exchange Commission, with FINRA supervising broker-dealer conduct.",
    orderTypes: [
      { term: "Market-on-close (MOC)", meaning: "Order that participates in the closing auction and executes at the official closing price." },
      { term: "Limit-on-open", meaning: "Order that participates in the opening auction only at a price you accept." },
      { term: "Stop-limit", meaning: "Once triggered, becomes a limit order rather than a market order, protecting against poor fills in fast markets." },
      { term: "Circuit breaker", meaning: "Market-wide pause triggered by defined index declines, designed to halt disorderly trading." },
    ],
    considerations:
      "The closing auction can move a price meaningfully in the final minutes, particularly around index rebalancing dates, so the last trade of the day is not always representative of where the stock traded through the session. Dual-listed companies may trade elsewhere at the same time, and prices can differ across venues. Currency movement is an additional factor for Indian investors holding US-listed shares.",
    research:
      "NYSE-listed companies on Algo Insight carry live prices, ranges, capitalisation and available valuation statistics with an observational AI Insight, plus paper trading so you can practise on them without funding a US brokerage account.",
    faqs: [
      { q: "What does a designated market maker actually do?", a: "It is obliged to quote both sides of the market in its assigned securities and to help form an orderly opening and closing price, stepping in when order flow is one-sided." },
      { q: "Why does volume spike in the last minute of US trading?", a: "The closing auction sets the official closing price, and index-tracking funds must transact at that price to match their benchmarks, so a large share of daily volume is deliberately concentrated there." },
      { q: "Are NYSE and NASDAQ prices for the same company different?", a: "A company is listed on one venue but may trade across several. Small price differences between venues can exist momentarily, which is why the consolidated best bid and offer is used as the reference." },
    ],
  },

  nse: {
    summary:
      "India's fully electronic, order-driven equity exchange, home to the NIFTY index family and the country's principal equity derivatives market.",
    structure:
      "The National Stock Exchange matches orders electronically on price-time priority: there are no market makers in cash equities, so the visible order book is the market. It operates cash equities, equity derivatives, currency and debt segments. Settlement is guaranteed through a clearing corporation, which stands between buyer and seller so neither carries the other's default risk. Index derivatives on the NIFTY family are among the exchange's most actively traded contracts.",
    sessions: [
      { label: "Pre-open", detail: "09:00–09:15 IST, an order-collection and price-discovery window that sets opening prices via a call auction." },
      { label: "Regular session", detail: "09:15–15:30 IST, Monday to Friday, excluding Indian market holidays." },
      { label: "Closing price window", detail: "The official close is a volume-weighted average of the final half hour, not simply the last trade." },
      { label: "Post-close", detail: "15:40–16:00 IST, when orders may be placed at the official closing price." },
    ],
    settlement:
      "Indian equities settle on a T+1 basis. Shares are held in dematerialised form with a depository, and the market is regulated by the Securities and Exchange Board of India (SEBI).",
    orderTypes: [
      { term: "Limit and market order", meaning: "Price-capped versus immediate execution, the two basic order types on the book." },
      { term: "Stop-loss (SL / SL-M)", meaning: "Triggered order used to cap a loss; SL-M becomes a market order once the trigger price is reached." },
      { term: "Circuit limit", meaning: "Per-security daily price band beyond which the stock cannot trade, in addition to market-wide index circuit breakers." },
      { term: "Auction / T+1 delivery", meaning: "Mechanism that resolves failed delivery of shares in the settlement cycle." },
    ],
    considerations:
      "Per-security circuit limits mean a stock can lock at a band with no further trading that day, which is important to understand before assuming a position can be exited at any time. Liquidity thins considerably outside the large-cap universe, so the same chart pattern in a small-cap carries more slippage. Securities under surveillance measures may face additional margin or trade-to-trade restrictions.",
    research:
      "Algo Insight covers NSE-listed companies with live rupee quotes, day and 52-week ranges, market capitalisation, sector context and an observational AI Insight, alongside NIFTY index pages. Every Algo Insight account also includes virtual capital, so NSE names can be practised in the simulator before any real order is placed with a broker.",
    faqs: [
      { q: "What is the pre-open session for?", a: "It collects orders between 09:00 and 09:15 IST and discovers a single opening price through a call auction, which reduces the disorderly price swings that can occur if a market simply opens into overnight news." },
      { q: "How is the official closing price calculated on the NSE?", a: "It is the volume-weighted average price of trades in the last half hour of the session, rather than the final traded price, which makes it harder to influence with a single small trade." },
      { q: "What happens when a stock hits its circuit limit?", a: "Trading in that security stops at the band for the day or until the band is revised, so orders beyond that price cannot execute. This is a genuine liquidity risk, not a temporary display issue." },
    ],
  },

  bse: {
    summary:
      "Asia's oldest stock exchange, publisher of the SENSEX, and an electronic order-driven market covering equities, derivatives, mutual funds and SME listings.",
    structure:
      "The Bombay Stock Exchange trades electronically on price-time priority through its BOLT platform, with clearing guaranteed centrally. Alongside its main board it runs a dedicated SME platform with lighter listing requirements, and a mutual fund distribution platform. Many larger Indian companies are listed on both the BSE and the NSE, so prices for the same share exist on two venues at once and normally stay closely aligned through arbitrage.",
    sessions: [
      { label: "Pre-open", detail: "09:00–09:15 IST call auction for opening price discovery." },
      { label: "Regular session", detail: "09:15–15:30 IST, Monday to Friday, excluding Indian market holidays." },
      { label: "Post-close", detail: "15:40–16:00 IST for orders at the official closing price." },
    ],
    settlement:
      "Settlement follows the Indian T+1 cycle with dematerialised delivery through a depository, under SEBI regulation.",
    orderTypes: [
      { term: "Limit / market order", meaning: "The two core order types; limit controls price, market prioritises execution." },
      { term: "Trade-to-trade (T group)", meaning: "Segment where intraday netting is not allowed and every trade must be settled by delivery." },
      { term: "Periodic call auction", meaning: "Mechanism used for illiquid securities, where trading happens in scheduled auctions rather than continuously." },
      { term: "SME platform", meaning: "Separate segment for smaller companies, with different lot sizes and disclosure requirements." },
    ],
    considerations:
      "Liquidity for a dual-listed share is often deeper on one venue than the other, and thin books on the smaller venue can produce wider spreads. Securities moved to trade-to-trade or periodic call auction cannot be traded intraday in the usual way. SME-platform companies are smaller, less liquid and less researched, which materially raises both price and information risk.",
    research:
      "Algo Insight tracks major BSE-listed companies and publishes a SENSEX index page, with live rupee pricing, ranges, capitalisation and an observational AI Insight on each asset page. The chart tools and paper-trading simulator work identically across BSE and NSE coverage.",
    faqs: [
      { q: "What is the difference between the SENSEX and the NIFTY 50?", a: "They are separate indices published by different exchanges, built from different constituent sets and weightings — the SENSEX by the BSE, the NIFTY 50 by the NSE. Both track large Indian companies, so they usually move similarly." },
      { q: "Why is the same company listed on both the BSE and the NSE?", a: "Dual listing broadens access to investors and liquidity. Arbitrage between the two venues normally keeps the prices close, though depth can differ substantially." },
      { q: "What does trade-to-trade mean?", a: "The security must be settled by actual delivery, so intraday buying and selling to square off is not permitted. It is typically applied to reduce speculation in specific securities." },
    ],
  },
};

export function exchangeDetail(slug: string): ExchangeDetail | null {
  return EXCHANGE_DETAILS[slug] ?? null;
}
