import AppKit
import SwiftUI

/// The desktop pet: your animal in a small see-through window that floats over other apps. Drag it
/// anywhere; double-click it to open I Commit!. It shows a note while Apple Music or Spotify is playing, a
/// heart after a tick and worry lines when a task is past its time; it sleeps at night or when the Mac is
/// left alone. It only knows your own day: there's nothing to do with other people.
/// The app ships with no pictures. They come from the pet file you loaded in the web app (kept on this Mac
/// as mypets.json in the app's own folder); without one there's no pet.
@MainActor
final class DeskPet: NSObject {
    static let shared = DeskPet()
    static let key = "deskPet" // the on/off switch (Pet menu)
    static var enabled: Bool { UserDefaults.standard.object(forKey: key) as? Bool ?? true }

    private static let size = NSSize(width: 84, height: 84)

    private weak var web: WebController?
    private var openWindow: (() -> Void)?
    private var panel: NSPanel?
    private let view = PetView(frame: NSRect(origin: .zero, size: DeskPet.size))
    private var timers: [Timer] = []
    private let pictures = PetPictures()
    private var offered = "" // the stamp of the saved pet file last handed to the page
    private var fetching = false
    private let born = Date()

    var hasPets: Bool { pictures.pack != nil }

    // what the pet reacts to
    private var chosen = UserDefaults.standard.string(forKey: "deskPetId") ?? ""
    private var done: Int?
    private var late = false
    private var heartUntil = Date.distantPast
    private var playing = Set<String>() // music apps that say they're playing

    func start(web: WebController, openWindow: @escaping () -> Void) {
        let first = self.web == nil
        self.web = web
        self.openWindow = openWindow
        if first {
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
        showIfReady()
        guard timers.isEmpty else { return }
        timers = [
            Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { _ in MainActor.assumeIsolated { DeskPet.shared.redraw() } },
            Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in MainActor.assumeIsolated { DeskPet.shared.readPage() } },
        ]
        timers.forEach { RunLoop.main.add($0, forMode: .common) } // keep moving while a menu is open or it's dragged
        readPage()
        redraw()
    }

    private func showIfReady() {
        if Self.enabled && hasPets { panel?.orderFrontRegardless() } else { panel?.orderOut(nil) }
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

    private struct PageState: Decodable { let ready: Bool, pack: String, id: String, done: Int, late: Bool }

    private func take(_ now: PageState) {
        if !now.id.isEmpty && now.id != chosen {
            chosen = now.id
            UserDefaults.standard.set(chosen, forKey: "deskPetId")
        }
        if let before = done, now.done > before { heartUntil = Date().addingTimeInterval(6) }
        done = now.done
        late = now.late
        guard now.ready else { return }
        if now.pack == "removed" { // you removed the pictures in the app
            if hasPets { pictures.forget(); showIfReady() }
        } else if let saved = pictures.pack?.stamp, now.pack.isEmpty || (Int(now.pack) ?? 0) < (Int(saved) ?? 0) {
            // a fresh page (e.g. after signing out), or one with an older file: give it the file kept on this Mac
            guard offered != saved, let text = pictures.text else { return }
            offered = saved
            web?.webView.callAsyncJavaScript("return await petImport(text)", arguments: ["text": text], in: nil, in: .page, completionHandler: nil)
        } else if !now.pack.isEmpty && now.pack != pictures.pack?.stamp && !fetching { // a newer pet file was loaded in the app
            fetching = true
            web?.webView.evaluateJavaScript("petPackText()") { result, _ in
                MainActor.assumeIsolated {
                    let pet = DeskPet.shared
                    pet.fetching = false
                    if let text = result as? String, pet.pictures.keep(text) { pet.showIfReady() }
                }
            }
        }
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

    private func mood() -> (pose: String, sign: String?) {
        if view.dragging { return ("run", nil) }
        if Date() < heartUntil { return ("sit", "heart") }
        let hour = Calendar.current.component(.hour, from: Date())
        let night = hour >= 23 || hour < 6
        if !playing.isEmpty { return (night ? "sleep" : "sit", Int(Date().timeIntervalSince(born) / 1.3) % 2 == 0 ? "note" : "notes") }
        let anyInput = CGEventType(rawValue: ~0)!
        if night || CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: anyInput) > 300 { return ("sleep", nil) }
        return ("sit", late ? "gloom" : nil)
    }

    private func redraw() {
        guard let pet = pictures.pet(chosen) else { return }
        let (pose, sign) = mood()
        let frames = pet.frames[pose] ?? []
        guard !frames.isEmpty else { return }
        let step = ["sit": 0.6, "run": 0.125, "sleep": 0.8][pose] ?? 0.6 // the same pace as on the progress bar
        let frame = frames[Int(Date().timeIntervalSince(born) / step) % frames.count]
        view.show(frame, mirrored: view.dragging && view.headingLeft, sign: sign.flatMap { pictures.signs[$0] }, signAt: pet.x)
        view.setAccessibilityLabel("Desktop pet. Double-click to open I Commit!")
    }
}

/// The pet file: read from disk, checked, and turned into pictures.
@MainActor
private final class PetPictures {
    struct Pack: Decodable {
        struct Pet: Decodable { let id: String, x: Double, frames: [String: [String]] }
        let stamp: String, pets: [Pet], signs: [String: String]
    }
    struct Pet { let x: CGFloat, frames: [String: [NSImage]] }

    private(set) var pack: Pack?
    private(set) var text: String?
    private(set) var signs: [String: NSImage] = [:]
    private var made: [String: Pet] = [:]

    private static var file: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("mypets.json")
    }

    init() {
        if let saved = try? String(contentsOf: Self.file, encoding: .utf8) { _ = use(saved) }
    }

    /// Uses a pet file from the app and keeps it for next time.
    func keep(_ next: String) -> Bool {
        guard use(next) else { return false }
        try? FileManager.default.createDirectory(at: Self.file.deletingLastPathComponent(), withIntermediateDirectories: true)
        do { try next.write(to: Self.file, atomically: true, encoding: .utf8) } catch { NSLog("I Commit: couldn't keep the pet file: \(error)") }
        return true
    }

    func forget() {
        pack = nil; text = nil; signs = [:]; made = [:]
        try? FileManager.default.removeItem(at: Self.file)
    }

    private func use(_ next: String) -> Bool {
        guard let data = next.data(using: .utf8), let read = try? JSONDecoder().decode(Pack.self, from: data), !read.pets.isEmpty else { return false }
        pack = read; text = next; made = [:]
        signs = read.signs.compactMapValues(Self.picture)
        return true
    }

    func pet(_ id: String) -> Pet? {
        guard let found = pack?.pets.first(where: { $0.id == id }) ?? pack?.pets.first else { return nil }
        if let ready = made[found.id] { return ready }
        let pet = Pet(x: found.x / 2, frames: found.frames.mapValues { $0.compactMap(Self.picture) })
        made[found.id] = pet
        return pet
    }

    private static func picture(_ url: String) -> NSImage? {
        guard url.hasPrefix("data:image/png;base64,"), let data = Data(base64Encoded: String(url.dropFirst(22))),
              let rep = NSBitmapImageRep(data: data) else { return nil }
        let image = NSImage(size: NSSize(width: rep.pixelsWide, height: rep.pixelsHigh))
        image.addRepresentation(rep)
        return image
    }
}

/// Draws the pet, and turns the mouse into dragging, double-clicking and a right-click menu.
final class PetView: NSView {
    var onOpen: () -> Void = {}
    var onMoved: () -> Void = {}
    var makeMenu: () -> NSMenu? = { nil }
    private(set) var dragging = false
    private(set) var headingLeft = false
    private var picture: NSImage?
    private var sign: NSImage?
    private var signAt: CGFloat = 42
    private var mirrored = false
    private var grab: (mouse: NSPoint, origin: NSPoint)?

    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .button }
    override func accessibilityPerformPress() -> Bool { onOpen(); return true }

    func show(_ next: NSImage, mirrored flip: Bool, sign nextSign: NSImage?, signAt x: CGFloat) {
        guard next !== picture || nextSign !== sign || flip != mirrored else { return }
        (picture, mirrored, sign, signAt) = (next, flip, nextSign, x)
        needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let picture else { return }
        NSGraphicsContext.saveGraphicsState()
        if mirrored { // running to the left
            let turn = NSAffineTransform()
            turn.translateX(by: bounds.width, yBy: 0)
            turn.scaleX(by: -1, yBy: 1)
            turn.concat()
        }
        picture.draw(in: bounds, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
        NSGraphicsContext.restoreGraphicsState()
        if let sign { // above its head
            let size = NSSize(width: sign.size.width / 2, height: sign.size.height / 2)
            sign.draw(in: NSRect(x: signAt - size.width / 2, y: 1, width: size.width, height: size.height),
                      from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
        }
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
