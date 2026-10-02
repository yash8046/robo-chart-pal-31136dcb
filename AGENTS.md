# Project Architecture Rules

- Native splash auto-hide stays disabled; React releases the solid native shield only after its matching splash surface paints, preventing cold-start flashes.- Android 12+ launch themes must set windowSplashScreenAnimatedIcon to the transparent drawable; omitting it makes the system draw the launcher icon (duplicate cold-start logo).
