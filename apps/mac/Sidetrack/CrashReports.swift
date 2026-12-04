import AppKit

/// Crash reports, from macOS's own logs of the app's crashes. On launch it
/// looks for logs written since it last looked, asks once whether to send
/// them (or not, after "Always send"), and keeps the ones to send until the
/// server has them. They're sent from the quick-add page, already signed
/// in, so the app never handles a credential (`WebPage.post`). A send that
/// fails is tried again next launch; nobody is asked twice.
final class CrashReports {
    private let defaults: UserDefaults
    private var triedThisLaunch = false

    /// When the logs were last looked at: none older is reported.
    private static let handledUntilKey = "crashReports.handledUntil"
    private static let alwaysSendKey = "crashReports.alwaysSend"
    /// Reports the user agreed to send that the server doesn't have yet.
    private static let pendingKey = "crashReports.pending"
    /// Most kept waiting, the newest.
    private static let maxPending = 20

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    /// Looks for new crash logs, and asks about them. The first time, it only
    /// notes when: crashes from before the app could ask aren't sent.
    func checkForNewCrashes() {
        let now = Date()
        guard let after = defaults.object(forKey: Self.handledUntilKey) as? Date else {
            defaults.set(now, forKey: Self.handledUntilKey)
            return
        }
        let folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/DiagnosticReports")
        let urls = (try? FileManager.default.contentsOfDirectory(
            at: folder, includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles]
        )) ?? []
        let files = urls.compactMap { url -> (name: String, modified: Date)? in
            guard let modified = try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate else { return nil }
            return (url.lastPathComponent, modified)
        }
        let names = CrashLog.newLogs(files, after: after)
        guard !names.isEmpty else { return }
        if let latest = files.filter({ names.contains($0.name) }).map(\.modified).max() {
            defaults.set(latest, forKey: Self.handledUntilKey)
        }
        let reports = names.compactMap { name in
            (try? String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8)).flatMap(CrashLog.parse)
        }
        guard !reports.isEmpty else { return }
        if defaults.bool(forKey: Self.alwaysSendKey) || ask(count: reports.count) {
            keep(pending + reports)
        }
    }

    /// One question for however many there are.
    private func ask(count: Int) -> Bool {
        let alert = NSAlert()
        alert.messageText = "Sidetrack quit unexpectedly"
        alert.informativeText = count == 1
            ? "Send the crash report to help fix it? It says where in Sidetrack it crashed and which versions of Sidetrack and macOS you have, nothing about you or your files."
            : "Send the \(count) crash reports to help fix them? They say where in Sidetrack it crashed and which versions of Sidetrack and macOS you have, nothing about you or your files."
        alert.addButton(withTitle: "Send")
        alert.addButton(withTitle: "Don't Send")
        alert.showsSuppressionButton = true
        alert.suppressionButton?.title = "Always send"
        // A menu bar app's alert opens behind the app you're in otherwise.
        NSApp.activate(ignoringOtherApps: true)
        let send = alert.runModal() == .alertFirstButtonReturn
        if send, alert.suppressionButton?.state == .on {
            defaults.set(true, forKey: Self.alwaysSendKey)
        }
        return send
    }

    /// Sends what's waiting from `page`, once it's loaded; once a launch.
    func send(from page: WebPage) {
        let reports = pending
        guard !triedThisLaunch, !reports.isEmpty else { return }
        triedThisLaunch = true
        Task {
            var left: [CrashReport] = []
            for report in reports {
                guard let body = try? String(data: JSONEncoder().encode(report), encoding: .utf8) else { continue }
                let status = await page.post(path: "/api/crash-reports", json: body)
                if CrashLog.keepAfterSending(status: status) { left.append(report) }
            }
            keep(left)
        }
    }

    private var pending: [CrashReport] {
        guard let data = defaults.data(forKey: Self.pendingKey) else { return [] }
        return (try? JSONDecoder().decode([CrashReport].self, from: data)) ?? []
    }

    private func keep(_ reports: [CrashReport]) {
        let data = try? JSONEncoder().encode(Array(reports.suffix(Self.maxPending)))
        defaults.set(data, forKey: Self.pendingKey)
    }
}
