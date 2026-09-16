# Make algoinsight.in AdSense-ready

Goal: every public stock/crypto page is reachable, readable without JavaScript, genuinely useful, and the site carries all the trust pages AdSense reviewers look for.

## Why it was rejected before (what I found)

1. **The pages are invisible to Google's reviewer.** Static page generation is switched off (`postbuild` prints "SEO prerender disabled"), so a visitor or reviewer without JavaScript sees an empty shell on all 995 pages.
2. **The homepage is the app, not a website.** `algoinsight.in/` loads the sign-in app surface, not a real content homepage. Reviewers judge the homepage first.
3. **No links into the 995 pages.** They only exist in the sitemap. There is no browsable index a human can click through.
4. **Every page is built from the same template sentences.** Google calls this "scaled content" and rejects it, even when the numbers differ.
5. **Missing trust pages.** No About, no Contact, no editorial/AI-content policy, no visible authorship or update dates. Privacy, Terms and Disclaimer exist but are not linked from public pages.
6. **No `ads.txt`** and no cookie/consent notice for EU traffic.

## What I will do

### 1. Turn the pages back on as real HTML
- Re-enable static generation for all 995 URLs at build time, with a safe fallback so a failure never breaks a deploy.
- Add a build check that fails loudly if a page renders with too little text, so thin pages never ship.

### 2. Give the site a real homepage and navigation
- `algoinsight.in/` becomes a content homepage (what the site is, what you can research, links into the markets) with a clear button into the app. The app itself stays exactly where it is.
- Add browsable directory pages: all Indian stocks, all US stocks, all crypto, ETFs, indices, sectors, indicators, strategies — paginated A-Z lists, so every one of the 995 pages is reachable by clicking.
- Footer on every public page: About, Contact, Privacy, Terms, Disclaimer, Editorial & AI policy, sitemap.

### 3. Make each page genuinely worth reading
- Rewrite the page bodies so wording varies by asset type, region, exchange, sector, market-cap band and volatility instead of one fixed script.
- Add per-asset substance: sector peers, exchange trading hours and holidays, 52-week context, what actually moves this asset, how to read its chart, and 5-8 asset-specific questions and answers.
- Keep the non-advisory compliance rules exactly as they are (bias language only, no buy/sell, disclaimers on every page).
- Any asset with no real market data gets marked "not indexed" and dropped from the sitemap instead of publishing an empty page.

### 4. Trust and policy pages
- New **About** page: who runs AlgoInsight, what the data sources are, contact address.
- New **Contact** page with hello@algoinsight.in and a form.
- New **Editorial & AI content policy**: how pages are produced, that data is machine-assembled from market feeds, how corrections are handled.
- Add a visible "Data as of <date>" and source credit on every asset page.

### 5. AdSense mechanics
- Add `public/ads.txt` with your publisher line (I need your AdSense publisher ID for this).
- Add a cookie/consent notice covering ads and analytics.
- Reserve ad slots in the layout so ads never sit above the content or inside navigation, and never on the sign-in screen — the placements that trigger policy rejections.
- Verify: no ad code on empty pages, no ads before content, mobile layout has no accidental clicks.

### 6. Verification before I report done
- Crawl every sitemap URL with JavaScript disabled and confirm real text, one H1, unique title and description, and no error page.
- Confirm word count and uniqueness thresholds per page.
- Confirm all 995 pages are reachable by clicking from the homepage.
- Re-run the SEO review and Search Console submission.

## What I need from you

- Your AdSense publisher ID (`pub-…`) for `ads.txt`.
- A short "about us" line: your name or company, city, and the year AlgoInsight started.
- Whether a business/support phone number can be listed (optional but helps).

## Notes on scale

Trimming is safer than volume: if some assets have no meaningful data, I will exclude them rather than publish filler. The final count may land under 995, and that is better for approval.
