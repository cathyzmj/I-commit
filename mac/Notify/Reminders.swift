import Foundation
import UserNotifications

/// Schedules on this device the reminders the web app works out (see reminderList() in app.js).
@MainActor
final class Reminders: NSObject {
    static let shared = Reminders()

    private struct Item: Decodable { let id: String; let at: Double; let title: String; let body: String; let page: String }
    private struct Plan: Decodable { let on: Bool; let items: [Item] }

    /// Set by the web view; a notification tapped before then is kept until it is.
    var openPage: ((String) -> Void)? {
        didSet { if let page = waitingPage, let openPage { waitingPage = nil; openPage(page) } }
    }
    private var waitingPage: String?
    private let center = UNUserNotificationCenter.current()
    private var work: Task<Void, Never>?

    override private init() {
        super.init()
        center.delegate = self
    }

    /// Replaces what is waiting with this list (or clears it when notifications are off).
    func schedule(_ json: Data) {
        guard let plan = try? JSONDecoder().decode(Plan.self, from: json) else { return }
        let items = plan.on ? Array(plan.items.prefix(60)) : []
        let previous = work
        work = Task {
            await previous?.value // one update at a time
            let keep = Set(items.map(\.id))
            let pending = await center.pendingNotificationRequests().map(\.identifier)
            center.removePendingNotificationRequests(withIdentifiers: pending.filter { !keep.contains($0) && $0 != "test" })
            for item in items {
                let date = Date(timeIntervalSince1970: item.at / 1000)
                guard date > Date() else { continue }
                let when = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
                await add(id: item.id, title: item.title, body: item.body, page: item.page,
                          trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false))
            }
        }
    }

    /// Whether notifications are allowed; `ask` shows the system's question if it hasn't been answered.
    /// nil: not answered yet.
    func permission(ask: Bool) async -> Bool? {
        if ask { _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge]) }
        switch await center.notificationSettings().authorizationStatus {
        case .notDetermined: return nil
        case .denied: return false
        default: return true
        }
    }

    func test() {
        Task {
            await add(id: "test", title: "I Commit!", body: "Notifications work on this device.", page: "plan",
                      trigger: UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false))
        }
    }

    private func add(id: String, title: String, body: String, page: String, trigger: UNNotificationTrigger) async {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.userInfo = ["page": page]
        do { try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) }
        catch { NSLog("I Commit: couldn't schedule a reminder: \(error)") }
    }

    fileprivate func tapped(_ page: String) {
        if let openPage { openPage(page) } else { waitingPage = page }
    }
}

extension Reminders: UNUserNotificationCenterDelegate {
    // Show it even while the app is open.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
                                            willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
                                            didReceive response: UNNotificationResponse) async {
        let page = response.notification.request.content.userInfo["page"] as? String ?? "plan"
        await MainActor.run { Reminders.shared.tapped(page) }
    }
}
