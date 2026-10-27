# AlgoInsight AdSense audit — read-only findings before remediation

Date: 2026-10-27. No Googlebot, indexing, traffic or AdSense verdict verified.

## Coverage and classification

20 distinct website URLs inspected in the published browser: all 8 sitemap pages plus 12 representative retired destinations (4 linked menu destinations and 8 asset/indicator/strategy/sub-analysis examples). All returned HTTP 200 and rendered without uncaught page errors. This is NOT a crawl of every historical URL, hash-app page or query variation. Separate initial-HTML checks covered the 8 core pages, robots and sitemap. Main-content word counts exclude menus/footer and are descriptive, not thresholds. See attached CSV.

A = useful complete explanation or functionality; B = useful but incomplete or misleading context; C = thin/repetitive primary material; D = technically incomplete user destination. Core pages: 7 B, Learn C. The 12 removed-route samples are D destinations, not 12 new content-quality failures. No published standalone Learn articles exist. Home is useful product content, not independent asset research. All core pages share navigation and disclosure; Learn repeats About. No automated plagiarism/authorship judgment made.

## Confirmed priority findings

1. Four main menu links (India, US Market, Crypto, Directory) lead to intentionally removed pages.
2. Learn promises indicator guides but contains only planned topics and generic workflow.
3. Every rendered page has two canonical links: static homepage plus route canonical. Initial HTML has no page-specific text; all 8 routes serve an empty root and the same homepage head.
4. Homepage/About/editorial copy still describes retired automatic per-asset pages and unsupported rolling human review. Fee/slippage disclosures contradict actual fee engine and configurable backtest costs.
5. Website schema advertises a /search endpoint that is not implemented. Article timestamps are generated on render, not sourced from content changes.
6. Cookie selection is written locally but is not consumed by the AdSense loader. index.html loads AdSense before the choice. No certified consent-management integration verified. Treat regional consent compliance as unresolved, not fixed by notice text.
7. Prior audits found Apple URL unavailable; recheck needed. Official badge assets have preview proxy limitations; no assumption that all broken images are live failures.

## Infrastructure and data

Sitemap has 8 core URLs, without invented lastmod. Robots allows crawling. Native CAP_BUILD compile guard excludes public website imports; obsolete prerender pipeline remains disabled. Legacy content helpers still exist but have no active asset-page routes. Read-only database: seo_pages has 114 rows marked indexable; these do not drive current router/sitemap. Quote cache: 33 rows, latest 2026-10-27 02:44:27 UTC; AI cache: 3 rows. No user records used or published. No database or scheduled-function changes authorized by this website cleanup.

## Prioritized implementation

Repair broken navigation, replace Learn roadmap with a few self-contained worked lessons on the existing URL, clarify real data/AI/trade methods in existing trust pages, remove duplicate static canonical and unsupported schema claims. Preserve all 8 routes, noindex retirement, sitemap mechanism, brand/theme, app, native packaging, ads identifiers and Search Console files. Add deterministic content-review checks (duplicate/near-duplicate/empty-section evidence only); unsupported claims and numerical provenance require human review, not a fabricated automatic fact checker.

## Deferred recommendations and limitations

Initial HTML needs server rendering or a separately approved web-only rendering strategy; do not reactivate the removed bulk pipeline. HTTP 404/410 needs hosting support; current removal screen is HTTP 200. Cookie/ad consent enforcement and certified CMP where required need a focused configuration review. Owner/operator details, response SLA, contact delivery, jurisdiction-specific legal terms and data-provider rights need owner/legal confirmation. Private research has unresolved integrity limitations and is not publishable here without consent and reconstruction validation. No public stock/crypto/ETF/index pages will be restored without a separately reviewed independent-value case. Search demand and traffic priorities have not been measured; education below is product-need-driven, not keyword-volume-driven.

No publication, Search Console submission or AdSense reapplication was performed. Improvements cannot guarantee approval.

## Completed remediation and final report

- **Coverage:** 20 distinct URLs audited before edits, including all 8 sitemap routes and 12 retired samples. All rendered successfully; none inaccessible in that sample. This is not all historical URLs. Post-edit browser verification covered all 8 retained routes plus 2 retired samples and the public-to-app entry.
- **Pages improved:** 5 main-content pages: `/`, `/learn`, `/about`, `/contact`, `/editorial-policy`, plus corrected practice-cost disclosure on `/disclaimer` (6 total). Shared navigation/schema/canonical corrections apply across all 8 core pages. Privacy and Terms content was preserved, not legally revalidated.
- **Technical defect groups corrected:** 4 — four retired header links replaced with live destinations; duplicate rendered canonicals removed; nonexistent schema search action removed; render-time article dates removed. The empty initial HTML and HTTP-200 removal response remain unresolved; the composite canonical/rendering finding is only partially corrected.
- **Content issue groups corrected:** 4 — Learn placeholders replaced; obsolete per-asset/human-review claims corrected; inaccurate cost/slippage statements corrected; unsupported response SLA and overly broad free/real-money claims clarified. No automatic plagiarism or authorship judgment made.
- **Existing articles retained:** 0 active standalone educational/research articles existed in the routed website. All 8 core pages retained, and existing useful product and policy material preserved. No deleted asset articles restored.
- **New articles:** 0 new standalone URLs; 3 self-contained educational lesson sections added to `/learn` with labelled hypothetical arithmetic, caveats and source links.
- **Editorial tooling:** `bun scripts/review-website-content.ts <pages.json>` accepts structured pages/sections and flags repeated/near-repeated substantial passages, empty sections, untraced numbers and market data without observation time. This is offline triage, not a live-site fact checker, verified citation system or automatic publication gate. Shared short disclosures are not treated as independent-value proof or automatic duplication failures.
- **SEO changes:** more accurate homepage fallback and per-page titles/descriptions; route-owned self-canonicals; removed unsupported SearchAction and unsourced article dates. No route, robots, sitemap, lastmod mechanism, llms.txt, Search Console file or indexing-directive changes. All 8 retained pages remain indexable; retirement remains noindex. These source changes reach the published domain only on the next publish.
- **Verification:** 13 targeted tests passed (content evidence triage/schema, store URLs and native packaging). Browser: one correct self-canonical on all 10 checked routes, current menu destinations, working Learn anchor and app CTA, no uncaught page errors. Learn was checked at 390 and 1280 pixels in both themes with no horizontal overflow; screenshots inspected for readability. Native compile guard tested, not a new native device/release validation. The central public flow needs no session; trading/auth was not re-tested because this task did not change it.
- **Sources:** three Fidelity indicator guides and FINRA Rule 2214 returned HTTP 200. Investor.gov fee page returned HTTP 403 to this audit client, so its current body remains unverified here; retained as a source-context link for the general fees principle, not evidence of an observed market result. Arithmetic is hypothetical and independently checkable.

### Remaining high-priority work before an AdSense review

1. Resolve ad consent enforcement and any required certified consent-management configuration. The existing notice must not be treated as proof that ads wait for permission.
2. Approve a web-only rendering/hosting approach for meaningful initial HTML and real removed-page HTTP status. Do not restore the retired bulk prerender pipeline. Googlebot/indexing and per-route non-JavaScript social previews remain unverified.
3. Confirm operator identity, provider-use rights, contact delivery and legal/privacy terms. The Apple listing still returned HTTP 404; obtain its real published URL. Badge rendering through the preview asset proxy is not a reliable live availability verdict.
4. Review educational source text and policy accuracy manually, then publish the corrected site when ready. Check the live HTML after publishing; do not assume preview changes are already live.
5. Check verified Search Console indexing and traffic when separately authorised; prioritisation here used confirmed product/content defects, not measured keyword volumes. Only then consider requesting another AdSense review; no approval guarantee is possible.

Private research material was not published or reconstructed. Database content and scheduled generation were unchanged. The SEO Review skill shaped the distinction between source/browser evidence and scan/indexing verdicts; no new scan was requested or findings marked passing.
