import UIKit

/// Your buddy's nudges ("From Sam: Hey! I just finished the five things") arrive through Apple's push
/// service. Apple gives this phone an address (device token); the web app saves it against your account
/// (supabase/push.sql), and the server (server/push.mjs) sends to it. Showing them still needs the
/// notification permission the app already asks for.
@MainActor
final class Push {
    static let shared = Push()
    private(set) var token: String?
    /// Set by the web view; called with the address whenever Apple gives one.
    var deliver: ((String, String) -> Void)? { didSet { if let token { deliver?(token, Self.env) } } }

    /// Debug builds from Xcode get Apple's test service; TestFlight and the App Store get the real one.
    static let env: String = {
        #if DEBUG
        return "sandbox"
        #else
        return "production"
        #endif
    }()

    func received(_ data: Data) {
        let hex = data.map { String(format: "%02x", $0) }.joined()
        token = hex
        deliver?(hex, Self.env)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        application.registerForRemoteNotifications() // no prompt: this only asks Apple for the address
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        MainActor.assumeIsolated { Push.shared.received(deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NSLog("I Commit: no push address: \(error)") // e.g. the Simulator without a signed-in Apple ID
    }
}
