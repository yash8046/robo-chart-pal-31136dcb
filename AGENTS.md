# Project Architecture Rules

- Native splash auto-hide stays disabled; React releases the solid native shield only after its matching splash surface paints, preventing cold-start flashes.- Android 12+ launch themes must set windowSplashScreenAnimatedIcon to the transparent drawable; omitting it makes the system draw the launcher icon (duplicate cold-start logo).
- Google Play paid access and monthly refills derive only from Google-confirmed purchase expiry (verified_at + expires_at); unverified purchases stay pending and grant nothing, preventing stored dates from acting as proof of renewal.
- Banner lifecycle never uses timed off-windows; full-screen ads hide (not destroy) native banners; banners load first, open their slot, and show natively only after that layout commits with a non-zero rect, preventing gaps and 60→0→60 flicker.
