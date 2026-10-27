// Public client-rendered trust pages. Native and in-app policy routes remain untouched.

import { SeoLayout } from "./SeoLayout";
import { SeoHead } from "./SeoHead";
import { canonicalUrl } from "@/lib/seo/seoConfig";
import { organizationSchema, breadcrumbSchema, articleSchema } from "@/lib/seo/schema";

const SUPPORT_EMAIL = "hello@algoinsight.in";
const LAST_UPDATED = "September 16, 2026";
const CONTENT_UPDATED = "October 27, 2026";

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
        US equities, ETFs, major indices and cryptocurrency pairs in its app. It exists for one narrow
        purpose: to let people study markets and practise trading decisions without putting real money at risk.
      </p>

      <h2>What AlgoInsight does</h2>
      <ul>
        <li><strong>App research tools</strong> — asset details, available market data, charts and observational AI Insights. This public website provides product information and education; it does not host a catalogue of individual asset articles.</li>
        <li><strong>Charts</strong> — candlestick, line, area and Heikin-Ashi charts from 1-minute to monthly, 60+ drawing tools, indicator overlays on separate scales.</li>
        <li><strong>Paper trading</strong> — a practice portfolio funded with virtual capital, tracking profit and loss against live market prices. No brokerage account, no real orders.</li>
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
        <li>Equity, ETF and index quotes and history: Yahoo Finance through the app’s market-data service.</li>
        <li>Cryptocurrency quotes, history and order-book data: Binance spot-market services.</li>
        <li>Currency conversion: separate exchange-rate feeds and cached rates. Account-region preferences determine the app’s display currency; conversion is not a broker’s executable rate.</li>
        <li>AI Insights: large language models applied to the market data above, constrained to observational language only.</li>
      </ul>
      <p>
        Market data can be delayed or incomplete, and vendors occasionally publish bad values. Unavailable values should not be interpreted as zero. Check the source time and timeframe, and confirm any price independently before using it outside this educational product.
      </p>

      <h2>Product enquiries</h2>
      <p>
        For product questions, corrections and press enquiries, use <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. This page does not claim professional financial credentials or regulatory authorisation for AlgoInsight.
      </p>

      <h2>Website education and app AI Insights</h2>
      <p>
        The website’s Learn lessons use explicit hypothetical examples and linked sources. App AI Insights are generated outputs, not individually reviewed research reports. Read the{" "}
        <a href="/editorial-policy">editorial and AI content policy</a> page, for data limitations, calculation conventions and how to report an error.
      </p>
    </Policy>
  );
}

export function ContactPage() {
  return (
    <Policy
      title="Contact AlgoInsight — Support, Corrections and Press"
      description="Contact AlgoInsight for support, data corrections, billing questions and privacy requests. Include the affected page or asset and avoid sending payment secrets."
      pathname="/contact"
      heading="Contact us"
    >
      <p>
        Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> for support or corrections. Include the relevant page address, asset, timeframe and time of the problem. Do not send passwords, full card numbers or sign-in codes.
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
        Prices in the app come from third-party providers and may lag the exchange. Include the symbol, market, selected timeframe and any displayed data timestamp when reporting a quote. A screenshot can help, but remove private account and payment information first.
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
      description="AlgoInsight methodology: data sources, caching, chart changes, practice costs, backtest assumptions, AI review limitations and correction reporting."
      pathname="/editorial-policy"
      heading="Editorial & AI content policy"
      updated={CONTENT_UPDATED}
    >
      <p>
        This page explains exactly how the content on AlgoInsight is produced, because readers deserve to know what
        they are reading and where the numbers come from.
      </p>

      <h2>1. What is published here</h2>
      <p>This website contains product information, public policies and educational lessons. Historical bulk-generated asset, indicator and strategy articles have been retired; they are not current research reports. Worked examples on Learn are hypothetical and are labelled separately from observed market data. They are not results from customer accounts.</p>

      <h2>2. Market data and freshness</h2>
      <p>The app obtains stock, ETF and index data through Yahoo Finance and crypto quotes and history through Binance spot-market services. Independent requests may use cached responses. A recently opened screen can therefore contain an older quote or completed historical bar. Provider timestamps, when available, describe the observation rather than guaranteeing a live executable price. Data may be delayed, missing, corrected or temporarily unavailable.</p>
      <p>Currency conversion uses exchange-rate feeds and cached rates. Account-region preferences determine display currency. A converted price is a presentation value, not a quoted brokerage exchange rate. Historical price series can differ in corporate-action adjustment, session coverage and available depth; compare like-for-like dates, intervals and units.</p>

      <h2>3. Chart and performance calculations</h2>
      <p>A candle records open, high, low and close for its interval. Unsupported display intervals may aggregate finer provider bars: first open, maximum high, minimum low, last close and summed available volume. Indian and US stock intraday bars align to the relevant trading session; cryptocurrency trades continuously. Missing observations are not evidence of an unchanged price.</p>
      <p>Percentage change is (latest value − reference value) / reference value × 100 for a positive reference. Stock daily change uses the previous close; other selected periods use the period-start open, and intraday change uses the selected candle’s open. Those measures are not the same as an account’s return, which also depends on position size, cash and charges.</p>

      <h2>4. Practice transactions and backtests</h2>
      <p>Practice transactions use server-obtained prices and market-specific practice fees, not real exchange orders. Net realised P&amp;L for an owned position subtracts allocated opening charges and closing charges from quantity times the difference between closing price and average cost. Cost assumptions are simplified; they do not reproduce every broker fee, tax, partial fill or execution delay.</p>
      <p>Backtests apply rules to historical bars with selected commission and slippage assumptions. Review the dates, interval, settings, trade log and drawdown together. Changing the dataset, timing or costs can change the result. Historical tests do not establish future performance. The <a href="/learn#backtests">Learn examples</a> explain the denominators without claiming a market experiment.</p>

      <h2>5. AI output and review limits</h2>
      <p>App AI Insights are model-generated observations based on supplied market context and prompts. Prompt rules require non-advisory BULLISH, BEARISH or NEUTRAL BIAS descriptions, without recommended transactions, targets, stop levels or guaranteed returns. Rules do not make a model infallible or prove that every output complies. Do not assume that an individual AI response has received human review or independently verified every fact.</p>
      <p>Educational content should distinguish sources, assumptions and arithmetic examples, preserve uncertainty and avoid generic asset-specific claims without supporting data. Automated duplicate-text checks can flag material for review; they cannot prove originality, plagiarism, AI authorship or factual accuracy. Public research results require a documented dataset, reproducible method and limitations before publication.</p>

      <h2>6. Corrections and advertising</h2>
      <p>Report errors to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the page address, relevant passage or symbol and time. Corrections should preserve evidence and clarify the affected calculation or claim. No response-time guarantee or completed individual editorial review is implied.</p>
      <p>AlgoInsight offers paid plans and AI credit packs and uses third-party advertising. Advertising is distinct from educational explanations and does not constitute a market-data source, a recommendation or verification of an AI output. Read the <a href="/privacy">privacy policy</a> for advertising and storage disclosures.</p>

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
      updated={CONTENT_UPDATED}
    >
      <h2>1. Educational purpose only</h2>
      <p>
        All content on AlgoInsight — prices, charts, statistics, written analysis, AI Insights, backtests and
        practice trades — is published for education and research. It is general information, not advice, and it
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

      <h2>4. Paper trading uses virtual money</h2>
      <p>
        Every position in AlgoInsight is virtual. No real exchange orders are placed and no brokerage account is connected. Practice trading includes simplified market-specific charges; backtests use configurable cost assumptions. Neither reproduces all fees, taxes, partial fills, execution delays or the psychological pressure of real capital. Practice results do not establish real trading outcomes. Optional plans and AI credit packs are real purchases, not redeemable trading capital.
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
        <li><strong>Product data</strong> — your watchlists, practice positions, saved chart drawings, alerts, preferences (theme, region, currency), credits and subscription status.</li>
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
        <li>Market-data providers for equity and crypto prices — these receive asset requests, not your identity.</li>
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
        paper trading using virtual capital. It is not a broker, exchange, adviser or portfolio manager.
        No real order is ever placed and no real money is ever held.
      </p>

      <h2>4. Virtual capital and credits</h2>
      <p>
        Virtual balances, positions, profit and loss, experience points, achievements and feature credits have no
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
