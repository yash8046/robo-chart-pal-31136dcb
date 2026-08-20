---
description: "Brand assets shipped by the Algo Insight design system (logos, icons, illustrations, photography, fonts, videos) with exact import paths. Read before adding any logo, icon, illustration, image, video, or font to the app: use these real assets instead of placeholders, stock photos, or generated images."
---

# Algo Insight — Assets

These files are copied into `src/design-system/{slug}/assets/` in this project — never generate, placeholder, or substitute an asset that exists here.

Raw files import directly, e.g. `import logo from "@/design-system/{slug}/assets/logos/logo.svg"`.
R2 pointer files (`.asset.json`) are imported as JSON — use the `url` property, e.g. `import hero from "@/design-system/{slug}/assets/hero.png.asset.json"` then `<img src={hero.url} />`.
The full machine-readable catalog lives in this library's `design-system.json` (`assets` array).

## Logos

- `@/design-system/{slug}/assets/airtel_logo.png` (png)
- `@/design-system/{slug}/assets/amazon_logo.png` (png)
- `@/design-system/{slug}/assets/infosys_logo.png` (png)
- `@/design-system/{slug}/assets/kotak_logo.png` (png)
- `@/design-system/{slug}/assets/logo-asianpaints.png.asset.json` (png, R2 pointer)
- `@/design-system/{slug}/assets/logo-nestle.png.asset.json` (png, R2 pointer)
- `@/design-system/{slug}/assets/logos/abcapital.png` (png)
- `@/design-system/{slug}/assets/logos/axisbank.png` (png)
- `@/design-system/{slug}/assets/logos/bosch.png` (png)
- `@/design-system/{slug}/assets/logos/icicibank.png` (png)
- `@/design-system/{slug}/assets/logos/irmenergy.png` (png)
- `@/design-system/{slug}/assets/logos/lt.png` (png)
- `@/design-system/{slug}/assets/logos/olaelec.png` (png)
- `@/design-system/{slug}/assets/logos/sylph.png` (png)
- `@/design-system/{slug}/assets/logos/tatacomm.png` (png)
- `@/design-system/{slug}/assets/logos/tvselect.png` (png)
- `@/design-system/{slug}/assets/logos/waareeener.png` (png)
- `@/design-system/{slug}/assets/ntpc_logo.png` (png)
- `@/design-system/{slug}/assets/nvidia_logo.png` (png)
- `@/design-system/{slug}/assets/reliance_logo.png` (png)
- `@/design-system/{slug}/assets/tatamotors_logo.png` (png)
- `@/design-system/{slug}/assets/tcs_logo.png` (png)
- `@/design-system/{slug}/assets/titan_logo.png` (png)

## Images

- `@/design-system/{slug}/assets/landing-screen-ai.jpg` (jpg)
- `@/design-system/{slug}/assets/landing-screen-ai.png` (png)
- `@/design-system/{slug}/assets/landing-screen-chart.jpg` (jpg)
- `@/design-system/{slug}/assets/landing-screen-chart.png` (png)
- `@/design-system/{slug}/assets/landing-screen-portfolio.jpg` (jpg)
- `@/design-system/{slug}/assets/landing-screen-portfolio.png` (png)
- `@/design-system/{slug}/assets/metal-gold.jpg` (jpg)
- `@/design-system/{slug}/assets/metal-palladium.jpg` (jpg)
- `@/design-system/{slug}/assets/metal-platinum.jpg` (jpg)
- `@/design-system/{slug}/assets/metal-silver.jpg` (jpg)
- `@/design-system/{slug}/assets/splash_foreground.png` (png)

