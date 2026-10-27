# Floating-glass website refinement — 2026-10-27

## Scope and changed files

- `src/pages/seo/SeoLayout.tsx`: centered floating glass header, preserved logo, active navigation, refined utility controls and compact mobile menu with app action.
- `src/pages/seo/SeoHomePage.tsx`: balanced desktop hero with the existing chart and portfolio previews beside the copy; official downloads beneath actions; removed unnecessary CTA arrows.
- `src/styles/website.css`: website-scoped semantic tokens, glass material, architectural spacing, fixed-size typography breakpoints, restrained panel depth and responsive layouts. Native/app colors remain untouched.
- `src/components/landing/ProductPreviews.tsx`: presentation hooks for existing illustrative panels; no new figures or replacement data integration.
- `src/components/landing/StoreLinks.tsx`: official badge images replace homemade artwork; existing destinations preserved.
- `src/assets/app-store-official.svg.asset.json` and `src/assets/google-play-official.png.asset.json`: hosted artwork pointers; no downloaded binaries committed.
- `roadmap.md`: task verification and unresolved listing availability.
- This report; project design preferences also updated.

## Official artwork and destinations

Downloaded unmodified artwork directly from official domains:

- Apple: `https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg` (HTTP 200; original SVG 119.66407 × 40).
- Google: `https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png` (HTTP 200; original PNG 646 × 250).

Badge guidance: Apple's App Store marketing guidelines and Google's Play badge guidelines. Artwork is not recolored, distorted or cropped. Google's supplied transparent clear space is retained; sizing compensates for that space to match visible badge heights.

**Google Play URL found in existing configuration:** `https://play.google.com/store/apps/details?id=com.algo.insight`, HTTP 200 in the independent verification. This is not proof of availability in every region.

**Apple destination remains a blocker:** the supplied `https://apps.apple.com/us/app/algoinsight-ai-stock-crypto/id6808922826` returned HTTP 404. It remains unchanged as requested; a working published listing is required before the Apple download flow can be claimed successful.

## Verification

- Browser layout checks at 375, 768, 1024, 1440, 1920 and 2560 CSS pixels, both themes; no horizontal document overflow. Screenshots reviewed for mobile, tablet, wide desktop and ultrawide composition.
- Both badge images loaded using actual hosted preview asset responses. Local Vite does not serve the `/__l5e/assets-v1/` infrastructure; the local browser test forwarded only those asset requests to the hosted preview. Hosted endpoints returned correct image MIME types and original byte lengths.
- Mobile menu → Learn, main CTA → Learn, keyboard navigation from brand to India, theme switching and app entry `/?app=1#/` verified.
- All eight retained public routes rendered headings and correct canonical URLs: `/`, `/learn`, `/about`, `/contact`, `/editorial-policy`, `/disclaimer`, `/privacy`, `/terms`.
- No browser page errors during final verification. Preview compilation log: build OK.
- `bunx vitest run src/test/storeLinks.test.ts src/test/nativePackaging.test.ts`: 7 tests passed.

## Preserved behavior and limitations

No backend, market-data integration, installed-app behavior, analytics, SEO generation configuration, sitemap or routing changes. Previously retired market/directory pages retain their existing removal behavior; obsolete bulk SEO generation was not resurrected.

The existing landing chart and portfolio components were already illustrative SVG/CSS previews, not live interactive chart widgets. They were reused and remain explicitly labeled Illustrative; no live chart functionality was replaced or newly claimed. Actual app chart interactions were outside this visual refinement.

No publication performed. No physical-device testing or store-install completion claimed. No separate reference screenshot was supplied with this upload; the actual current page was inspected before changing it.