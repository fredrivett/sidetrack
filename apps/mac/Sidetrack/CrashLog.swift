import Foundation

/// A crash of the app, trimmed to what helps fix it, as sent to the server
/// (`CrashReport` in src/core/feedback.ts, which files it). Only the crashing
/// thread's frames and the versions: no paths, device or crash reporter ids,
/// process ids or other threads.
nonisolated struct CrashReport: Codable, Equatable, Sendable {
    struct Exception: Codable, Equatable, Sendable {
        var type: String
        var signal: String?
        var subtype: String?
    }

    /// This report's own id, so the server files it once however often it's
    /// sent (a reply lost on the way). Random: it names nothing else.
    var id: String
    /// The exception and the first of the app's own frames, without offsets,
    /// so the same bug reads the same in every build.
    var signature: String
    var appVersion: String
    var build: String
    var os: String
    var cpu: String
    var exception: Exception
    /// The crashing thread, top first, as `image  symbol+offset`, with a run
    /// that repeats (a recursion) kept once.
    var frames: [String]
    /// How many frames the thread had: more than macOS kept, in a deep one.
    var totalFrames: Int
}

/// Reads macOS's crash logs (`.ips`, in ~/Library/Logs/DiagnosticReports)
/// into `CrashReport`s. Pure, so the tests run it on a real log.
nonisolated enum CrashLog {
    /// Most frames a report keeps, after folding repeats.
    static let maxFrames = 64
    /// Longest frame line kept.
    static let maxLine = 200
    /// Longest run looked for when folding a recursion.
    static let maxPeriod = 32

    /// The app's crash logs among `files` (names and when they were written)
    /// written after `after`, oldest first.
    static func newLogs(_ files: [(name: String, modified: Date)], after: Date) -> [String] {
        files
            .filter { $0.name.hasPrefix("Sidetrack-") && $0.name.hasSuffix(".ips") && $0.modified > after }
            .sorted { $0.modified < $1.modified }
            .map(\.name)
    }

    /// The report in an `.ips` file's text: a JSON header line, then the log
    /// as one JSON object. Nil for anything that isn't a crash of this app
    /// (bug type 309), such as a hang report.
    static func parse(_ text: String, id: String = UUID().uuidString) -> CrashReport? {
        guard let newline = text.firstIndex(of: "\n"),
              let header = object(text[..<newline]),
              let body = object(text[text.index(after: newline)...]),
              header["bug_type"] as? String == "309",
              let exception = body["exception"] as? [String: Any],
              let type = exception["type"] as? String,
              let threads = body["threads"] as? [[String: Any]],
              let thread = threads.first(where: { $0["triggered"] as? Bool == true }),
              let frames = thread["frames"] as? [[String: Any]]
        else { return nil }

        let bundle = body["bundleInfo"] as? [String: Any]
        let images = (body["usedImages"] as? [[String: Any]] ?? []).map { $0["name"] as? String ?? "???" }
        let appName = header["app_name"] as? String ?? "Sidetrack"
        func image(_ frame: [String: Any]) -> String {
            guard let index = frame["imageIndex"] as? Int, images.indices.contains(index) else { return "???" }
            return images[index]
        }
        let lines = frames.map { frame -> String in
            let symbol: String
            if let name = frame["symbol"] as? String {
                symbol = "\(name)+\(frame["symbolLocation"] as? Int ?? 0)"
            } else {
                symbol = "+0x\(String(frame["imageOffset"] as? Int ?? 0, radix: 16))"
            }
            return clip("\(image(frame))  \(symbol)", maxLine)
        }
        let ownFrame = frames.first { image($0) == appName }
        let place = (ownFrame ?? frames.first)?["symbol"] as? String ?? "unknown"

        return CrashReport(
            id: id,
            signature: clip("\(type) · \(place)", 200),
            appVersion: clip(bundle?["CFBundleShortVersionString"] as? String ?? header["app_version"] as? String ?? "?", 32),
            build: clip(bundle?["CFBundleVersion"] as? String ?? header["build_version"] as? String ?? "?", 32),
            os: clip(header["os_version"] as? String ?? "?", 64),
            cpu: clip(body["cpuType"] as? String ?? "?", 32),
            exception: .init(
                type: clip(type, 64),
                signal: (exception["signal"] as? String).map { clip($0, 32) },
                subtype: (exception["subtype"] as? String).map { clip($0, 200) }
            ),
            frames: cap(fold(lines)),
            totalFrames: max(thread["originalLength"] as? Int ?? frames.count, frames.count)
        )
    }

    /// `lines` with each run that repeats back to back kept once, and a line
    /// saying how many more times it ran: a recursion is one loop, not
    /// hundreds of copies of it.
    static func fold(_ lines: [String]) -> [String] {
        var out: [String] = []
        var i = 0
        while i < lines.count {
            // The longest stretch covered by one run repeating.
            var best: (period: Int, times: Int)?
            for period in 1...max(1, min(maxPeriod, (lines.count - i) / 2)) {
                var times = 1
                while i + (times + 1) * period <= lines.count,
                      lines[(i + times * period)..<(i + (times + 1) * period)] == lines[i..<(i + period)] {
                    times += 1
                }
                if times > 1, times * period > (best.map { $0.period * $0.times } ?? 0) {
                    best = (period, times)
                }
            }
            if let best {
                out += lines[i..<(i + best.period)]
                let what = best.period == 1 ? "the frame above" : "the \(best.period) frames above"
                out.append("… \(what), \(best.times - 1) more \(best.times == 2 ? "time" : "times")")
                i += best.period * best.times
            } else {
                out.append(lines[i])
                i += 1
            }
        }
        return out
    }

    /// Whether a report is kept to send again after the server answered
    /// `status` (nil: no answer). Kept unless it was filed (201), or the
    /// server will never take it: it isn't a report (400, 413) or this server
    /// takes no feedback (404). Signed out, over the limit or offline, it
    /// waits for the next launch.
    static func keepAfterSending(status: Int?) -> Bool {
        switch status {
        case 201, 400, 404, 413: false
        default: true
        }
    }

    /// At most `maxFrames` lines, the last saying how many were left out.
    static func cap(_ lines: [String]) -> [String] {
        guard lines.count > maxFrames else { return lines }
        return Array(lines.prefix(maxFrames - 1)) + ["… \(lines.count - maxFrames + 1) more lines"]
    }

    private static func object(_ text: Substring) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any]
    }

    private static func clip(_ text: String, _ max: Int) -> String {
        let line = text.replacingOccurrences(of: "\n", with: " ")
        return line.count > max ? String(line.prefix(max - 1)) + "…" : line
    }
}
