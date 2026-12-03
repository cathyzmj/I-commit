import SwiftUI

@main
struct ICommitApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate // push address (Push.swift)
    @StateObject private var web = WebController()

    init() { _ = Reminders.shared } // ready before launch finishes, so a tapped notification is received

    var body: some Scene {
        WindowGroup {
            WebContainer(controller: web)
                .ignoresSafeArea(.container, edges: [.bottom, .horizontal]) // scrolls under the home bar, not the clock
                .ignoresSafeArea(.keyboard) // the page moves its own fields above the keyboard
                .background((web.night ? Color(red: 0.094, green: 0.125, blue: 0.169) : Color(red: 0.863, green: 0.937, blue: 0.914)).ignoresSafeArea()) // the app's theme colour (dark in night mode)
                .preferredColorScheme(web.night ? .dark : nil) // white clock on the dark strip
                .onOpenURL { web.open($0) } // commitments://today etc. (from the widget)
        }
    }
}

struct WebContainer: UIViewRepresentable {
    let controller: WebController
    func makeUIView(context: Context) -> UIView { controller.webView }
    func updateUIView(_ view: UIView, context: Context) {}
}
