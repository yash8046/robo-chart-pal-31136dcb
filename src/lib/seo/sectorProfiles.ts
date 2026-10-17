// Factual, hand-written reference content for each sector landing page.
// One entry per slug in SECTORS. Nothing here is generated or repeated
// between sectors, and nothing here is advisory: the copy describes what
// the sector contains, what moves it, the vocabulary used around it and
// the risks a reader should understand. No statistics are quoted, because
// any fixed number would go stale.

export interface SectorProfile {
  /** One-sentence definition used in the meta description and intro. */
  summary: string;
  /** What kinds of businesses sit inside the sector. */
  composition: string;
  /** The forces that actually move prices in this sector. */
  drivers: string;
  /** Metrics and vocabulary specific to this sector. */
  terminology: { term: string; meaning: string }[];
  /** Honest risk and cyclicality notes. */
  risks: string;
  /** Which Algo Insight tools are genuinely useful for this sector. */
  research: string;
  faqs: { q: string; a: string }[];
}

export const SECTOR_PROFILES: Record<string, SectorProfile> = {
  technology: {
    summary:
      "Companies that build software, semiconductors, hardware and IT services, where revenue growth and product cycles matter more than physical assets.",
    composition:
      "The technology sector spans several very different business models under one label. Software companies sell licences or subscriptions and carry high gross margins with low incremental cost per customer. Semiconductor companies design or fabricate chips and carry heavy capital expenditure and long production lead times. IT services firms — a large share of the Indian listed technology universe — sell people-hours on multi-year contracts, so their economics track headcount, utilisation and currency rather than product launches. Treating these as one group hides the fact that they respond to different news.",
    drivers:
      "Enterprise and consumer spending cycles set the direction. Semiconductors move with inventory cycles: orders build up, customers over-order, then destock, which is why chip names often fall while end demand still looks healthy. Software is sensitive to interest rates, because a large part of its valuation sits in cash flows expected years ahead and higher discount rates reduce that value today. Indian IT services additionally move with the rupee-dollar rate and with client budgets in North America and Europe, since most revenue is billed in foreign currency.",
    terminology: [
      { term: "ARR / recurring revenue", meaning: "Annualised value of subscription contracts — used to judge software growth rather than one-off licence sales." },
      { term: "Book-to-bill", meaning: "Orders received divided by orders shipped; above one suggests a growing backlog in semiconductor and hardware supply chains." },
      { term: "Utilisation rate", meaning: "Share of billable employee time actually charged to clients — a core profitability lever for IT services." },
      { term: "Capex intensity", meaning: "Capital spending relative to revenue; fabrication plants make chipmakers far more capital-intensive than software firms." },
    ],
    risks:
      "Technology carries concentration risk in two directions: a handful of very large companies dominate index weight, and many smaller firms depend on a few customers. Valuations are usually set on expected growth, so a modest guidance cut can produce an outsized price fall. Product obsolescence, export controls on advanced chips, and platform dependency — where a company's revenue relies on another company's app store or cloud — are structural risks with no chart signal.",
    research:
      "On Algo Insight each technology stock page shows the live quote, the day and 52-week ranges, market capitalisation and, where available, the price-to-earnings ratio, alongside an observational AI Insight. Because these names are often high-beta, the volatility and range-position sections of an asset page are more informative here than a single day's move.",
    faqs: [
      { q: "Why do technology stocks fall when interest rates rise?", a: "Much of the value assigned to a fast-growing technology company comes from profits expected several years out. When rates rise, those distant profits are discounted more heavily, so the present value — and typically the share price — falls, even if current trading is unchanged." },
      { q: "Are Indian IT services stocks the same kind of business as US software companies?", a: "No. Indian IT services firms mainly sell contracted engineering and support work, so revenue scales with people and utilisation. US software companies typically sell subscriptions that scale with far less incremental cost. They react to different news and belong in the same sector only by convention." },
      { q: "What is the semiconductor cycle?", a: "A repeating pattern of shortage and glut. Long fabrication lead times mean supply arrives well after demand signals, so customers over-order in shortages and then stop ordering to clear inventory, producing sharp swings in chipmakers' revenue." },
    ],
  },

  financials: {
    summary:
      "Banks, insurers, non-bank lenders, exchanges and asset managers — businesses whose product is capital, risk transfer or market infrastructure.",
    composition:
      "Financials cover lenders that earn a spread between what they pay for deposits and what they charge borrowers, insurers that collect premiums and invest the float until claims arrive, non-bank finance companies that fund loans from the wholesale market rather than deposits, and fee-based businesses such as exchanges, brokers, custodians and asset managers whose revenue tracks market activity rather than credit risk.",
    drivers:
      "The interest-rate cycle is the dominant force. Rising rates usually widen lending margins first and raise funding costs later, while falling rates compress margins. Credit quality is the second driver: provisions for bad loans hit profit directly, and the market reprices a lender the moment asset quality is questioned. Regulatory capital rules, loan-growth data and central-bank policy statements move the whole group at once, which is why financials frequently trade as a bloc.",
    terminology: [
      { term: "Net interest margin (NIM)", meaning: "Interest earned minus interest paid, as a share of lending assets — the core profitability measure for a bank." },
      { term: "Non-performing asset (NPA)", meaning: "A loan where repayment has stopped for a defined period; rising NPAs force provisions and reduce reported profit." },
      { term: "CASA ratio", meaning: "Share of deposits held in current and savings accounts; cheap, sticky funding that supports margins." },
      { term: "Combined ratio", meaning: "For insurers, claims plus expenses divided by premiums; above 100% means the underwriting itself lost money." },
      { term: "Cost of funds", meaning: "The average rate a lender pays for the money it lends on — critical for non-bank lenders without deposits." },
    ],
    risks:
      "Financial firms are leveraged by design, so small changes in asset quality move equity value sharply. Loan losses appear late in a downturn, after the economic news has already turned. Confidence matters more here than in any other sector: a funding scare can become a solvency problem quickly for lenders that rely on short-term wholesale borrowing. Regulation can change payout ratios and capital requirements with little notice.",
    research:
      "Financial-sector pages on Algo Insight show live prices, ranges and market capitalisation with sector context, and the banking sub-sector has its own page. Because the group tends to move together on policy news, comparing a single bank against its index — for example against the NIFTY Bank index page — usually explains more than the stock chart alone.",
    faqs: [
      { q: "Why do bank shares react to central-bank announcements?", a: "Policy rates set both what a bank pays for funding and what it can charge borrowers. A change in expected rates changes expected lending margins across the whole sector at once, so prices adjust immediately rather than waiting for reported results." },
      { q: "What is the difference between a bank and an NBFC?", a: "A bank funds lending largely with customer deposits and is regulated accordingly. A non-banking financial company borrows from markets and other institutions instead, which usually means a higher cost of funds and more sensitivity to credit conditions." },
      { q: "Do financials belong to the value or growth side of the market?", a: "They are usually classified with value, because earnings depend on the rate and credit cycle rather than on rapid revenue growth. Classification is a description of past behaviour, not a forecast." },
    ],
  },

  healthcare: {
    summary:
      "Pharmaceutical manufacturers, generics producers, hospital operators, diagnostics chains, medical devices and contract research organisations.",
    composition:
      "Healthcare separates into research-driven innovators, whose value rests on patented molecules and clinical trial outcomes, and volume manufacturers — the generics and active-ingredient producers that make up much of India's listed pharmaceutical universe — whose value rests on cost, plant approvals and market share. Service businesses such as hospitals and diagnostics chains behave differently again, resembling consumer operations with occupancy, footfall and pricing as the levers.",
    drivers:
      "Regulatory decisions dominate. Drug approvals, plant inspections and import alerts from agencies such as the US Food and Drug Administration can revalue a manufacturer overnight. Patent expiries transfer revenue from innovators to generics producers on a known schedule. Government pricing policy, reimbursement rules and public-health procurement set the ceiling on what many products can earn. Underlying demand is comparatively stable, which is why the sector is usually described as defensive.",
    terminology: [
      { term: "ANDA", meaning: "Abbreviated New Drug Application — the filing a generics maker submits for approval to sell a copy of an approved drug in the United States." },
      { term: "Form 483 / import alert", meaning: "Regulatory observations after a plant inspection; severe findings can halt shipments from that facility." },
      { term: "Patent cliff", meaning: "The sharp revenue drop an innovator faces when exclusivity on a major drug ends and generics enter." },
      { term: "Pipeline", meaning: "Drug candidates in development, described by trial phase; the further along, the more value the market assigns." },
      { term: "Occupancy / ARPOB", meaning: "For hospitals, bed utilisation and average revenue per occupied bed — the two levers behind hospital margins." },
    ],
    risks:
      "Binary outcomes are common: a trial result or a single inspection can move a share price further than a year of trading. Litigation over patents and product liability is routine. Price controls compress margins in ways a company cannot offset by selling more. For investors, the defensive reputation of the sector applies to demand, not to individual share prices, which can be highly volatile.",
    research:
      "Healthcare pages on Algo Insight carry the live quote, ranges and available valuation statistics with an observational AI Insight. Because approvals and inspections arrive as discrete events, gaps and single-session moves are frequent here — the 52-week range section on each page gives useful context for how unusual a given move is.",
    faqs: [
      { q: "Why is healthcare called a defensive sector?", a: "Demand for medicines and treatment does not fall much when the economy weakens, so revenue tends to be steadier than in cyclical sectors. That says nothing about the volatility of individual share prices, which can be high." },
      { q: "Why do Indian pharmaceutical stocks react to US regulatory news?", a: "A large share of their revenue comes from exporting generics to the United States, so an approval accelerates revenue and an adverse plant inspection can stop shipments from that facility entirely." },
      { q: "What happens to a drug maker at patent expiry?", a: "Exclusivity ends, generics enter at much lower prices and the originator's revenue from that product usually falls steeply. Because expiry dates are public, markets normally price the event in gradually rather than on the day." },
    ],
  },

  energy: {
    summary:
      "Oil and gas producers, refiners, marketing and distribution companies, oilfield services and, increasingly, renewable generation.",
    composition:
      "Upstream companies find and extract hydrocarbons and earn more or less directly with the commodity price. Refiners buy crude and sell fuels, so their profit is a processing spread rather than the oil price itself — a refiner can do well in a falling crude market. Midstream transport and storage businesses earn tariffs on volume. Oilfield service firms sell equipment and labour to producers, so they follow producers' capital budgets with a lag. Renewable generators sell power under long contracts and behave more like regulated utilities.",
    drivers:
      "Global crude and gas benchmarks set the tone, and those are driven by production decisions from major exporting groups, inventory data, and demand from large importers. Refining margins depend on the gap between crude and product prices, which can move independently. For Indian energy companies the rupee matters, because crude is priced in dollars, and so does domestic fuel pricing policy. Weather, pipeline outages and geopolitics all feed through quickly.",
    terminology: [
      { term: "Crack spread", meaning: "The margin between the cost of crude and the value of refined products — the core earnings driver for refiners." },
      { term: "Upstream / midstream / downstream", meaning: "Extraction, transport and storage, and refining plus retail — three parts of the chain with different economics." },
      { term: "Reserves and reserve replacement", meaning: "How much recoverable resource a producer holds, and whether new discoveries replace what it extracts." },
      { term: "Backwardation / contango", meaning: "Whether futures prices sit below or above spot, which signals how tight the market is and affects storage economics." },
    ],
    risks:
      "Earnings are cyclical and largely outside management control, because the selling price is a global commodity. Capital projects are long-dated and can be stranded if prices move against them. Policy risk is significant in both directions: fuel subsidies or price caps can cut margins, while emissions rules add costs. Longer-term, demand transition away from hydrocarbons is a genuine structural uncertainty rather than a trading signal.",
    research:
      "Energy pages on Algo Insight show live prices, ranges and market capitalisation with sector drivers spelled out. Because commodity linkage is strong, these charts often lead or lag the broad index — the chart tools let you mark the levels where price previously turned and keep them saved per symbol.",
    faqs: [
      { q: "Do all energy stocks rise when crude rises?", a: "No. Producers generally benefit from higher crude, while refiners may not: their margin comes from the spread between crude and refined product prices, which can narrow even as crude rises." },
      { q: "Why do Indian oil marketing companies react to government announcements?", a: "Retail fuel pricing and any compensation arrangements affect the margin they earn per litre, so policy statements can change their profitability without any move in global crude." },
      { q: "Are renewable-power companies part of this sector?", a: "Classification varies by index provider. Their economics are closer to utilities, with long-term contracted revenue, than to commodity producers, so it is worth checking how any given index treats them." },
    ],
  },

  consumer: {
    summary:
      "Packaged goods, food and beverage, retail, apparel, durables and other companies selling directly to households.",
    composition:
      "Consumer businesses split by how discretionary the purchase is. Staples — food, beverages, household and personal care — are bought regularly regardless of the cycle, so volumes are stable and pricing power comes from brand. Discretionary businesses — apparel, jewellery, durables, restaurants, travel-linked retail — depend on income confidence and credit availability, and their sales fall first when household budgets tighten. Retailers sit on top of both, earning a margin on someone else's product and living on footfall, inventory turns and same-store growth.",
    drivers:
      "Input costs and pricing power decide margins: commodity inflation squeezes a staples maker until it can raise prices without losing volume. Household income, employment, credit availability and, in India, the monsoon and rural wage cycle drive volumes. Festive and seasonal calendars concentrate a large share of annual sales in a few weeks. Distribution reach and the shift of spending online reshape market share over years rather than quarters.",
    terminology: [
      { term: "Same-store sales / SSSG", meaning: "Growth from outlets open more than a year, separating genuine demand from new-store additions." },
      { term: "Volume vs value growth", meaning: "Whether revenue rose because more units were sold or because prices increased — very different signals." },
      { term: "Gross margin", meaning: "Revenue minus the cost of goods sold; the first place commodity inflation shows up." },
      { term: "Inventory turnover", meaning: "How quickly stock is sold and replaced — a core measure of retail efficiency." },
      { term: "Premiumisation", meaning: "Shifting the mix towards higher-priced products to grow value faster than volume." },
    ],
    risks:
      "Consumer companies frequently trade at high multiples because their earnings are predictable, which leaves little room for disappointment. Brand strength can erode slowly and invisibly. Discretionary names carry real cyclical risk, and retail models are exposed to lease commitments and inventory that cannot be cleared at full price. Regulation on labelling, advertising and product content varies by market.",
    research:
      "Consumer stock pages on Algo Insight show the live quote, ranges, market capitalisation, and where available the dividend yield — relevant because established staples companies often return cash steadily. Comparing a staples name with a discretionary one on the comparison pages shows how differently the two respond to the same market session.",
    faqs: [
      { q: "What is the difference between consumer staples and consumer discretionary?", a: "Staples are routine purchases such as food and household products, so volumes hold up through a downturn. Discretionary purchases — apparel, jewellery, durables, dining out — can be postponed, so sales are more cyclical." },
      { q: "Why does the monsoon affect Indian consumer stocks?", a: "Rural incomes are closely tied to the agricultural season, and rural markets are a large share of volumes for many Indian consumer companies. A weak season reduces rural demand well before it shows in national data." },
      { q: "Why are consumer companies often expensive relative to earnings?", a: "Predictable demand and strong brands make future cash flows easier to forecast, and markets have historically paid more for that predictability. A high multiple also means a small growth disappointment can cause a large price fall." },
    ],
  },

  industrials: {
    summary:
      "Capital goods, engineering and construction, machinery, defence, logistics and transport — businesses that sell to other businesses and to governments.",
    composition:
      "Industrials build and move things. Capital goods and engineering firms win contracts, execute them over months or years and recognise revenue as work progresses, so the order book is a better guide to their future than the last quarter's sales. Machinery makers sell equipment into industrial capital cycles. Logistics and transport businesses earn on volume and freight rates and are sensitive to fuel costs. Defence and infrastructure contractors depend heavily on public procurement schedules.",
    drivers:
      "Capital expenditure cycles drive everything: corporate investment intentions, government infrastructure budgets and interest rates that determine whether projects clear their return thresholds. Order inflow and execution pace matter more than any single quarter's revenue. Input costs — steel, copper, cement, fuel — set margins on fixed-price contracts. Freight demand and trade volumes lead the transport sub-group.",
    terminology: [
      { term: "Order book / backlog", meaning: "Value of contracted work not yet executed; usually reported as a multiple of annual revenue." },
      { term: "Book-to-bill ratio", meaning: "New orders divided by revenue billed; above one means the backlog is growing." },
      { term: "Percentage-of-completion", meaning: "Accounting method that recognises revenue as a project progresses, which is why execution delays hit reported numbers." },
      { term: "Working capital cycle", meaning: "Cash tied up between paying suppliers and being paid by customers — chronically long in project businesses." },
      { term: "Freight rate", meaning: "Price charged to move goods; the key revenue variable for logistics and shipping operators." },
    ],
    risks:
      "Fixed-price contracts transfer cost inflation to the contractor. Execution risk, land and clearance delays, and slow payment from public-sector clients stretch working capital and can turn a profitable order into a cash problem. The sector is cyclical and leveraged to investment spending, so downturns are deeper here than in staples. Order announcements are not revenue until the work is executed and paid for.",
    research:
      "Industrial stock pages on Algo Insight carry live prices, ranges and capitalisation with liquidity context, which matters because many industrial names are mid-caps where order size affects execution. The paper-trading simulator is a reasonable place to watch how these names behave around results and order announcements before committing real capital elsewhere.",
    faqs: [
      { q: "Why is the order book more important than quarterly revenue for these companies?", a: "Revenue reflects work already executed, while the order book reflects contracted work still to come. A strong quarter with falling order inflow points to weaker future revenue, and the reverse is also true." },
      { q: "What makes industrials cyclical?", a: "Their customers buy equipment and commission projects when demand and financing conditions are favourable, and postpone when they are not. That investment decision is far more volatile than household consumption." },
      { q: "Does a large new contract mean higher profit?", a: "Not necessarily. Margin depends on the contract's pricing, the input costs during execution and whether the client pays on schedule. Fixed-price contracts can lose money if raw-material prices rise." },
    ],
  },

  materials: {
    summary:
      "Metals and mining, steel, aluminium, cement, chemicals, fertilisers, paper and packaging — producers of the inputs other industries consume.",
    composition:
      "Materials companies sell largely undifferentiated products, so the low-cost producer wins. Miners extract ore and are exposed directly to global commodity prices. Integrated steel and aluminium producers convert ore into metal and earn a conversion spread. Cement is a regional business because transport costs limit how far a bag can travel economically, which makes local capacity and pricing discipline decisive. Speciality chemicals sit apart: their products are engineered for specific customers, so margins are steadier than in bulk commodities.",
    drivers:
      "Global commodity benchmarks and the balance of supply and demand set prices, with Chinese production and construction demand a major swing factor for steel, aluminium and iron ore. Energy costs are a large part of the cost base for smelting and cement. Import duties, export restrictions and freight rates can change landed prices quickly. Domestic construction and infrastructure activity drives cement and steel volumes.",
    terminology: [
      { term: "Realisation", meaning: "Average selling price actually achieved per tonne, after discounts and mix." },
      { term: "Spread / conversion margin", meaning: "The gap between input cost and product price — the real earnings driver for converters such as steelmakers." },
      { term: "Capacity utilisation", meaning: "Share of installed capacity in use; high utilisation supports pricing power, low utilisation invites discounting." },
      { term: "EBITDA per tonne", meaning: "Standard profitability measure in commodity industries, comparable across companies of different size." },
      { term: "Grade", meaning: "Concentration of useful mineral in ore; higher grade means lower processing cost per unit of output." },
    ],
    risks:
      "Earnings are highly cyclical and depend on prices management cannot control. Plants are capital-intensive with high fixed costs, so a fall in volumes hits profit disproportionately. Mining and heavy processing carry environmental liabilities, licensing risk and community obligations. Cyclical peaks tempt the whole industry to add capacity at once, which then depresses prices for years.",
    research:
      "Materials pages on Algo Insight show live prices, ranges and market capitalisation with the sector's drivers described. These names are commodity-linked, so a move in the sector often reflects an overseas price print rather than company news — the AI Insight on each page is observational and will not tell you which of the two caused a move.",
    faqs: [
      { q: "Why are commodity producers so cyclical?", a: "They sell a standardised product at a market price. When demand rises, prices and margins expand quickly; when it falls, high fixed costs mean profits shrink faster than revenue." },
      { q: "Why does Chinese demand affect Indian metal stocks?", a: "China is a very large producer and consumer of industrial metals, so its construction activity and export behaviour move global benchmark prices, which then set what producers everywhere can realise." },
      { q: "Why is cement analysed regionally?", a: "Cement is heavy and cheap relative to its transport cost, so it is sold close to where it is made. Regional capacity, demand and pricing discipline therefore matter more than national averages." },
    ],
  },

  utilities: {
    summary:
      "Power generation, transmission and distribution, gas utilities and water — largely regulated businesses selling an essential service.",
    composition:
      "Utilities range from regulated networks, which earn an allowed return on the asset base they operate, to merchant generators that sell electricity at market prices and carry genuine commodity exposure. Transmission and distribution businesses are closest to pure infrastructure: predictable, capital-heavy and dependent on the regulator's tariff decisions. Gas distribution adds volume growth from new connections. Renewable generators typically sell under long-term power purchase agreements, which makes their revenue contracted but their returns sensitive to financing costs.",
    drivers:
      "Regulated tariff orders and allowed returns set the earnings ceiling for network businesses. Interest rates matter twice over: utilities carry heavy debt, and their steady dividends compete with bond yields, so higher rates usually weigh on prices. Fuel costs and availability drive thermal generation economics. Demand growth follows industrial activity and weather, and the pace of capital projects determines how fast the regulated asset base grows.",
    terminology: [
      { term: "Regulated asset base", meaning: "The approved investment on which a regulated utility is permitted to earn a return." },
      { term: "Plant load factor (PLF)", meaning: "Actual generation as a share of maximum possible output — a core efficiency measure for power plants." },
      { term: "Power purchase agreement (PPA)", meaning: "Long-term contract to sell electricity at agreed terms, which converts merchant risk into contracted revenue." },
      { term: "Transmission and distribution losses", meaning: "Electricity lost or unbilled between generation and the customer; a chronic issue in some distribution networks." },
      { term: "Payout ratio", meaning: "Share of earnings distributed as dividends — typically high in mature utilities." },
    ],
    risks:
      "Regulatory risk is the central one: a tariff order can change allowed returns for years. Heavy leverage makes refinancing conditions material. Receivables from state distribution companies have historically been a real problem for Indian generators. The transition to renewable capacity requires large investment whose returns depend on assumptions about future demand and technology cost. Utilities are usually low-growth by nature, so total return leans on dividends.",
    research:
      "Utility pages on Algo Insight show the live quote, ranges, market capitalisation and dividend yield where the data provider supplies it — the yield is often the most relevant statistic in this sector. Because price moves are typically smaller than in cyclical sectors, longer chart timeframes usually read better than intraday ones.",
    faqs: [
      { q: "Why are utilities considered defensive?", a: "Electricity, gas and water demand changes little with the economic cycle, and much of the revenue is regulated or contracted, so earnings are comparatively stable. Stability of earnings is not the same as stability of share price." },
      { q: "Why do utility share prices fall when bond yields rise?", a: "Investors often hold utilities for their dividend income. When safer bonds pay more, the relative appeal of that dividend falls, and utilities also pay more to service their substantial debt." },
      { q: "What is a regulated return?", a: "A rate of return a regulator permits a utility to earn on approved invested capital. It caps the upside in good years and provides a floor in weak ones, which is why regulatory orders move these shares." },
    ],
  },

  communication: {
    summary:
      "Telecom operators, internet platforms, broadcasters and entertainment companies — businesses that carry or monetise attention and connectivity.",
    composition:
      "Communication services combines two unlike models. Network operators own spectrum and infrastructure, spend continuously on capacity, and earn a monthly fee per subscriber. Platform and media businesses own audiences and sell advertising or subscriptions, with far lower physical capital but heavy content or engineering spend. Broadcasters and studios sit between the two, funding content upfront and recovering it across distribution windows.",
    drivers:
      "For operators, average revenue per user and subscriber additions decide revenue, while spectrum auctions and network upgrades decide capital spend; tariff discipline across a small number of competitors determines whether price rises stick. For advertising-funded platforms and broadcasters, ad budgets are cyclical and shift with economic confidence. Content costs, sports rights and regulation of data and competition affect both groups.",
    terminology: [
      { term: "ARPU", meaning: "Average revenue per user — the headline pricing metric for telecom and subscription media." },
      { term: "Churn", meaning: "Share of subscribers leaving in a period; low churn makes each new customer far more valuable." },
      { term: "Spectrum", meaning: "Licensed radio frequency an operator must buy to run a mobile network; auctions are major capital events." },
      { term: "Subscriber acquisition cost", meaning: "Marketing and device subsidy spent to win one customer, judged against expected lifetime revenue." },
      { term: "Ad load / fill rate", meaning: "How much inventory carries advertising and how much of it sells — the revenue lever for media platforms." },
    ],
    risks:
      "Telecom is capital-hungry and usually carries substantial debt, with each technology generation demanding fresh investment before it earns anything. Price wars in concentrated markets can destroy sector profitability quickly. Advertising revenue falls early in a downturn. Regulatory intervention on tariffs, licence fees, content rules and competition is common and can arrive without warning.",
    research:
      "Communication-sector pages on Algo Insight show live prices, ranges and capitalisation with the sector drivers explained, and the media sub-sector has a separate page. Subscriber and tariff announcements tend to produce step changes rather than drifts, so the 52-week range context on each page is a useful reference point.",
    faqs: [
      { q: "Why is ARPU watched so closely for telecom companies?", a: "Subscriber numbers in mature markets grow slowly, so revenue growth depends mainly on what each user pays. A tariff increase that holds without heavy churn improves profitability far faster than adding customers." },
      { q: "Why are telecom operators heavily indebted?", a: "Spectrum licences and network build-outs require very large upfront payments that are recovered over many years of subscriber revenue, and each technology upgrade repeats the cycle." },
      { q: "How do advertising-funded businesses differ from subscription ones?", a: "Advertising revenue tracks the economic cycle and can drop sharply in a downturn. Subscription revenue is more predictable but grows only as fast as the paying base, and is exposed to churn." },
    ],
  },

  "real-estate": {
    summary:
      "Residential and commercial developers, property owners and real estate investment trusts, plus the construction supply chain around them.",
    composition:
      "Developers buy land, build and sell — a cash-cycle business where the timing of approvals, launches and collections matters more than annual revenue. Commercial landlords and real estate investment trusts own completed assets and collect rent, which makes their cash flows closer to a bond with occupancy risk. Listed property companies often carry a large land bank whose stated value depends on assumptions about future development.",
    drivers:
      "Mortgage rates set affordability and are usually the single biggest influence on residential demand. Employment and income growth drive absorption; office demand follows hiring and, increasingly, workplace patterns. Land cost, construction inflation and approval timelines determine developer margins. In India, regulation under RERA changed how projects are funded and disclosed, and government housing policy affects the affordable segment directly.",
    terminology: [
      { term: "Pre-sales / bookings", meaning: "Value of units sold before completion; the leading indicator of a developer's future revenue and cash flow." },
      { term: "Absorption rate", meaning: "Pace at which available inventory is sold or leased in a market." },
      { term: "Occupancy and rental yield", meaning: "Share of leased space and rent relative to asset value — the core metrics for commercial landlords and REITs." },
      { term: "Land bank", meaning: "Undeveloped land held for future projects; its value depends on approvals and future prices, not current cash flow." },
      { term: "Net debt to equity", meaning: "Leverage measure that matters greatly here, because development is funded ahead of collections." },
    ],
    risks:
      "Real estate is cyclical, illiquid at the asset level and highly sensitive to interest rates. Projects can stall for reasons entirely outside the market: approvals, litigation, land title. Stated asset values rest on assumptions and are not marked to a live market the way listed shares are. Leverage amplifies both directions, and a downturn in sales can quickly become a funding problem for a developer mid-project.",
    research:
      "Real-estate pages on Algo Insight show live prices, ranges and capitalisation with sector drivers set out. These shares often move on interest-rate expectations before any company news, so it is worth reading them alongside the financials sector page and the relevant index.",
    faqs: [
      { q: "Why are property developers so sensitive to interest rates?", a: "Rates set the monthly cost of a mortgage, which determines how much buyers can afford, and they also set the developer's own borrowing cost while a project is under construction." },
      { q: "How is a REIT different from a developer?", a: "A REIT owns completed, income-producing property and distributes most of the rent it collects. A developer builds and sells, so its cash flow is lumpy and tied to launches, approvals and collections." },
      { q: "What are pre-sales?", a: "Bookings for units that are not yet complete. Because construction and revenue recognition come later, pre-sales are usually the earliest reliable read on a developer's demand." },
    ],
  },

  auto: {
    summary:
      "Vehicle manufacturers across passenger cars, two-wheelers and commercial vehicles, plus the components suppliers and tyre makers that feed them.",
    composition:
      "Automotive companies divide by end market, and the segments rarely move together. Two-wheelers depend on entry-level and rural demand. Passenger vehicles follow urban income and financing availability. Commercial vehicles are a genuine industrial cycle indicator, since fleet operators only buy when freight demand and rates justify it. Component suppliers sell to several manufacturers at once and to the replacement market, which gives them a steadier volume base than any single carmaker.",
    drivers:
      "Vehicle finance availability and interest rates matter enormously, because most vehicles are bought on credit. Fuel prices and total cost of ownership shape which segments grow. Input costs — steel, aluminium, rubber, semiconductors — drive margins, and chip availability has recently constrained production directly. Emissions and safety regulation force product redesign and raise prices on fixed timetables. The shift to electric drivetrains changes both supplier content per vehicle and the competitive field.",
    terminology: [
      { term: "Wholesale vs retail volumes", meaning: "Units dispatched to dealers versus units actually sold to customers; a gap signals building dealer inventory." },
      { term: "Content per vehicle", meaning: "Value a supplier captures in each vehicle — the key growth metric for component makers." },
      { term: "Replacement / aftermarket demand", meaning: "Sales of parts and tyres for vehicles already on the road, which are far less cyclical than new-vehicle sales." },
      { term: "Realisation per unit", meaning: "Average selling price achieved, driven by product mix and discounting." },
      { term: "Discounting", meaning: "Incentives offered to move stock; rising discounts usually mean demand is weakening before volumes show it." },
    ],
    risks:
      "Automotive is capital-intensive and cyclical, with high fixed costs that magnify volume declines. Model cycles create winners and losers within the same market. Regulatory deadlines require investment whether or not demand supports it. The electric transition is a structural risk for suppliers whose products relate to internal combustion engines. Monthly volume data makes sentiment in this sector quick to shift.",
    research:
      "Automotive pages on Algo Insight carry live prices, ranges and capitalisation with sector drivers described. Monthly sales disclosures make these shares event-driven; the comparison pages are useful for reading a manufacturer against a supplier, since the two often diverge on the same news.",
    faqs: [
      { q: "Why are commercial vehicle sales watched as an economic indicator?", a: "Fleet operators buy trucks only when freight volumes and rates justify the investment, so orders tend to turn early in an industrial recovery and fall early in a slowdown." },
      { q: "What is the difference between wholesale and retail vehicle numbers?", a: "Wholesale counts vehicles dispatched to dealers; retail counts vehicles sold to customers. When wholesale runs ahead of retail, dealer inventory is building and production cuts or discounts often follow." },
      { q: "How does the shift to electric vehicles affect component suppliers?", a: "It changes what each vehicle needs. Suppliers of engine and transmission parts face shrinking content per vehicle, while makers of electronics, batteries and thermal systems can gain — which is why suppliers in the same sector can move in opposite directions." },
    ],
  },

  media: {
    summary:
      "Broadcasters, film and television studios, streaming services, publishers and exhibition — businesses that fund content and monetise audiences.",
    composition:
      "Media companies pay for content upfront and recover it afterwards, which shapes everything about them. Broadcasters monetise through advertising and distribution fees. Streaming services sell subscriptions and are judged on additions, retention and content cost per subscriber. Studios earn across release windows — theatrical, streaming, television, licensing. Exhibitors run cinemas, where revenue depends on the release slate and on food and beverage spend per admission. Print and digital publishers depend on advertising and, increasingly, paid subscriptions.",
    drivers:
      "Advertising budgets set the tone for ad-funded media and are cyclical, so a slowdown shows up here early. Content performance is inherently unpredictable and dominates studio and streaming outcomes. Sports rights costs have become a major swing factor for both broadcasters and streamers. Subscriber churn, price increases and password-sharing policy drive streaming economics. Regulation on content, ownership and distribution varies widely by market.",
    terminology: [
      { term: "Content amortisation", meaning: "Spreading the cost of produced content across the period it is expected to earn revenue; the timing choice materially affects reported profit." },
      { term: "Release window", meaning: "Sequence and exclusivity period in which a title appears theatrically, on streaming and on television." },
      { term: "Average ticket price and SPH", meaning: "For exhibitors, ticket pricing and spend per head on food and beverage — the two main revenue levers." },
      { term: "Subscriber churn", meaning: "Share of paying subscribers cancelling; high churn forces continuous marketing spend." },
      { term: "Ad rate / CPM", meaning: "Price charged per thousand impressions or per slot, which falls when advertising demand weakens." },
    ],
    risks:
      "Content spending is committed before anyone knows whether audiences will respond, so results are lumpy. Competition for attention is intense and switching costs are low, particularly in streaming. Accounting judgements about amortising content make profit comparisons between companies harder than usual. Exhibition depends on a release calendar that the exhibitor does not control.",
    research:
      "Media pages on Algo Insight show live prices, ranges and capitalisation with the sector's drivers explained; the broader communication services page covers the network and platform side. Because results here can swing on a single title or rights deal, the range-position and volatility context on each asset page is worth reading before drawing conclusions from one session.",
    faqs: [
      { q: "Why is content spending treated differently from ordinary costs?", a: "Content earns revenue over years, so its cost is amortised across that period rather than charged in full when produced. Two companies with similar spending can therefore report quite different profits depending on their amortisation assumptions." },
      { q: "Why is media advertising revenue an early cyclical indicator?", a: "Advertising is one of the easiest budgets for a company to cut quickly, so media revenue often weakens before broader economic data confirms a slowdown." },
      { q: "What drives cinema exhibitor revenue?", a: "The strength of the release slate, admissions, ticket pricing and food and beverage spend per visitor. Exhibitors depend on studios' schedules, which they do not control." },
    ],
  },

  fintech: {
    summary:
      "Payments processors, digital lenders, brokerages, insurance distributors and infrastructure providers building financial services on technology.",
    composition:
      "Fintech businesses monetise in distinctly different ways. Payment companies earn a small fee on very large volumes, so scale and cost per transaction decide profitability. Digital lenders earn a credit spread and therefore carry genuine loan losses, however modern the interface. Brokerages earn brokerage, float and platform fees, and their revenue rises with market activity. Infrastructure and software providers sell to banks and other financial firms, giving them recurring revenue without direct credit risk.",
    drivers:
      "Transaction volumes and digital payment adoption drive the payments group, with interchange and pricing regulation setting the revenue per transaction. Digital lenders follow the credit cycle and the cost of funds like any other lender. Brokerage revenue tracks market turnover and retail participation, which are themselves cyclical. Regulation is a first-order driver throughout: licensing regimes, data rules, lending guidelines and pricing caps can change a business model in a single announcement.",
    terminology: [
      { term: "Take rate", meaning: "Revenue kept as a percentage of the payment or transaction value processed." },
      { term: "Total payment volume (TPV)", meaning: "Aggregate value processed through a platform, the base on which the take rate applies." },
      { term: "Customer acquisition cost and lifetime value", meaning: "What it costs to win a user against what that user is expected to earn over time." },
      { term: "Unit economics", meaning: "Profit or loss per customer or transaction once variable costs are counted, before overheads." },
      { term: "Contribution margin", meaning: "Revenue less directly variable costs; watched closely in businesses that are not yet profitable overall." },
    ],
    risks:
      "Many fintech businesses grew while prioritising scale over profit, so the path to sustained earnings is genuinely uncertain for some. Regulatory change is the largest single risk and can arrive abruptly. Digital lending carries real credit risk that only becomes visible in a downturn. Competition includes both incumbent banks and other well-funded platforms, and switching costs for consumers are often low. Data security and fraud losses are ongoing operational exposures.",
    research:
      "Fintech pages on Algo Insight show live prices, ranges and market capitalisation with sector drivers noted; the financials and banking pages cover the regulated lenders these companies compete with. Because valuations here often rest on growth expectations rather than current profit, the volatility context on each page tends to be as informative as the price itself.",
    faqs: [
      { q: "Is a digital lender less risky than a bank because it is technology-led?", a: "No. Whoever bears the loan bears the credit risk, regardless of how the loan was originated. Digital lenders also typically borrow from markets rather than hold deposits, which usually means a higher cost of funds." },
      { q: "What does take rate mean?", a: "The share of processed transaction value a platform keeps as revenue. Small changes in take rate move profitability substantially because payment volumes are large and costs per transaction are thin." },
      { q: "Why does regulation matter so much in fintech?", a: "Licensing, pricing caps, data rules and lending guidelines define what these companies may charge and how they may operate. A rule change can remove a revenue line, which is why regulatory announcements move the whole group." },
    ],
  },

  banking: {
    summary:
      "Commercial banks — public sector, private and small finance — whose earnings come from lending spreads, fees and the quality of their loan book.",
    composition:
      "Banking is a narrower group than financials as a whole. Large private banks combine retail lending, corporate credit and fee businesses with relatively cheap deposit funding. Public sector banks carry wide branch networks, larger corporate exposure and government ownership that shapes both strategy and capital raising. Small finance and payments banks operate under separate licences with defined lending requirements and different cost structures. Deposit franchise quality — how much of the funding is cheap and sticky — is the clearest structural difference between them.",
    drivers:
      "Policy rates set both funding costs and lending yields, and the two rarely move at the same speed, which is why margins expand or compress through the cycle. Credit growth follows economic activity and lending appetite. Asset quality is decisive: provisions for bad loans hit profit immediately, and the market reprices a bank as soon as its loan book is questioned. Regulatory requirements on capital, cash reserves and priority-sector lending shape how much a bank can lend and what it must hold.",
    terminology: [
      { term: "Net interest margin (NIM)", meaning: "Spread between lending yields and funding costs relative to earning assets." },
      { term: "Gross and net NPA", meaning: "Bad loans before and after provisions already set aside against them." },
      { term: "Provision coverage ratio", meaning: "Share of bad loans already provided for; higher coverage means less future earnings risk from the same loans." },
      { term: "CASA ratio", meaning: "Proportion of deposits in current and savings accounts — the cheapest and stickiest funding a bank has." },
      { term: "Capital adequacy (CAR)", meaning: "Regulatory capital against risk-weighted assets, which sets how much more a bank can lend." },
      { term: "Credit-deposit ratio", meaning: "Loans as a share of deposits; a high ratio limits further lending without new deposits." },
    ],
    risks:
      "Banks are leveraged institutions, so a small deterioration in loan quality has a large effect on equity. Loan losses surface late, often after the economic news has already turned. Concentration in a single borrower group or sector can undo years of profit. Confidence and liquidity are inseparable for a bank, and equity raising to repair capital dilutes existing shareholders. Regulatory action on a specific bank — restrictions on new business, for example — is a real and unpredictable risk.",
    research:
      "Bank pages on Algo Insight show the live quote, day and 52-week ranges, market capitalisation and where available the price-to-earnings ratio, alongside an observational AI Insight. Reading an individual bank against the NIFTY Bank index page separates sector-wide policy moves from bank-specific news, and the broader financials page covers insurers, non-bank lenders and market infrastructure.",
    faqs: [
      { q: "What is a non-performing asset?", a: "A loan on which repayment has stopped for a defined period, typically 90 days. Once classified, the bank must set aside provisions against it, which directly reduces reported profit." },
      { q: "Why is the CASA ratio important?", a: "Current and savings deposits are the cheapest and most stable funding available to a bank. A higher share of them supports lending margins and makes earnings less sensitive to rising market rates." },
      { q: "Do all banks benefit from rising interest rates?", a: "Not equally. Lending rates often reset faster than deposit rates, which helps margins initially, but banks relying on wholesale funding or holding many fixed-rate loans can see costs rise faster than income." },
    ],
  },
};

export function sectorProfile(slug: string): SectorProfile | null {
  return SECTOR_PROFILES[slug] ?? null;
}
