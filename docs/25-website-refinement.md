# Public website refinement — 27 October 2026

## Changed files

- `src/pages/seo/SeoLayout.tsx`: flat aligned header, accessible mobile menu, light/dark control and shared footer downloads.
- `src/pages/seo/SeoHomePage.tsx`: retained headline, concise supplied description, distinct solid/secondary actions, store buttons, no hero radial washes or decorative underline, unframed closing section.
- `src/components/landing/ProductPreviews.tsx`: restrained borders, smaller radii, no hover lift/shadow, clear illustrative labels and virtual-money status.
- `src/components/landing/StoreLinks.tsx`: consistent accessible platform-branded download buttons with safe new-tab attributes.
- `src/lib/storeLinks.ts`: centralized official listing destinations and unchanged web-app fallback.
- `src/styles/website.css`: scoped semantic light/dark tokens, neutral system typography, CTA effects removed and explicit focus outlines.
- `src/test/storeLinks.test.ts`, `src/AGENTS.md`, `roadmap.md`: destination regression tests and scope documentation.

No dependencies, backend, market APIs, trading charts, native routing, global app palette, sitemap, structured-data builders, analytics or metadata files changed. Global reward/loading animations were inspected but not removed: they are outside the landing scope. The unused alternate `LandingPage.tsx` was not redesigned.

## Verification

Both themes were inspected at 360, 390, 768, 1024, 1440 and 1920 CSS pixels. All twelve viewport checks showed no document overflow or page errors. Primary/secondary CTAs have no animation, background gradient or shadow, including primary hover. Mobile menu → Learn and desktop primary → Learn worked. Theme switching and the established `/?app=1#/` app entry worked. Reduced-motion mode kept content visible. Preview compilation is clean; seven store-link/native-packaging regression tests passed.

All eight retained public routes render with their canonical URLs and indexable metadata. The pre-existing India/US/Crypto/Directory navigation destinations still render the retired noindex screen; preserving their destinations did not restore removed SEO content. This limitation is not a new routing regression and these links should not be described as functioning market-directory pages.

The chart, portfolio, insight and backtest panels were already static SVG/HTML illustrations, not live functional chart widgets. Their existing illustrative values were retained; they are now explicitly labelled Illustrative. No data was fabricated or connected merely for the redesign. Native package tests confirm the website exclusion remains intact.

## Store verification limitation

Google Play returned HTTP 200 for the existing `com.algo.insight` listing. The exact user-supplied App Store URL returned HTTP 404. It remains the requested destination rather than silently substituting another app ID or claiming regional availability. A working published Apple listing must be supplied/confirmed before claiming that download flow works. No store configuration value is missing.

No website publish was performed. Full physical-device/store-install testing and full-page automated contrast certification were not performed.