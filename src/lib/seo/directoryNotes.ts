// Extra hand-written context shown on the first page of each directory.
// Each directory gets its own sections — no paragraph is reused between
// directories, and nothing here is advisory.

export interface DirectoryNote {
  heading: string;
  body: string;
}

export const DIRECTORY_NOTES: Record<string, DirectoryNote[]> = {
  "stocks-india": [
    {
      heading: "How Indian stock pages are organised",
      body:
        "Every NSE page uses the exchange's own ticker with the .NS suffix behind the scenes, so quotes, ranges and market capitalisation are read in rupees rather than converted. Each page opens with the live quote and day change, then the day and 52-week ranges, capitalisation and available valuation statistics, followed by sector drivers, exchange mechanics and an observational AI Insight.",
    },
    {
      heading: "Reading an Indian stock in context",
      body:
        "A single Indian large-cap rarely moves for reasons unique to itself. Index membership matters: NIFTY 50 and SENSEX constituents absorb passive fund flows on rebalancing dates, and sector-wide policy news repriced whole groups at once. Reading a stock alongside its sector page and the relevant index page usually explains more of a session's move than the stock chart alone.",
    },
  ],
  "stocks-us": [
    {
      heading: "What each US stock page covers",
      body:
        "US pages carry the live quote, day change, day and 52-week ranges, market capitalisation and, where the data provider supplies them, the price-to-earnings ratio and dividend yield. Currency display follows your account region, so an Indian account can read a US stock in rupees at live mid-market rates without leaving the page.",
    },
    {
      heading: "Session timing matters when reading these pages",
      body:
        "US regular trading runs 09:30–16:00 Eastern Time — evening in India — with pre-market and after-hours sessions either side. Earnings are frequently released after the close, so a large move visible outside regular hours is formed on thin liquidity and can look very different once the opening auction prints the next day.",
    },
  ],
  crypto: [
    {
      heading: "How crypto pages differ from equity pages",
      body:
        "There is no exchange session, no settlement cycle and no market holiday: pricing is continuous, so a chart never gaps at an open the way an equity chart does. There are also no earnings, dividends or balance sheet to reference, so the statistics shown are limited to price, ranges, volume and market capitalisation. Weekend liquidity is thinner than weekday liquidity even though trading never stops.",
    },
    {
      heading: "Volatility and regulatory status",
      body:
        "Realised volatility in cryptocurrencies is materially higher than in most listed equities, and drawdowns of a size that would be extraordinary in a large-cap stock are ordinary here. Regulatory treatment differs by country and continues to change; in India, gains on virtual digital assets carry their own tax treatment. Algo Insight does not provide tax advice and does not custody, exchange or transfer any cryptocurrency.",
    },
    {
      heading: "What drives prices on these pages",
      body:
        "Supply schedules such as fixed issuance or halving events, on-chain usage, exchange liquidity, funding rates in perpetual futures markets, and broad risk appetite all feed into price. Because there is no cash flow to anchor a valuation, sentiment plays a larger role than it does in equities — which is exactly why these pages stay observational and never state a target.",
    },
  ],
  etf: [
    {
      heading: "What an ETF page can and cannot tell you",
      body:
        "The page shows the fund's traded price and ranges, which is the price of the ETF unit — not the net asset value of the basket it holds. The two normally track each other closely because authorised participants arbitrage differences, but they can diverge in stressed markets or when underlying markets are closed while the fund still trades.",
    },
    {
      heading: "Details to check in the fund's own documents",
      body:
        "Expense ratio, index methodology, replication method, distribution policy and full holdings live in the fund's prospectus and factsheet. Two ETFs with similar names can track different indices with different weighting rules, so the document — not the ticker — is what defines what you would own.",
    },
    {
      heading: "Terms worth knowing",
      body:
        "Tracking difference is the gap between the fund's return and its index's return. Premium or discount is the gap between the traded price and net asset value. Creation and redemption is the mechanism by which large participants exchange baskets of securities for fund units, and it is what keeps price and value aligned.",
    },
  ],
  indices: [
    {
      heading: "What an index level actually represents",
      body:
        "An index is a calculated number, not a tradable security. Its level reflects the weighted movement of its constituents against a base value set at launch, so the number itself has no unit of currency in any meaningful sense. Exposure to an index is taken indirectly, through index funds, ETFs or derivatives, each of which carries its own costs and risks.",
    },
    {
      heading: "How construction changes behaviour",
      body:
        "Most widely followed indices are weighted by free-float market capitalisation, meaning the largest companies by tradable value dominate the level. That concentration is why an index can rise while most of its constituents fall. Some indices are weighted by price instead, which gives higher-priced shares more influence regardless of company size. Rebalancing dates, when constituents or weights change, concentrate passive fund trading.",
    },
    {
      heading: "Using index pages alongside stock pages",
      body:
        "Comparing a stock against the index it belongs to separates market-wide movement from company-specific movement. If a stock falls two percent on a day its index fell two percent, very little of that move is about the company. This is the single most useful habit these pages support.",
    },
  ],
  sectors: [
    {
      heading: "Why sector classification is imperfect",
      body:
        "Sector labels are conventions applied by index and data providers, and they group businesses that sometimes have very little in common. A payments company may sit under technology or financials depending on the provider, and a large conglomerate may be classified by its biggest revenue line while behaving like several sectors at once. Treat the label as a starting point, then read what the company actually sells.",
    },
    {
      heading: "What sector rotation means",
      body:
        "Capital moves between sectors as conditions change: rate expectations, commodity prices, currency moves and the stage of the economic cycle all favour some sectors over others. This is descriptive, not predictive — knowing that defensive sectors have historically held up better in slowdowns says nothing about what any particular sector will do next.",
    },
    {
      heading: "Cyclical, defensive and rate-sensitive groups",
      body:
        "Cyclical sectors such as industrials, materials and automotive depend on investment and discretionary spending. Defensive sectors such as consumer staples, utilities and healthcare see steadier demand through downturns. Rate-sensitive groups such as financials, real estate and utilities react directly to interest-rate expectations, though not always in the same direction as one another.",
    },
  ],
  exchanges: [
    {
      heading: "Why exchange mechanics affect your results",
      body:
        "Session times decide when your order can execute, settlement decides when the shares and cash actually move, and price bands or circuit limits decide whether a position can be exited at all on a violent day. Two identical strategies can produce different outcomes purely because of the venue they run on.",
    },
    {
      heading: "Order-driven versus quote-driven markets",
      body:
        "In an order-driven market such as the NSE or BSE, the visible order book is the market and orders match on price-time priority. In a quote-driven or hybrid market, registered market makers or a designated market maker also quote continuously and are obliged to provide liquidity in defined circumstances. The difference is most visible at the open and close and during unusual volatility.",
    },
    {
      heading: "Holidays, auctions and the official close",
      body:
        "Exchanges publish holiday calendars in advance, and Indian markets occasionally run special sessions outside them. The official closing price is not always the last trade: Indian exchanges use a volume-weighted average of the final half hour, while US venues form a closing price in an auction. This matters whenever a rule or report refers to a closing price.",
    },
  ],
  indicators: [
    {
      heading: "What an indicator is and is not",
      body:
        "Every indicator on this list is a transformation of price, volume or both. It contains no information that was not already in the data — it reorganises that data so a pattern becomes easier to see. That means indicators cannot lead price; they describe what has already happened, in a smoothed or normalised form.",
    },
    {
      heading: "Lagging, leading and the settings question",
      body:
        "Trend indicators such as moving averages are lagging by construction, because averaging requires past data. Oscillators such as RSI are bounded and often described as leading, but they simply measure recent momentum relative to a window. Changing a setting changes the output: a 9-period average and a 200-period average of the same series will disagree constantly, and neither is more correct than the other.",
    },
    {
      heading: "Where indicators mislead",
      body:
        "Oscillators generate repeated overbought readings in a strong trend, and moving-average crossovers whipsaw in ranging markets. Testing more indicators until one appears to confirm a view is a well-known way to fool yourself. On Algo Insight each indicator can be plotted on its own scale so oscillators do not distort the price axis, and the backtester lets you check a rule against past data instead of relying on impressions.",
    },
  ],
  strategies: [
    {
      heading: "How to read these strategy guides",
      body:
        "Each guide states the rules a setup uses — entry condition, the data it needs and the market conditions it assumes — so that it can be tested rather than believed. They are educational descriptions of well-known approaches, not recommendations, and they deliberately avoid position sizing or targets, because those depend on circumstances Algo Insight knows nothing about.",
    },
    {
      heading: "What backtesting can and cannot prove",
      body:
        "A backtest shows how a fixed rule would have behaved on historical data. It cannot account for slippage on illiquid instruments, spread widening in fast markets, brokerage and taxes, or the fact that you may not follow the rule after several losses. Testing repeatedly until a set of parameters looks good — curve fitting — produces results that rarely survive on new data.",
    },
    {
      heading: "Concepts used across the guides",
      body:
        "Drawdown is the fall from a previous equity peak, and it is usually the constraint that ends a strategy in practice. Win rate is meaningless without average win versus average loss. Look-ahead bias is accidentally using information that was not available at the time. Regime change is the reason a strategy that worked for years can stop working without any error in its rules.",
    },
  ],
};

export function directoryNotes(slug: string): DirectoryNote[] {
  return DIRECTORY_NOTES[slug] ?? [];
}
