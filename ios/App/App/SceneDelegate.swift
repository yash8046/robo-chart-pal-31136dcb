import UIKit
import Capacitor

/**
 * SceneDelegate
 *
 * Apps built with the iOS 27 SDK must adopt the UIScene lifecycle; without a
 * UIApplicationSceneManifest UIKit traps at launch inside
 * `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`
 * (EXC_BREAKPOINT on the first scene creation — build 81 crash reports).
 *
 * The window and MainViewController still come from Main.storyboard (set via
 * UISceneStoryboardFile in Info.plist). URL / universal-link callbacks moved
 * from the app delegate to the scene, so they are forwarded to Capacitor's
 * ApplicationDelegateProxy exactly as AppDelegate did before (App plugin
 * `appUrlOpen` and `getLaunchUrl` keep working, including cold starts).
 */
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard scene is UIWindowScene else { return }
        // Plugins that still look up `UIApplication.shared.delegate?.window`
        // keep resolving the real window.
        (UIApplication.shared.delegate as? AppDelegate)?.window = window

        // Cold start via deep link / universal link.
        if let url = connectionOptions.urlContexts.first?.url {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
        }
        if let activity = connectionOptions.userActivities.first {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        guard let context = URLContexts.first else { return }
        var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
        if let source = context.options.sourceApplication {
            options[.sourceApplication] = source
        }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: options)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        StartupTraceLog.mark("App became active")
    }
}
