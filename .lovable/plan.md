# Centralized AlgoInsight Branding and iOS Cold Launch

## Goal
Apply a reusable `AlgoInsight` wordmark everywhere the product name is presented as branding, while preserving ordinary copy, metadata, accessibility text, and legal wording. Remove all native iOS cold-launch artwork and use a solid system-resolved white/black surface before the existing branded in-app splash appears.

## Changes
- Add one reusable `BrandWordmark` component that always renders `Algo` and `Insight` together with no space, bold clean sans-serif typography, near-black `Algo`, and the approved teal accent for `Insight`.
- Add semantic wordmark color tokens so light and dark rendering remains readable: the requested near-black in light mode and a theme-safe light foreground in dark mode, with the teal accent retained.
- Replace user-visible standalone brand headings/labels across app navigation, authentication, onboarding, settings/profile/about, splash, empty/loading states, and SEO page chrome with the shared component. Leave sentences, legal copy, page metadata, logs, and image alt text as plain text.
- Change the iOS native launch storyboard from the branded `Splash` image view to a plain root view using the system background color. This produces solid white in light appearance and solid black in dark appearance on real cold launches, with no icon, text, spinner, gradient, or animation.
- Keep the existing React/Capacitor branded splash and all Android launch behavior unchanged.

## Validation
- Search for remaining standalone visual wordmarks and confirm they are intentional prose/metadata rather than branding.
- Run focused checks and inspect the login/home branding in both light and dark themes.
- Parse the iOS storyboard and verify it contains no launch image reference and uses the system dynamic background.
