import Foundation

/// What the quick-add page asks of the app, through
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

    private enum CodingKeys: String, CodingKey { case type, id }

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
        }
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
    /// site the panel ends up showing is ignored.
    static func accepts(isMainFrame: Bool, origin: Origin?, server: Origin) -> Bool {
        isMainFrame && origin == server
    }
}

/// Where a navigation in the quick-add web view should happen.
nonisolated enum NavigationTarget: Equatable, Sendable {
    /// Stays in the panel: the server's own pages (quick-add, /login).
    case panel
    /// Handed to the default browser (or mail app): any other site.
    case browser
    /// Dropped: schemes with no business replacing the page.
    case blocked

    static func of(_ url: URL, server: Origin) -> NavigationTarget {
        if Origin(url: url) == server { return .panel }
        switch url.scheme?.lowercased() {
        case "http", "https", "mailto": return .browser
        case "about": return .panel
        default: return .blocked
        }
    }
}
