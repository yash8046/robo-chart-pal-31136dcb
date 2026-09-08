import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // The app's own light/dark choice must win over the system appearance
        // from the very first app-owned frame. The window already exists here
        // (Main.storyboard), so overriding it now happens BEFORE anything is
        // rendered by the app itself.
        applyPersistedThemeToWindows()

        // Firebase must be configured BEFORE the Capacitor bridge loads the

        // @capacitor-firebase/* plugins (they call FirebaseApp.configure()
        // themselves when no default app exists, which traps if the plist is
        // absent). Same Firebase project as Android: algo-insight-1049f.
        // Resolved dynamically so the App target needs no direct SPM
        // dependency on FirebaseCore (it ships transitively with the plugins).
        StartupTraceLog.mark("AppDelegate initialized")
        configureFirebaseIfAvailable()
        StartupTraceLog.mark("Firebase initialized")

        // Google Mobile Ads is started OFF the launch critical path. It is
        // fire-and-forget: nothing in the app waits on it, so a slow/failing
        // ads SDK can never delay or blank the WebView.
        DispatchQueue.main.async { AdsBootstrap.shared.start() }

        return true
    }

    /// Forces every native window to the theme the user picked in the app
    /// (light / dark), falling back to the system appearance for "system".
    func applyPersistedThemeToWindows() {
        let style = ThemePrefsPlugin.resolvedStyle()
        var windows: [UIWindow] = []
        if let window = window { windows.append(window) }
        windows.append(contentsOf: UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows })
        for window in windows {
            window.overrideUserInterfaceStyle = style
            window.backgroundColor = ThemePrefsPlugin.backgroundColor(for: window.traitCollection)
        }
    }

    private func configureFirebaseIfAvailable() {

        guard let firAppClass = NSClassFromString("FIRApp") as AnyObject? else { return }
        // Already configured (e.g. by a plugin) — nothing to do.
        if firAppClass.perform(NSSelectorFromString("defaultApp"))?.takeUnretainedValue() != nil { return }
        if Bundle.main.url(forResource: "GoogleService-Info", withExtension: "plist") != nil {
            _ = firAppClass.perform(NSSelectorFromString("configure"))
            return
        }

        // ── No plist: configure a placeholder app so the bridge can boot ──
        // Every @capacitor-firebase/* plugin calls FirebaseApp.configure() from
        // its load() the moment the Capacitor bridge registers it. Without a
        // plist that raises an uncatchable Objective-C exception, which killed
        // the app at launch (black screen, dyld frame in the debugger).
        // Registering a syntactically valid placeholder app keeps that call a
        // no-op: Firebase features stay dead, but the app launches and every
        // non-Firebase feature works.
        NSLog("[AlgoInsight] GoogleService-Info.plist is missing from the App target. "
            + "Firebase (push, analytics, native Google sign-in) is DISABLED. "
            + "Register an iOS app with bundle ID com.algo.insight in Firebase project "
            + "algo-insight-1049f, download GoogleService-Info.plist and add it to ios/App/App/.")

        guard let optionsClass = NSClassFromString("FIROptions") as? NSObject.Type else { return }
        let sel = NSSelectorFromString("initWithGoogleAppID:GCMSenderID:")
        guard optionsClass.instancesRespond(to: sel) else { return }
        let options = optionsClass.init()
        guard let configured = (options as AnyObject).perform(
            sel,
            with: "1:824601819203:ios:0000000000000000000000",
            with: "824601819203"
        )?.takeUnretainedValue() as? NSObject else { return }
        configured.setValue("AIzaSyDXTbcv7IJ6z3xfu1rceCxtkN9o63CelEE", forKey: "APIKey")
        configured.setValue("algo-insight-1049f", forKey: "projectID")
        configured.setValue(Bundle.main.bundleIdentifier ?? "com.algo.insight", forKey: "bundleID")
        _ = (firAppClass as AnyObject).perform(
            NSSelectorFromString("configureWithOptions:"),
            with: configured
        )
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // The system appearance can flip while the app is backgrounded; the
        // user's app-level choice must still win when it comes back.
        applyPersistedThemeToWindows()
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive.
        applyPersistedThemeToWindows()
        StartupTraceLog.mark("App became active")
    }


    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        // Forward the APNs token to @capacitor/push-notifications so the JS
        // 'registration' listener fires and the device token gets persisted.
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
