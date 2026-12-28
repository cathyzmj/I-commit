#if os(iOS)
import Foundation

/// The shared tree, as the web app last saw it (see treeSnapshot() in app.js).
struct Tree: Codable {
    struct Person: Codable { var n: String; var done: Bool }
    var v: Int
    var day: String // the day this was true, yyyy-MM-dd
    var name: String
    var state: String // seed, growing, wilted or fruit
    var stage: String
    var good: Int
    var of: Int
    var left: Int // missed days it can still take
    var fruit: String // named once it's grown
    var streak: Int
    var goodToday: Bool
    var me: Bool
    var others: [Person]
}

/// tree.json and tree.png in the app group container: the app writes them, the widget reads them.
enum TreeStore {
    private static func url(_ name: String) -> URL? {
        SnapshotStore.fileURL?.deletingLastPathComponent().appendingPathComponent(name)
    }

    static func save(_ json: Data) { write(json, to: url("tree.json")) }
    static func save(picture png: Data) { write(png, to: url("tree.png")) }

    /// Signed out, or no tree any more.
    static func clear() {
        for u in [url("tree.json"), url("tree.png")].compactMap({ $0 }) { try? FileManager.default.removeItem(at: u) }
    }

    static func load() -> Tree? {
        guard let u = url("tree.json"), let data = try? Data(contentsOf: u) else { return nil }
        return try? JSONDecoder().decode(Tree.self, from: data)
    }
    static func picture() -> Data? { url("tree.png").flatMap { try? Data(contentsOf: $0) } }

    private static func write(_ data: Data, to url: URL?) {
        guard let url else { return }
        do { try data.write(to: url, options: .atomic) } catch { NSLog("I Commit: couldn't save the tree for the widget: \(error)") }
    }
}

extension Tree {
    static let sample = Tree(v: 1, day: iso(.now), name: "Grow a tree", state: "growing", stage: "Young tree", good: 4, of: 7,
                             left: 3, fruit: "", streak: 12, goodToday: false, me: true, others: [Person(n: "Sam", done: false)])

    static func iso(_ date: Date) -> String { formatter.string(from: date) }
    private static let formatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    /// The app can only refresh the widget while it's open, so say only what's still certain on `date`.
    enum Freshness { case today, newDay, old }
    func freshness(on date: Date) -> Freshness {
        if day == Self.iso(date) { return .today }
        // The morning after a good day nothing can have been lost: same tree, same streak, a new day to do.
        let before = Calendar.current.date(byAdding: .day, value: -1, to: date) ?? date
        return goodToday && day == Self.iso(before) ? .newDay : .old
    }

    func status(on date: Date) -> String {
        switch freshness(on: date) {
        case .old: return "Open to see today"
        case .newDay: return state == "fruit" ? "A new seed is ready" : "Today’s still open"
        case .today: break
        }
        if state == "fruit" { return "It’s a \(fruit)!" }
        if state == "wilted" { return left == 1 ? "Last day to save it" : "Wilting, finish today" }
        if goodToday { return others.isEmpty ? "Done today" : others.count == 1 ? "Both done today" : "All done today" }
        if state == "seed" && good == 0 { return "Finish today to plant it" }
        let waiting = others.filter { !$0.done }
        if me { return waiting.count == 1 ? "Waiting for \(waiting[0].n)" : "Waiting for the others" }
        if !others.isEmpty && waiting.isEmpty { return "Your turn today" }
        return "Today’s still open"
    }
}
#endif
