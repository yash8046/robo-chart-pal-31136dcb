// Public trust pages for the crawlable web surface: About, Contact,
// Editorial & AI policy, Privacy, Terms, Disclaimer. These live on the SEO
// shell (BrowserRouter, no auth, no Capacitor code) so both visitors and
// reviewers can read them without JavaScript-only navigation. The in-app
// HashRouter versions remain untouched for the mobile apps.

import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { canonicalUrl } from "@/lib/seo/seoConfig";
import { organizationSchema, breadcrumbSchema, articleSchema } from "@/lib/seo/schema";

const SUPPORT_EMAIL = "hello@algoinsight.in";
const LAST_UPDATED = "September 16, 2026";

function Policy({
  title,
  description,
  pathname,
  heading,
  updated,
  children,
}: {
  title: string;
  description: string;
  pathname: string;
  heading: string;
  updated?: string;
  children: React.ReactNode;
}) {
  const breadcrumbs = [
    { name: "Home", url: canonicalUrl("/") },
    { name: heading, url: canonicalUrl(pathname) },
  ];
  return (
    <SeoLayout breadcrumbs={breadcrumbs}>
      <SeoHead
        title={title}
        description={description}
        pathname={pathname}
        schemas={[
          organizationSchema(),
          breadcrumbSchema(breadcrumbs),
          articleSchema({ headline: heading, description, url: canonicalUrl(pathname) }),
        ]}
      />
      <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{heading}</h1>
      {updated && <p className="mt-2 text-xs text-muted-foreground">Last updated: {updated}</p>}
      <div className="mt-6 max-w-3xl space-y-5 text-sm leading-relaxed text-muted-foreground [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_a]:text-primary [&_a]:underline">
        {children}
      </div>
    </SeoLayout>
  );
}

export function AboutPage() {
  return (
    <Policy
      title="About AlgoInsight — Who We Are and How We Build Market Research"
      description="AlgoInsight is an independent market-research and paper-trading product for Indian and US stocks, ETFs, indices and crypto. Learn who builds it, where the data comes from, and how to reach us."
      pathname="/about"
      heading="About AlgoInsight"
    >
      <p>
        AlgoInsight is an independent market-research and paper-trading product covering Indian (NSE) equities,
        US equities, ETFs, major indices and more than a hundred cryptocurrency pairs. It exists for one narrow
        purpose: to let people study markets and practise trading decisions without putting real money at risk.
      </p>

      <h2>What AlgoInsight does</h2>
      <ul>
        <li><strong>Research pages</strong> — a page per asset with live pricing, statistics, trading mechanics, sector context and an observational AI Insight.</li>
        <li><strong>Charts</strong> — candlestick, line, area and Heikin-Ashi charts from 1-minute to monthly, 60+ drawing tools, indicator overlays on separate scales.</li>
        <li><strong>Paper trading</strong> — a simulator funded with virtual capital, tracking profit and loss against live market prices. No brokerage account, no real orders.</li>
        <li><strong>Backtesting</strong> — replay of rule-based setups over historical data, so an idea can be examined instead of assumed.</li>
        <li><strong>Learning material</strong> — plain-language explanations of indicators and strategies, written for people who have never read a chart before.</li>
      </ul>

      <h2>What AlgoInsight is not</h2>
      <p>
        AlgoInsight is not a broker, not an exchange, and not an investment adviser. It is not registered with the
        Securities and Exchange Board of India (SEBI) as an investment adviser or research analyst, and not
        registered with the US Securities and Exchange Commission as a broker-dealer. It never executes real trades,
        never holds client funds, and never asks for brokerage credentials. Nothing published on this site is a
        recommendation to buy or sell anything.
      </p>

      <h2>Where the data comes from</h2>
      <ul>
        <li>Equity, ETF and index prices and fundamentals: public market-data feeds, primarily Yahoo Finance.</li>
        <li>Cryptocurrency prices and order-book depth: Binance public market data.</li>
        <li>Currency conversion: live mid-market exchange rates, refreshed continuously, so foreign assets can be displayed in Indian rupees.</li>
        <li>AI Insights: large language models applied to the market data above, constrained to observational language only.</li>
      </ul>
      <p>
        Market data can be delayed or incomplete, and vendors occasionally publish bad values. We show a dash
        rather than a fabricated number when a value is missing. Always confirm a price with your own broker before
        acting on it.
      </p>

      <h2>Who builds it</h2>
      <p>
        AlgoInsight is built and operated by a small independent team based in India. The product is available as a
        website and as a native Android and iOS application. Editorial and product questions, corrections and
        press enquiries all go to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, and we reply within one
        to two business days.
      </p>

      <h2>How the research pages are written</h2>
      <p>
        Our per-asset pages combine live market data with written analysis assembled by our own system, then
        reviewed against a fixed compliance rulebook. We describe how this works openly on the{" "}
        <a href="/editorial-policy">editorial and AI content policy</a> page, including what is machine-assembled,
        what humans review, and how to report an error.
      </p>
    </Policy>
  );
}

export function ContactPage() {
  return (
    <Policy
      title="Contact AlgoInsight — Support, Corrections and Press"
      description="Reach the AlgoInsight team: support questions, data corrections, billing and subscription help, privacy requests and press enquiries. We reply within one to two business days."
      pathname="/contact"
      heading="Contact us"
    >
      <p>
        Every message reaches the same small team that builds AlgoInsight. Write to{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and you will normally hear back within one to two
        business days (Monday to Friday, Indian Standard Time).
      </p>

      <h2>What to write about</h2>
      <ul>
        <li><strong>Something looks wrong</strong> — a price, a statistic, a chart or a piece of written analysis. Include the page address and what you expected; data corrections are our highest priority.</li>
        <li><strong>Account and sign-in</strong> — trouble signing in with Google or Apple, a locked account, or a request to delete your account and data.</li>
        <li><strong>Subscriptions and credits</strong> — billing questions, restoring a purchase, or credits that have not appeared.</li>
        <li><strong>Privacy requests</strong> — access, correction or deletion of your personal data, as described in our <a href="/privacy">privacy policy</a>.</li>
        <li><strong>Press, partnerships and advertising</strong> — mark the subject line accordingly.</li>
      </ul>

      <h2>Email us</h2>
      <p>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=AlgoInsight%20enquiry`}
          className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground no-underline hover:opacity-90"
        >
          Write to {SUPPORT_EMAIL}
        </a>
      </p>

      <h2>Before you write about a price</h2>
      <p>
        Prices on this site come from third-party market-data providers and can lag the exchange, especially outside
        regular trading hours. If a quote looks stale, reload the page first: we show the last known value with a
        timestamp rather than a zero. If it is still wrong, tell us the asset and the time and we will check the
        feed.
      </p>

      <h2>What we cannot help with</h2>
      <p>
        We cannot tell you what to buy or sell, cannot manage money, cannot place orders, and cannot comment on
        whether a particular asset suits your situation. Those are questions for a licensed financial professional
        in your jurisdiction.
      </p>
    </Policy>
  );
}

export function EditorialPolicyPage() {
  return (
    <Policy
      title="Editorial & AI Content Policy — AlgoInsight"
      description="How AlgoInsight produces its market research pages: data sources, what is machine-assembled, human review, compliance rules that forbid advice, correction handling and advertising separation."
      pathname="/editorial-policy"
      heading="Editorial & AI content policy"
      updated={LAST_UPDATED}
    >
      <p>
        This page explains exactly how the content on AlgoInsight is produced, because readers deserve to know what
        they are reading and where the numbers come from.
      </p>

      <h2>1. Data first, words second</h2>
      <p>
        Every asset page begins with market data: last price, day range, 52-week range, volume, market
        capitalisation and, where published, valuation ratios and dividend yield. Equity, ETF and index data comes
        from public market-data feeds (primarily Yahoo Finance); cryptocurrency data comes from Binance public
        market data. Missing values are shown as a dash — we never substitute an estimate for a number the provider
        did not publish.
      </p>

      <h2>2. What is machine-assembled</h2>
      <p>
        The written sections on asset pages are assembled by our own software from that live data, combined with
        reference material our team wrote and maintains: exchange trading hours and settlement cycles, holiday
        calendars, sector-level drivers, liquidity characteristics by market-capitalisation tier, and chart-reading
        guidance. The result is generated per asset, so the wording follows the asset's actual size, sector,
        exchange and current price position rather than a single fixed template.
      </p>
      <p>
        AI Insights — clearly labelled as such wherever they appear — are produced by large language models reading
        the same market data. They are always framed as observations of directional pressure (BULLISH, BEARISH or
        NEUTRAL BIAS) and never as instructions.
      </p>

      <h2>3. Human review and the compliance rulebook</h2>
      <p>
        Our team writes and reviews the reference material, the page structures and the compliance rules, and audits
        published output on a rolling basis. Those rules are absolute and machine-enforced:
      </p>
      <ul>
        <li>No recommendations. The words buy, sell, long, short, enter and exit are never used as instructions.</li>
        <li>No price targets, no stop-loss levels, no profit projections, no guarantees, no claims about returns.</li>
        <li>No personalised advice of any kind. We do not know your circumstances and never pretend to.</li>
        <li>Every page carries a risk disclosure and states that AlgoInsight is not a SEBI-registered adviser or SEC-registered broker-dealer.</li>
      </ul>

      <h2>4. Corrections</h2>
      <p>
        If a page contains an error — a wrong price, a mislabelled exchange, an out-of-date statistic, a factual
        mistake in the written text — email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the page
        address. We investigate data-quality reports first, fix the underlying source or logic rather than the
        single page, and reply to tell you what changed.
      </p>

      <h2>5. Advertising and independence</h2>
      <p>
        AlgoInsight is funded by subscriptions and by advertising. Advertisements are supplied by third-party
        networks and are labelled as advertising where they appear. Advertisers have no influence over which assets
        we cover, what our analysis says, or how data is presented, and no advertiser sees content before
        publication. We do not publish sponsored analysis, paid ratings, or affiliate-driven recommendations. We
        never place advertising inside the written analysis in a way designed to be mistaken for it.
      </p>

      <h2>6. Coverage decisions</h2>
      <p>
        We cover assets our users track: NIFTY and SENSEX constituents, the large and mid-cap US universe, major
        indices, widely held ETFs and the most liquid cryptocurrencies. An asset for which our providers publish no
        usable data is excluded from the site and from our sitemap rather than published as an empty page.
      </p>

      <h2>7. Nothing here is advice</h2>
      <p>
        Read the full <a href="/disclaimer">disclaimer</a> and{" "}
        <a href="/terms">terms of service</a>. Markets carry the risk of losing money. Consult a licensed
        professional before making any real-money decision.
      </p>
    </Policy>
  );
}

export function PublicDisclaimerPage() {
  return (
    <Policy
      title="Disclaimer — AlgoInsight Is Not Investment Advice"
      description="AlgoInsight provides educational market research and paper trading only. Not investment advice, no SEBI or SEC registration, no guaranteed results. Read the full risk disclosure."
      pathname="/disclaimer"
      heading="Disclaimer"
      updated={LAST_UPDATED}
    >
      <h2>1. Educational purpose only</h2>
      <p>
        All content on AlgoInsight — prices, charts, statistics, written analysis, AI Insights, backtests and
        simulated trades — is published for education and research. It is general information, not advice, and it
        takes no account of your objectives, financial situation or needs.
      </p>

      <h2>2. No registration, no advisory relationship</h2>
      <p>
        AlgoInsight is not registered with the Securities and Exchange Board of India as an investment adviser or
        research analyst, and is not registered with the US Securities and Exchange Commission as a broker-dealer or
        investment adviser. Using this site or the app creates no advisory or fiduciary relationship.
      </p>

      <h2>3. No recommendations, targets or predictions</h2>
      <p>
        We do not issue buy, sell, hold, long or short calls. AI Insights describe directional pressure as BULLISH,
        BEARISH or NEUTRAL BIAS from observable data. They are not forecasts, price targets or signals, and they can
        be wrong.
      </p>

      <h2>4. Paper trading is a simulation</h2>
      <p>
        Every position in AlgoInsight is virtual. No real orders are placed, no real money moves, and no brokerage
        account is connected. Simulated results exclude slippage, partial fills, brokerage, exchange charges, taxes
        and the psychological pressure of real capital, and are therefore not indicative of real trading outcomes.
      </p>

      <h2>5. Market data may be delayed or wrong</h2>
      <p>
        Data is sourced from third-party providers and may be delayed, incomplete or inaccurate. AlgoInsight does
        not warrant the accuracy or timeliness of any figure shown, and is not liable for decisions taken on the
        basis of it. Verify with your broker or the exchange before acting.
      </p>

      <h2>6. Risk of loss</h2>
      <p>
        Trading and investing in equities, derivatives and cryptocurrencies carries a substantial risk of loss,
        including the loss of your entire capital. Cryptocurrency markets are unregulated in many jurisdictions,
        trade continuously and can move violently. Past performance never guarantees future results.
      </p>

      <h2>7. Your responsibility</h2>
      <p>
        You are solely responsible for your own decisions. Consult a licensed financial professional, and comply
        with the laws and tax rules of your jurisdiction, before committing real money to any market.
      </p>
    </Policy>
  );
}

export function PublicPrivacyPage() {
  return (
    <Policy
      title="Privacy Policy — AlgoInsight"
      description="How AlgoInsight collects, uses, stores and deletes your data: accounts, market preferences, analytics, advertising and cookies, third-party processors, and your rights over your information."
      pathname="/privacy"
      heading="Privacy policy"
      updated={LAST_UPDATED}
    >
      <p>
        AlgoInsight is a paper-trading and market-research product. We do not handle real money, do not execute real
        trades, and never ask for brokerage credentials. This policy explains what we collect, why, who processes it
        and how you can have it deleted.
      </p>

      <h2>1. What we collect</h2>
      <ul>
        <li><strong>Account data</strong> — email address and display name, taken from the sign-in method you choose (email, Google or Apple). If you use Apple Private Relay we only ever see the relay address.</li>
        <li><strong>Product data</strong> — your watchlists, simulated positions, saved chart drawings, alerts, preferences (theme, region, currency), credits and subscription status.</li>
        <li><strong>Technical data</strong> — device type, operating system, app version, language, approximate region derived from your IP address, and crash and performance diagnostics.</li>
        <li><strong>Usage data</strong> — which screens and features are used, so we can tell what to improve.</li>
      </ul>
      <p>We do not collect bank details, brokerage logins, government identity documents, contacts, photos or precise location.</p>

      <h2>2. Why we use it</h2>
      <p>
        To create and secure your account, to deliver the features you ask for, to keep credits and subscriptions
        correct, to fix crashes, to prevent abuse, to send the notifications you enable, and to meet legal
        obligations. We do not sell your personal data.
      </p>

      <h2>3. Advertising and cookies</h2>
      <p>
        This website uses cookies and similar storage for three purposes: keeping you signed in and remembering your
        preferences, measuring anonymous usage, and serving advertising. Advertising is delivered by third-party
        networks, including Google, which may use cookies or device identifiers to show and measure ads and, where
        permitted, to personalise them. You can refuse non-essential cookies from the notice shown on your first
        visit and change that choice at any time. On mobile, iOS asks for your permission before any tracking
        identifier is used, and you can opt out of personalised advertising in your device settings. Google's own
        practices are described in its{" "}
        <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">
          policy on how it uses data from partner sites
        </a>
        , and EU, UK and Swiss visitors can manage advertising choices at{" "}
        <a href="https://www.youronlinechoices.eu/" target="_blank" rel="noopener noreferrer">youronlinechoices.eu</a>.
      </p>

      <h2>4. Who processes data for us</h2>
      <ul>
        <li>Cloud database, authentication and serverless functions (hosting our backend).</li>
        <li>Google (sign-in, Firebase analytics and messaging, advertising) and Apple (sign-in, push delivery, in-app purchases).</li>
        <li>Market-data providers (Yahoo Finance, Binance) — these receive asset requests, not your identity.</li>
        <li>AI model providers, which receive market data and your prompt text for a single request and are not permitted to train on it.</li>
        <li>Payment processors for subscriptions. Card details never reach our servers.</li>
      </ul>

      <h2>5. Where data is stored and for how long</h2>
      <p>
        Data is stored on managed cloud infrastructure with encryption in transit and at rest, and row-level access
        rules so one account cannot read another's data. We keep account data while your account exists, and delete
        or anonymise it within 30 days of a deletion request, except where a record must be retained for tax or
        legal reasons.
      </p>

      <h2>6. Your rights</h2>
      <p>
        You can request a copy of your data, correction of inaccurate data, or deletion of your account and its
        contents by writing to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> from the address on the
        account. You can also withdraw notification permissions, advertising consent and tracking permission at any
        time in your device or browser settings.
      </p>

      <h2>7. Children</h2>
      <p>
        AlgoInsight is not directed at children under 13 (or the minimum age in your country) and we do not
        knowingly collect their data. If you believe a child has created an account, contact us and we will remove
        it.
      </p>

      <h2>8. Changes</h2>
      <p>
        When this policy changes materially we update the date above and, for significant changes, notify you in the
        app. Continuing to use AlgoInsight after a change means you accept the updated policy.
      </p>
    </Policy>
  );
}

export function PublicTermsPage() {
  return (
    <Policy
      title="Terms of Service — AlgoInsight"
      description="The rules for using AlgoInsight: eligibility, acceptable use, paper-trading and virtual credits, subscriptions and refunds, intellectual property, liability limits and account termination."
      pathname="/terms"
      heading="Terms of service"
      updated={LAST_UPDATED}
    >
      <h2>1. Acceptance</h2>
      <p>
        By using the AlgoInsight website or app you agree to these terms and to our{" "}
        <a href="/privacy">privacy policy</a> and <a href="/disclaimer">disclaimer</a>. If you do not agree, do not
        use the service.
      </p>

      <h2>2. Eligibility</h2>
      <p>
        You must be at least 13 years old (or older where your country requires it) and legally able to enter into
        this agreement. You are responsible for complying with the laws of your jurisdiction.
      </p>

      <h2>3. What the service is</h2>
      <p>
        AlgoInsight provides market data, charts, educational material, observational AI commentary, backtesting and
        a paper-trading simulator using virtual capital. It is not a broker, exchange, adviser or portfolio manager.
        No real order is ever placed and no real money is ever held.
      </p>

      <h2>4. Virtual capital and credits</h2>
      <p>
        Simulated balances, positions, profit and loss, experience points, achievements and feature credits have no
        monetary value, cannot be exchanged for money, and may be reset or adjusted where we detect a defect or
        abuse. Feature credits refresh according to the plan in force at the time.
      </p>

      <h2>5. Acceptable use</h2>
      <ul>
        <li>Do not scrape, resell or redistribute our data or content in bulk.</li>
        <li>Do not attempt to bypass credit limits, subscription checks, rate limits or authentication.</li>
        <li>Do not upload unlawful content, or use the service to give investment advice to others as if it were ours.</li>
        <li>Do not interfere with the service's operation or other users' accounts.</li>
      </ul>

      <h2>6. Subscriptions, billing and refunds</h2>
      <p>
        Paid plans are billed through the app store or payment processor you purchased from, renew automatically
        until cancelled, and can be cancelled at any time in the store account that holds the subscription. Refunds
        follow the policy of that store or processor; where we can help, write to{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Prices and plan contents may change with notice.
      </p>

      <h2>7. Third-party data and services</h2>
      <p>
        Market data, sign-in, advertising, payments and AI models are supplied by third parties on their own terms.
        We are not responsible for their availability or accuracy, and outages on their side can interrupt features
        here.
      </p>

      <h2>8. Intellectual property</h2>
      <p>
        The AlgoInsight name, logo, interface, written content and software are ours or our licensors'. You may read
        and share pages with attribution and a link, but may not copy the service or use our brand as your own.
        Market data remains the property of the originating provider.
      </p>

      <h2>9. No advice, no liability for losses</h2>
      <p>
        Nothing on AlgoInsight is investment advice. To the maximum extent permitted by law we exclude liability for
        trading or investment losses, for lost profits, and for indirect or consequential damages, and our total
        liability is limited to the amount you paid us in the twelve months before the claim.
      </p>

      <h2>10. Availability and changes</h2>
      <p>
        The service is provided as-is, without a guarantee of uninterrupted availability. We may add, change or
        withdraw features, and may update these terms; continued use after a change means acceptance.
      </p>

      <h2>11. Termination</h2>
      <p>
        You may delete your account at any time. We may suspend or terminate an account that breaches these terms or
        harms other users or the service. You can request deletion of your data as described in the privacy policy.
      </p>

      <h2>12. Governing law</h2>
      <p>
        These terms are governed by the laws of India, and the courts of India have exclusive jurisdiction, except
        where mandatory local consumer law gives you other rights.
      </p>
    </Policy>
  );
}
