# Fix iOS cold-start theme and Google sign-in

## Goal
Make iOS cold-start handoff follow the user's saved light/dark/system choice as closely as iOS permits, and fix native Google sign-in without changing Android.

## Changes
- Add an iOS `ThemePrefs` bridge backed by native preferences and connect the existing theme selection to it.
- Apply the saved theme to the iOS app window and WebView before web content appears, and reapply it when the app returns to the foreground.
- Keep the native launch storyboard icon-free and system light/dark aware. Apple renders this static frame before app code runs, so only the immediately following native frame can honor an app-specific override.
- Configure the iOS Google SDK with the iOS client for the callback and the existing web client for the ID-token audience accepted by the authentication backend.
- Add a repeatable iOS sync patch so dependency reinstalls do not undo the Google audience fix.
- Keep Android authentication, theme handling, and configuration unchanged.

## Validation
- Check plist/storyboard structure and native project membership.
- Verify the theme bridge is registered and called on iOS.
- Verify the Google SDK uses separate iOS callback and server audience client IDs.
- Run focused checks available in the project.
