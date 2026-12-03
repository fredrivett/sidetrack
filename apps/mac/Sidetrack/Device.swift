import Foundation

/// How the app names itself to the server, so the user's changes made in it
/// show as "from the Mac app on <name>" in an item's history, and the install
/// is listed in Settings → Devices.
///
/// One first-party cookie on the server's origin, set before every page load
/// (`WebPage.load`), holding `kind=mac&id=<install id>&name=<…>&version=<…>`
/// with each value percent-encoded, and that encoded again. The server reads
/// it with `parseDeviceCookie` (`src/core/devices.ts`); keep the two in
/// step. It's a label, not a credential: the server only ever uses it to say
/// where the signed-in user's own changes came from.
nonisolated struct DeviceCookie: Equatable, Sendable {
    static let name = "sidetrack-app"
    /// The UserDefaults key holding this install's id.
    static let installIdKey = "installId"

    let installId: String
    /// This Mac's name, as in System Settings → Sharing.
    let deviceName: String
    /// "0.1.0 (1)": the marketing version and build.
    let appVersion: String

    /// This install's id, made (a UUID) and kept the first time it's asked
    /// for, so it lasts across launches and updates.
    static func installId(in defaults: UserDefaults) -> String {
        if let id = defaults.string(forKey: installIdKey), !id.isEmpty { return id }
        let id = UUID().uuidString
        defaults.set(id, forKey: installIdKey)
        return id
    }

    static func appVersion(info: [String: Any]?) -> String {
        let version = info?["CFBundleShortVersionString"] as? String ?? "?"
        guard let build = info?["CFBundleVersion"] as? String, !build.isEmpty else { return version }
        return "\(version) (\(build))"
    }

    /// The query string the server reads with `URLSearchParams`.
    var query: String {
        [("kind", "mac"), ("id", installId), ("name", deviceName), ("version", appVersion)]
            .map { "\($0)=\(Self.encode($1))" }
            .joined(separator: "&")
    }

    /// The cookie's value: `query`, encoded once more, since the server
    /// (Next's cookie parser) decodes a cookie's value before reading it.
    var value: String { Self.encode(query) }

    /// The cookie for `server`: its host, every path, sent only over https
    /// when the server is (http is only ever this Mac), and lasting a year,
    /// though it's set again before every load.
    func properties(for server: Server, now: Date = Date()) -> [HTTPCookiePropertyKey: Any] {
        var properties: [HTTPCookiePropertyKey: Any] = [
            .name: Self.name,
            .value: value,
            .domain: server.url.host ?? "",
            .path: "/",
            .expires: now.addingTimeInterval(365 * 24 * 60 * 60),
            .sameSitePolicy: HTTPCookieStringPolicy.sameSiteLax.rawValue,
        ]
        if server.url.scheme == "https" { properties[.secure] = "TRUE" }
        return properties
    }

    /// Everything but letters, digits and `-._~` percent-encoded, so `&`,
    /// `=`, `;`, spaces and the like in a Mac's name can't break the cookie
    /// or the query string inside it.
    static func encode(_ string: String) -> String {
        string.addingPercentEncoding(withAllowedCharacters: unreserved) ?? ""
    }

    private static let unreserved = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
    )
}
