import Foundation

/// The Sidetrack server this app is a shell for: `SIDETRACK_URL` from the
/// build (Info.plist's `SidetrackURL`), unless the `serverURL` default
/// overrides it for testing against another server.
nonisolated struct Server: Equatable, Sendable {
    static let infoKey = "SidetrackURL"
    static let overrideKey = "serverURL"
    static let fallback = URL(string: "https://sidetrack.it")!

    let url: URL
    /// Whether the `serverURL` default chose `url` rather than the build.
    let isOverridden: Bool

    static var current: Server {
        resolve(
            infoValue: Bundle.main.object(forInfoDictionaryKey: infoKey),
            override: UserDefaults.standard.string(forKey: overrideKey)
        )
    }

    /// An override that isn't a usable URL is ignored, as is an empty or
    /// malformed build value, so the app always has a server to load.
    static func resolve(infoValue: Any?, override: String?) -> Server {
        if let override, let url = normalized(override) {
            return Server(url: url, isOverridden: true)
        }
        if let value = infoValue as? String, let url = normalized(value) {
            return Server(url: url, isOverridden: false)
        }
        return Server(url: fallback, isOverridden: false)
    }

    /// An http(s) URL with a host, lowercased scheme and host, and no trailing
    /// slash, query, fragment or credentials. A path is kept, for a server
    /// that lives under one.
    static func normalized(_ string: String) -> URL? {
        guard var parts = URLComponents(string: string.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = parts.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = parts.host, !host.isEmpty
        else { return nil }
        parts.scheme = scheme
        parts.host = host.lowercased()
        while parts.path.hasSuffix("/") { parts.path.removeLast() }
        parts.query = nil
        parts.fragment = nil
        parts.user = nil
        parts.password = nil
        return parts.url
    }

    var origin: Origin { Origin(url: url)! }

    var quickAddURL: URL { url.appending(path: "quick-add") }

    /// `ref` comes from `BridgeMessage.openItem`, which only lets through
    /// plain path segments.
    func itemURL(ref: String) -> URL {
        ref.split(separator: "/").reduce(url.appending(path: "item")) { $0.appending(path: String($1)) }
    }
}

/// A web origin: scheme, host and port, with the scheme's default port filled
/// in so `https://sidetrack.it` and `https://sidetrack.it:443` match.
nonisolated struct Origin: Equatable, Sendable {
    let scheme: String
    let host: String
    let port: Int

    /// `port` nil or 0 means the scheme's default (WebKit reports 0).
    init?(scheme: String, host: String, port: Int?) {
        let scheme = scheme.lowercased()
        guard !host.isEmpty, let port = (port == 0 ? nil : port) ?? Self.defaultPort[scheme] else { return nil }
        self.scheme = scheme
        self.host = host.lowercased()
        self.port = port
    }

    init?(url: URL) {
        self.init(scheme: url.scheme ?? "", host: url.host ?? "", port: url.port)
    }

    private static let defaultPort = ["http": 80, "https": 443]
}
