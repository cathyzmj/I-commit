import AppKit
import JavaScriptCore
import SwiftUI

/// The desktop pet: your pixel pet in a small see-through window that floats over other apps. Drag it
/// anywhere; double-click it to open I Commit!. It shows a note while Apple Music or Spotify is playing, a
/// heart after a tick and a drop when a task is past its time; it yawns late in the evening and sleeps at
/// night or when the Mac is left alone. It only knows your own day: there's nothing to do with other people.
/// The pictures come from pets.js (the same file the web app draws with), run here without a web page.
@MainActor
final class DeskPet: NSObject {
    static let shared = DeskPet()
    static let key = "deskPet" // the on/off switch (Pet menu)
    static var enabled: Bool { UserDefaults.standard.object(forKey: key) as? Bool ?? true }

    private static let scale: CGFloat = 3
    private static let size = NSSize(width: 42 * scale, height: 40 * scale)

    private weak var web: WebController?
    private var openWindow: (() -> Void)?
    private var panel: NSPanel?
    private let view = PetView(frame: NSRect(origin: .zero, size: DeskPet.size))
    private var timers: [Timer] = []
    private let painter = PetPainter()
    private let born = Date()

    // what the pet reacts to
    private var kind = UserDefaults.standard.string(forKey: "deskPetKind") ?? "cat"
    private var breed = UserDefaults.standard.string(forKey: "deskPetBreed") ?? "calico"
    private var done: Int?
    private var late = false
    private var heartUntil = Date.distantPast
    private var playing = Set<String>() // music apps that say they're playing

    func start(web: WebController, openWindow: @escaping () -> Void) {
        let first = self.web == nil
        self.web = web
        self.openWindow = openWindow
        if first {
            view.scale = Self.scale
            view.onOpen = { [weak self] in self?.openApp() }
            view.onMoved = { [weak self] in self?.savePosition() }
            view.makeMenu = { [weak self] in self?.menu() }
            listenForMusic()
        }
        apply()
    }

    /// Shows or hides the pet to match the switch.
    func apply() {
        guard Self.enabled else {
            panel?.orderOut(nil)
            timers.forEach { $0.invalidate() }
            timers = []
            return
        }
        let panel = self.panel ?? makePanel()
        self.panel = panel
        panel.orderFrontRegardless()
        guard timers.isEmpty else { return }
        timers = [
            Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { _ in MainActor.assumeIsolated { DeskPet.shared.redraw() } },
            Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in MainActor.assumeIsolated { DeskPet.shared.readPage() } },
        ]
        timers.forEach { RunLoop.main.add($0, forMode: .common) } // keep moving while a menu is open or it's dragged
        readPage()
        redraw()
    }

    private func makePanel() -> NSPanel {
        let panel = NSPanel(contentRect: NSRect(origin: savedOrigin(), size: Self.size),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentView = view
        return panel
    }

    // MARK: Where it sits

    private func savedOrigin() -> NSPoint {
        let d = UserDefaults.standard
        if d.object(forKey: "deskPetX") != nil {
            let p = NSPoint(x: d.double(forKey: "deskPetX"), y: d.double(forKey: "deskPetY"))
            let middle = NSPoint(x: p.x + Self.size.width / 2, y: p.y + Self.size.height / 2)
            if NSScreen.screens.contains(where: { $0.frame.contains(middle) }) { return p } // that screen is still there
        }
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        return NSPoint(x: area.maxX - Self.size.width - 40, y: area.minY + 12)
    }

    private func savePosition() {
        guard let origin = panel?.frame.origin else { return }
        UserDefaults.standard.set(Double(origin.x), forKey: "deskPetX")
        UserDefaults.standard.set(Double(origin.y), forKey: "deskPetY")
    }

    // MARK: Opening the app, and the right-click menu

    private func openApp() {
        NSApp.unhide(nil)
        NSApp.windows.filter { $0.isMiniaturized }.forEach { $0.deminiaturize(nil) }
        openWindow?()
        NSApp.activate()
    }

    private func menu() -> NSMenu {
        let menu = NSMenu()
        for (title, action) in [("Open I Commit!", #selector(menuOpen)), ("Hide pet", #selector(menuHide))] {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = self
            menu.addItem(item)
        }
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Quit I Commit!", action: #selector(NSApplication.terminate(_:)), keyEquivalent: ""))
        return menu
    }

    @objc private func menuOpen() { openApp() }
    @objc private func menuHide() {
        UserDefaults.standard.set(false, forKey: Self.key)
        apply()
        openApp() // so the app doesn't linger with nothing on screen; the Pet menu brings the pet back
    }

    // MARK: What it reacts to

    /// Asks the web app which pet you chose and how today is going (petState in app.js).
    private func readPage() {
        let script = "typeof petState === 'function' && typeof state !== 'undefined' && state ? JSON.stringify(petState()) : ''"
        web?.webView.evaluateJavaScript(script) { result, _ in
            guard let json = result as? String, let data = json.data(using: .utf8),
                  let now = try? JSONDecoder().decode(PageState.self, from: data) else { return }
            MainActor.assumeIsolated { DeskPet.shared.take(now) }
        }
    }

    private struct PageState: Decodable { let kind: String, id: String, done: Int, late: Bool }

    private func take(_ now: PageState) {
        if painter.has(now.kind, now.id), (now.kind, now.id) != (kind, breed) {
            (kind, breed) = (now.kind, now.id)
            UserDefaults.standard.set(kind, forKey: "deskPetKind")
            UserDefaults.standard.set(breed, forKey: "deskPetBreed")
        }
        if let before = done, now.done > before { heartUntil = Date().addingTimeInterval(6) }
        done = now.done
        late = now.late
    }

    /// Music and Spotify announce play and pause to the whole Mac. (Music in a web browser isn't announced.)
    private func listenForMusic() {
        let centre = DistributedNotificationCenter.default()
        for name in ["com.apple.Music.playerInfo", "com.spotify.client.PlaybackStateChanged"] {
            centre.addObserver(self, selector: #selector(musicChanged(_:)), name: Notification.Name(name), object: nil, suspensionBehavior: .deliverImmediately)
        }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(appQuit(_:)), name: NSWorkspace.didTerminateApplicationNotification, object: nil)
    }

    @objc private func musicChanged(_ note: Notification) {
        let player = note.name.rawValue.hasPrefix("com.spotify") ? "com.spotify.client" : "com.apple.Music"
        if (note.userInfo?["Player State"] as? String) == "Playing" { playing.insert(player) } else { playing.remove(player) }
    }

    @objc private func appQuit(_ note: Notification) {
        let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
        if let id = app?.bundleIdentifier { playing.remove(id) }
    }

    private func mood() -> (String, String?) {
        if view.dragging { return ("run", nil) }
        if Date() < heartUntil { return ("happy", "heart") }
        let anyInput = CGEventType(rawValue: ~0)!
        if CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: anyInput) > 300 { return ("sleep", nil) }
        let hour = Calendar.current.component(.hour, from: Date())
        let base = hour >= 23 || hour < 6 ? "sleep" : hour >= 21 ? "yawn" : "sit"
        if !playing.isEmpty { return (base == "sleep" ? "sit" : base, "music") }
        if late && base != "sleep" { return (base, "sweat") }
        return (base, nil)
    }

    private func redraw() {
        let (mood, sign) = mood()
        let t = Date().timeIntervalSince(born) * 1000
        guard let grid = painter.grid(kind, breed, mood, t, sign) else { return }
        view.show(grid, mirrored: view.dragging && view.headingLeft)
        view.setAccessibilityLabel("Desktop pet. Double-click to open I Commit!")
    }
}

/// Runs pets.js and hands back its pixels.
@MainActor
private final class PetPainter {
    private let context = JSContext()
    private lazy var pets: JSValue? = {
        guard let url = Bundle.main.url(forResource: "pets", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8) else { NSLog("I Commit: pets.js is missing"); return nil }
        context?.exceptionHandler = { _, error in NSLog("I Commit: pets.js: \(error?.toString() ?? "unknown error")") }
        context?.evaluateScript(source)
        let value = context?.objectForKeyedSubscript("Pets")
        return value?.isUndefined == false ? value : nil
    }()

    func has(_ kind: String, _ id: String) -> Bool {
        pets?.invokeMethod("has", withArguments: [kind, id])?.toBool() ?? false
    }

    /// Rows of colours; nil is see-through.
    func grid(_ kind: String, _ id: String, _ mood: String, _ t: Double, _ sign: String?) -> [[String?]]? {
        let known = has(kind, id) ? (kind, id) : ("cat", "calico")
        let rows = pets?.invokeMethod("grid", withArguments: [known.0, known.1, mood, t, sign ?? ""])?.toArray()
        return rows?.map { row in (row as? [Any])?.map { $0 as? String } ?? [] }
    }
}

/// Draws the pixels, and turns the mouse into dragging, double-clicking and a right-click menu.
final class PetView: NSView {
    var scale: CGFloat = 3
    var onOpen: () -> Void = {}
    var onMoved: () -> Void = {}
    var makeMenu: () -> NSMenu? = { nil }
    private(set) var dragging = false
    private(set) var headingLeft = false
    private var grid: [[String?]] = []
    private var mirrored = false
    private var grab: (mouse: NSPoint, origin: NSPoint)?
    private var colours: [String: NSColor] = [:]

    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .button }
    override func accessibilityPerformPress() -> Bool { onOpen(); return true }

    func show(_ next: [[String?]], mirrored flip: Bool) {
        guard next != grid || flip != mirrored else { return }
        grid = next
        mirrored = flip
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        for (y, row) in grid.enumerated() {
            for (x, name) in row.enumerated() {
                guard let name else { continue }
                colour(name).setFill()
                let column = mirrored ? row.count - 1 - x : x
                NSRect(x: CGFloat(column) * scale, y: CGFloat(y) * scale, width: scale, height: scale).fill()
            }
        }
    }

    private func colour(_ name: String) -> NSColor {
        if let known = colours[name] { return known }
        var hex = String(name.dropFirst())
        if hex.count == 3 { hex = hex.map { "\($0)\($0)" }.joined() }
        let v = UInt32(hex, radix: 16) ?? 0
        let made = NSColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
        colours[name] = made
        return made
    }

    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 { grab = nil; onOpen(); return }
        guard let window else { return }
        grab = (NSEvent.mouseLocation, window.frame.origin)
    }

    override func mouseDragged(with event: NSEvent) {
        guard let grab, let window else { return }
        let mouse = NSEvent.mouseLocation
        let dx = mouse.x - grab.mouse.x, dy = mouse.y - grab.mouse.y
        if !dragging && hypot(dx, dy) < 3 { return }
        dragging = true
        if abs(event.deltaX) > 0.5 { headingLeft = event.deltaX < 0 }
        window.setFrameOrigin(NSPoint(x: grab.origin.x + dx, y: grab.origin.y + dy))
    }

    override func mouseUp(with event: NSEvent) {
        if dragging { onMoved() }
        dragging = false
        grab = nil
    }

    override func rightMouseDown(with event: NSEvent) {
        if let menu = makeMenu() { NSMenu.popUpContextMenu(menu, with: event, for: self) }
    }
}

/// Starts the pet once the main window exists, and remembers how to open that window again.
struct DeskPetStarter: View {
    let web: WebController
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Color.clear.onAppear { DeskPet.shared.start(web: web) { openWindow(id: "main") } }
    }
}
