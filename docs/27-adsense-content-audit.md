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
