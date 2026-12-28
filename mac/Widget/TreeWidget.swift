#if os(iOS)
import SwiftUI
import UIKit
import WidgetKit

/// "Grow a tree": the tree by itself as it looks in the app, the day it's on and your streak.
/// The app draws the picture (Garden3D.picture in garden3d.js); the words are drawn here.
struct TreeEntry: TimelineEntry {
    let date: Date
    let tree: Tree?
    var sample = false
}

struct TreeProvider: TimelineProvider {
    func placeholder(in context: Context) -> TreeEntry { TreeEntry(date: .now, tree: .sample, sample: true) }

    func getSnapshot(in context: Context, completion: @escaping (TreeEntry) -> Void) {
        let tree = context.isPreview ? nil : TreeStore.load()
        completion(TreeEntry(date: .now, tree: tree ?? .sample, sample: tree == nil))
    }

    // The app reloads the widget when the tree changes; the extra entries turn the page at midnight.
    func getTimeline(in context: Context, completion: @escaping (Timeline<TreeEntry>) -> Void) {
        let tree = TreeStore.load(), cal = Calendar.current, today = cal.startOfDay(for: .now)
        let nights = (1...2).compactMap { cal.date(byAdding: .day, value: $0, to: today) }
        completion(Timeline(entries: ([.now] + nights).map { TreeEntry(date: $0, tree: tree) }, policy: .atEnd))
    }
}

struct TreeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "TreeWidget", provider: TreeProvider()) { TreeWidgetView(entry: $0) }
            .configurationDisplayName("Grow a tree")
            .description("The tree you’re growing together, its day and your streak.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

// MARK: - Colours, from the garden page in styles.css

private struct Palette {
    let dark: Bool
    var tinted = false // tinted and clear Home Screens: everything but the pictures turns one colour, so only opacity shows
    var paper: Color { dark ? rgb(0x1e2731) : rgb(0xfffdf7) }
    var ink: Color { dark ? rgb(0xe6ebe8) : rgb(0x2e3d2f) }
    var soft: Color { tinted ? .white.opacity(0.8) : dark ? rgb(0xa9b8ad) : rgb(0x5f6d5c) }
    var leaf: Color { dark ? rgb(0x8fd3a8) : rgb(0x5f8a43) }
    var dry: Color { dark ? rgb(0xd9bd63) : rgb(0xa8862f) }
    var empty: Color { tinted ? .white.opacity(0.25) : dark ? rgb(0x3a4753) : rgb(0xdde3d2) }
    var flame: Color { dark ? rgb(0xf0a15e) : rgb(0xd9662b) }
}
private func rgb(_ hex: UInt32) -> Color {
    Color(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
}

// MARK: - The widget

struct TreeWidgetView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode
    let entry: TreeEntry

    private var palette: Palette { Palette(dark: scheme == .dark || mode != .fullColor, tinted: mode != .fullColor) }

    var body: some View {
        content
            .fontDesign(.rounded)
            .widgetURL(URL(string: "commitments://buddy"))
            .containerBackground(for: .widget) { palette.paper }
    }

    @ViewBuilder private var content: some View {
        switch family {
        case .accessoryCircular: Circular(tree: entry.tree)
        case .accessoryRectangular: Rectangular(tree: entry.tree, date: entry.date)
        case .accessoryInline: Inline(tree: entry.tree)
        case .systemMedium:
            HStack(spacing: 16) {
                picture
                words { MediumWords(tree: $0, date: entry.date, p: palette) }.frame(width: 142)
            }
        case .systemLarge:
            VStack(spacing: 14) {
                picture
                words { LargeWords(tree: $0, date: entry.date, p: palette) }
            }
        default:
            VStack(spacing: 7) {
                picture.padding(.top, -8) // the crown is round, so it can sit closer to the edge than words
                words { SmallWords(tree: $0, p: palette) }
            }
        }
    }

    private var picture: some View { TreePicture(sample: entry.sample || entry.tree == nil, dim: scheme == .dark, points: family == .systemLarge ? 280 : 150) }

    @ViewBuilder private func words<C: View>(@ViewBuilder _ made: (Tree) -> C) -> some View {
        if let tree = entry.tree { made(tree) } else { EmptyWords(p: palette) }
    }
}

private struct TreePicture: View {
    let sample: Bool
    let dim: Bool
    let points: CGFloat // about how big it's shown

    var body: some View {
        // Color.clear takes the room that's left, so the picture can't push the words out of place.
        Color.clear
            .overlay {
                if let image { Image(uiImage: image).resizable().keepingColours().scaledToFit().brightness(dim ? -0.04 : 0) }
            }
            .accessibilityHidden(true)
    }

    private var image: UIImage? {
        let full = sample ? UIImage(named: "SampleTree") : TreeStore.picture().flatMap { UIImage(data: $0) }
        guard let full, let cg = full.cgImage else { return nil }
        // iOS shows nothing at all if a widget's picture has more pixels than about a third of the screen's.
        let screen = UIScreen.main.nativeBounds.size
        let side = min(CGFloat(cg.width), points * UIScreen.main.scale, (screen.width * screen.height * 0.28).squareRoot()).rounded(.down)
        return UIImage(cgImage: cg).preparingThumbnail(of: CGSize(width: side, height: side))
    }
}

private extension Image {
    /// In full colour on tinted Home Screens too.
    @ViewBuilder func keepingColours() -> some View {
        if #available(iOS 18.0, *) { widgetAccentedRenderingMode(.fullColor) } else { self }
    }
}

// MARK: - Words

private struct DayText: View {
    let tree: Tree
    let size: CGFloat
    let p: Palette
    var body: some View {
        (Text("Day \(tree.good)").foregroundStyle(p.ink) + Text(" of \(tree.of)").foregroundStyle(p.soft))
            .font(.system(size: size, weight: .bold, design: .rounded))
            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
            .widgetAccentable()
    }
}

private struct Streak: View {
    let days: Int
    let size: CGFloat
    let p: Palette
    var words = false
    var body: some View {
        HStack(spacing: 3) {
            Image(systemName: "flame.fill").foregroundStyle(days > 0 ? p.flame : p.soft)
            Text(words ? (days > 0 ? "\(days)-day streak" : "No streak yet") : "\(days)").foregroundStyle(p.ink).monospacedDigit()
        }
        .font(.system(size: size, weight: .bold, design: .rounded))
        .lineLimit(1).minimumScaleFactor(0.8)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(days > 0 ? "\(days)-day streak" : "No streak yet")
    }
}

/// One leaf-coloured step for each good day.
private struct Steps: View {
    let tree: Tree
    let p: Palette
    var height: CGFloat = 6
    var body: some View {
        HStack(spacing: 3) {
            ForEach(0..<max(tree.of, 1), id: \.self) { i in
                Capsule().fill(i < tree.good ? (tree.state == "wilted" ? p.dry : p.leaf) : p.empty)
            }
        }
        .frame(height: height)
        .accessibilityHidden(true) // the day says it
    }
}

private struct SmallWords: View {
    let tree: Tree
    let p: Palette
    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 4) {
                DayText(tree: tree, size: 15, p: p)
                Spacer(minLength: 2)
                Streak(days: tree.streak, size: 15, p: p)
            }
            Steps(tree: tree, p: p, height: 5)
        }
    }
}

private struct MediumWords: View {
    let tree: Tree
    let date: Date
    let p: Palette
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            DayText(tree: tree, size: 21, p: p)
            Text(tree.stage).font(.system(size: 13, weight: .semibold, design: .rounded)).foregroundStyle(p.soft).lineLimit(1)
            Steps(tree: tree, p: p).padding(.top, 8)
            Spacer(minLength: 6)
            Streak(days: tree.streak, size: 14, p: p, words: true)
            Text(tree.status(on: date)).font(.system(size: 12, weight: .medium, design: .rounded)).foregroundStyle(p.soft)
                .lineLimit(2).minimumScaleFactor(0.85).padding(.top, 3)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

private struct LargeWords: View {
    let tree: Tree
    let date: Date
    let p: Palette
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(alignment: .firstTextBaseline) {
                DayText(tree: tree, size: 24, p: p)
                Spacer(minLength: 6)
                Streak(days: tree.streak, size: 16, p: p, words: true)
            }
            Steps(tree: tree, p: p, height: 8)
            HStack(spacing: 12) {
                Text(line).foregroundStyle(p.soft).lineLimit(1).layoutPriority(1)
                Spacer(minLength: 4)
                if tree.freshness(on: date) == .today {
                    person("You", tree.me)
                    ForEach(Array(tree.others.prefix(2).enumerated()), id: \.offset) { _, o in person(o.n, o.done) }
                }
            }
            .font(.system(size: 13, weight: .semibold, design: .rounded))
        }
    }

    /// The ticks beside it already say who's done, so name the stage unless there's news.
    private var line: String {
        tree.freshness(on: date) == .today && ["seed", "growing"].contains(tree.state) ? tree.stage : tree.status(on: date)
    }

    private func person(_ name: String, _ done: Bool) -> some View {
        HStack(spacing: 4) {
            Image(systemName: done ? "checkmark.circle.fill" : "circle").foregroundStyle(done ? p.leaf : p.soft)
            Text(name).foregroundStyle(p.ink).lineLimit(1)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name): \(done ? "done today" : "not done yet")")
    }
}

private struct EmptyWords: View {
    let p: Palette
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Grow a tree together").font(.system(size: 14, weight: .bold, design: .rounded)).foregroundStyle(p.ink)
            Text("Open I Commit! to start").font(.system(size: 12, weight: .medium, design: .rounded)).foregroundStyle(p.soft)
        }
        .minimumScaleFactor(0.85)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Lock Screen

private struct Circular: View {
    let tree: Tree?
    var body: some View {
        Gauge(value: Double(tree?.good ?? 0), in: 0...Double(max(tree?.of ?? 7, 1))) {
            Image(systemName: "tree.fill")
        } currentValueLabel: {
            VStack(spacing: -1) {
                Image(systemName: "tree.fill").font(.system(size: 15))
                Text(tree.map { "\($0.good)/\($0.of)" } ?? "–").font(.system(size: 13, weight: .bold, design: .rounded)).monospacedDigit()
            }
        }
        .gaugeStyle(.accessoryCircularCapacity)
        .accessibilityLabel(tree.map { "Grow a tree, day \($0.good) of \($0.of), \($0.streak)-day streak" } ?? "Grow a tree")
    }
}

private struct Rectangular: View {
    let tree: Tree?
    let date: Date
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let tree {
                HStack(spacing: 5) {
                    Label("Day \(tree.good) of \(tree.of)", systemImage: "tree.fill").widgetAccentable()
                    Spacer(minLength: 2)
                    Label("\(tree.streak)", systemImage: "flame.fill").accessibilityLabel("\(tree.streak)-day streak")
                }
                .font(.system(size: 15, weight: .bold, design: .rounded)).labelStyle(Tight()).monospacedDigit()
                HStack(spacing: 3) {
                    ForEach(0..<max(tree.of, 1), id: \.self) { i in Capsule().fill(.primary.opacity(i < tree.good ? 1 : 0.25)) }
                }
                .frame(height: 5).accessibilityHidden(true)
                Text(tree.status(on: date)).font(.system(size: 13, weight: .medium, design: .rounded)).lineLimit(1).minimumScaleFactor(0.85)
            } else {
                Text("Grow a tree together").font(.headline)
                Text("Open I Commit! to start").font(.caption)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private struct Tight: LabelStyle {
        func makeBody(configuration: Configuration) -> some View { HStack(spacing: 3) { configuration.icon; configuration.title } }
    }
}

private struct Inline: View {
    let tree: Tree?
    var body: some View {
        Label(tree.map { "Day \($0.good) of \($0.of) · \($0.streak)-day streak" } ?? "Grow a tree together", systemImage: "tree.fill")
    }
}
#endif
