import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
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

    private func configureFirebaseIfAvailable() {
        guard let firAppClass = NSClassFromString("FIRApp") as AnyObject? else { return }
        // Already configured (e.g. by a plugin) — nothing to do.
        if firAppClass.perform(NSSelectorFromString("defaultApp"))?.takeUnretainedValue() != nil { return }
        guard Bundle.main.url(forResource: "GoogleService-Info", withExtension: "plist") != nil else {
            NSLog("[AlgoInsight] GoogleService-Info.plist is missing from the App target. "
                + "Download it from the Firebase console for the iOS app with bundle ID "
                + "com.algo.insight (project algo-insight-1049f) and add it to ios/App/App/.")
            return
        }
        _ = firAppClass.perform(NSSelectorFromString("configure"))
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
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive.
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
