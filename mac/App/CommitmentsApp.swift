import SwiftUI

@main
struct CommitmentsApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var web = WebController()
    @AppStorage(DeskPet.key) private var petOn = true

    var body: some Scene {
        Window("I Commit!", id: "main") {
            WebContainer(controller: web)
                .background(DeskPetStarter(web: web))
                .frame(minWidth: 420, minHeight: 560)
                .onOpenURL { web.open($0) } // commitments://today etc. (from the widget)
        }
        .defaultSize(width: 1100, height: 780)
        .commands {
            CommandGroup(replacing: .newItem) {}
            CommandMenu("Pet") {
                Toggle("Show desktop pet", isOn: Binding(get: { petOn }, set: { petOn = $0; DeskPet.shared.apply() }))
                    .keyboardShortcut("p", modifiers: [.command, .shift])
            }
            CommandMenu("Go") {
                Button("Overview") { web.go("home") }.keyboardShortcut("0")
                Button("This week") { web.go("plan") }.keyboardShortcut("1")
                Button("Calendar") { web.go("cal") }.keyboardShortcut("2")
                Button("Routine") { web.go("routine") }.keyboardShortcut("3")
                Button("Academics") { web.go("academics") }.keyboardShortcut("4")
                Button("Applications") { web.go("apps") }.keyboardShortcut("5")
                Button("Projects") { web.go("gallery") }.keyboardShortcut("6")
                Button("Grow a tree") { web.go("buddy") }.keyboardShortcut("7")
                Divider()
                Button("Reload") { web.reload() }.keyboardShortcut("r")
            }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    // With the desktop pet on, closing the window leaves the pet (and the app) running. Without it, closing
    // the window quits; the widget reopens it when clicked.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !(DeskPet.enabled && DeskPet.shared.hasPets) }
}

struct WebContainer: NSViewRepresentable {
    let controller: WebController
    func makeNSView(context: Context) -> NSView { controller.webView }
    func updateNSView(_ nsView: NSView, context: Context) {}
}
