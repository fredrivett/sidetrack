import Foundation

/// What the app's pages, quick add in the panel and the board in the main
/// window, ask of it through
/// `window.webkit.messageHandlers.sidetrack.postMessage(message)`.
/// Mirrors `NativeMessage` in src/components/native-bridge.ts, the source of
/// truth. Keep it small: every message is something any script on the
/// trusted origin can ask for.
nonisolated enum BridgeMessage: Codable, Equatable, Sendable {
    static let handlerName = "sidetrack"

    /// `{ type: "closePanel" }`: the item was added, or the user cancelled.
    case closePanel
    /// `{ type: "openItem", id: string }`: open `<server>/item/<id>`.
    case openItem(id: String)
    /// `{ type: "setBadge", count: number }`: the Dock icon's badge, the
    /// board's unread notifications.
    case setBadge(count: Int)
    /// `{ type: "resize", height: number }`: the quick-add page's dialog,
    /// with its margin, is this tall, so the panel takes its height. Points,
    /// more than 0 and at most `maxHeight`; the app also keeps it within the
    /// screen (`PanelFrame`). `overflow`, optional: how far an open menu
    /// reaches below that, which the window grows to show, clear under the
    /// card; 0 to `maxHeight`, and 0 when absent, as from pages before it.
    case resize(height: Double, overflow: Double = 0)
    /// `{ type: "startWindowDrag" }`: the board's header was pressed on its
    /// empty part, which drags the window, as a title bar does.
    case startWindowDrag
    /// `{ type: "titleBarDoubleClick" }`: the board's header was
    /// double-clicked on its empty part, which does what the user's setting
    /// says double-clicking a title bar does (zoom, minimise or nothing).
    case titleBarDoubleClick

    /// The tallest `resize` taken: taller than any screen.
    static let maxHeight = 10_000.0

    private enum CodingKeys: String, CodingKey { case type, id, count, height, overflow }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        switch try container.decode(String.self, forKey: .type) {
        case "closePanel":
            self = .closePanel
        case "openItem":
            let id = try container.decode(String.self, forKey: .id)
            guard Self.isItemID(id) else {
                throw DecodingError.dataCorruptedError(forKey: .id, in: container, debugDescription: "Not an item id")
            }
            self = .openItem(id: id)
        case "setBadge":
            // A JavaScript number, which WebKit may hand over as a double.
            let count = try container.decode(Double.self, forKey: .count)
            guard count >= 0, count <= 1_000_000, count.rounded() == count else {
                throw DecodingError.dataCorruptedError(forKey: .count, in: container, debugDescription: "Not a count")
            }
            self = .setBadge(count: Int(count))
        case "resize":
            let height = try container.decode(Double.self, forKey: .height)
            guard height.isFinite, height > 0, height <= Self.maxHeight else {
                throw DecodingError.dataCorruptedError(forKey: .height, in: container, debugDescription: "Not a height")
            }
            // Absent is none; present, it's a number like `height` (not null).
            let overflow = container.contains(.overflow) ? try container.decode(Double.self, forKey: .overflow) : 0
            guard overflow.isFinite, overflow >= 0, overflow <= Self.maxHeight else {
                throw DecodingError.dataCorruptedError(forKey: .overflow, in: container, debugDescription: "Not an overflow")
            }
            self = .resize(height: height, overflow: overflow)
        case "startWindowDrag":
            self = .startWindowDrag
        case "titleBarDoubleClick":
            self = .titleBarDoubleClick
        case let type:
            throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "Unknown type \(type)")
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .closePanel:
            try container.encode("closePanel", forKey: .type)
        case .openItem(let id):
            try container.encode("openItem", forKey: .type)
            try container.encode(id, forKey: .id)
        case .setBadge(let count):
            try container.encode("setBadge", forKey: .type)
            try container.encode(count, forKey: .count)
        case .resize(let height, let overflow):
            try container.encode("resize", forKey: .type)
            try container.encode(height, forKey: .height)
            if overflow > 0 { try container.encode(overflow, forKey: .overflow) }
        case .startWindowDrag:
            try container.encode("startWindowDrag", forKey: .type)
        case .titleBarDoubleClick:
            try container.encode("titleBarDoubleClick", forKey: .type)
        }
    }

    /// What each web view may ask for: the panel's page closes, sizes the
    /// panel and opens items, and only the main window's board sets the
    /// badge and moves its window.
    func isAllowed(from source: BridgeSource) -> Bool {
        switch self {
        case .closePanel, .openItem, .resize: source == .quickAdd
        case .setBadge, .startWindowDrag, .titleBarDoubleClick: source == .board
        }
    }

    /// The Dock badge's text for `count` unread: none at 0.
    static func badgeLabel(_ count: Int) -> String? {
        count > 0 ? String(count) : nil
    }

    /// The message in a `WKScriptMessage` body, or nil for anything that isn't
    /// a known, well-formed message (an unknown type included), which the app
    /// ignores.
    static func decode(_ body: Any) -> BridgeMessage? {
        guard JSONSerialization.isValidJSONObject(body),
              let data = try? JSONSerialization.data(withJSONObject: body)
        else { return nil }
        return try? JSONDecoder().decode(BridgeMessage.self, from: data)
    }

    /// An item id, a nanoid: ASCII letters, digits, `_` and `-`. So it's
    /// one plain path segment and can't reach another path.
    static func isItemID(_ id: String) -> Bool {
        !id.isEmpty && id.unicodeScalars.allSatisfy { $0.isASCII && (CharacterSet.alphanumerics.contains($0) || $0 == "_" || $0 == "-") }
    }

    /// Only the server's own page may use the bridge: its main frame, on the
    /// server's exact origin (scheme, host and port). An iframe or any other
    /// site a web view ends up showing is ignored.
    static func accepts(isMainFrame: Bool, origin: Origin?, server: Origin) -> Bool {
        isMainFrame && origin == server
    }
}

/// Which of the app's web views a message came from.
nonisolated enum BridgeSource: Equatable, Sendable {
    /// The quick-add panel, from the hotkey or the menu bar: /quick-add.
    case quickAdd
    /// The main window: the board.
    case board

    /// The page's `data-mac-app`, which its styles in the app key off.
    var attribute: String {
        switch self {
        case .quickAdd: "quick-add"
        case .board: "board"
        }
    }
}

/// Where a navigation in one of the app's web views should happen.
nonisolated enum NavigationTarget: Equatable, Sendable {
    /// Stays in the app: the server's own pages (the board, quick-add,
    /// /login).
    case app
    /// Handed to the default browser (or mail app): any other site.
    case browser
    /// Dropped: schemes with no business replacing the page.
    case blocked

    static func of(_ url: URL, server: Origin) -> NavigationTarget {
        if Origin(url: url) == server { return .app }
        switch url.scheme?.lowercased() {
        case "http", "https", "mailto": return .browser
        case "about": return .app
        default: return .blocked
        }
    }
}
