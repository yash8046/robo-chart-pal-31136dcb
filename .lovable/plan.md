# Fix iOS AdMob native-ad validation

## Scope
Fix the two iOS AdMob Native Ad Validator warnings without changing the existing ad appearance or Android behavior.

## Implementation
1. Keep the native overlay at its full stable ad height while scrolling; stop resizing its outer frame from `clipTop`/`clipBottom`.
2. Hide the complete native ad when the available visible region cannot safely contain the full layout, then restore it at its unchanged size when the slot is valid again.
3. Give `GADMediaView` explicit aspect-ratio-preserving constraints with a hard minimum of 120pt × 120pt and strong compression resistance.
4. Constrain the full asset stack on every edge inside `GADNativeAdView`, including icon, headline, body, media, and CTA, and enable clipping at both wrapper and native-ad-view levels.
5. Ensure optional hidden assets do not produce invalid layout expansion, while preserving existing fonts, colors, spacing, and CTA styling.
6. Add focused static regression tests for the minimum media size, containment constraints, and non-compressing scroll geometry.

## Root cause to address
- The plugin currently shortens the entire native ad frame when top/bottom clipping changes during scrolling. Auto Layout then compresses the vertical stack, allowing `GADMediaView` below 120pt.
- The asset stack has only a `bottomAnchor <=` constraint and no explicit media dimensions. Under a shortened host frame, arranged subviews can retain frames beyond the `GADNativeAdView` bounds, triggering the outside-assets warning.

## Verification
- Run focused tests and TypeScript checks.
- Inspect the final iOS hierarchy and frame calculations to confirm the media view never drops below 120pt and registered assets remain bounded by `GADNativeAdView`.
- Android code and the visual design remain unchanged. Physical iPhone validator verification will still require a rebuilt iOS app.
