import XCTest

final class DeviceTests: XCTestCase {
    private let cookie = DeviceCookie(
        installId: "6F9619FF-8B86-D011-B42D-00C04FC964FF",
        deviceName: "Fred's MacBook Pro",
        appVersion: "0.1.0 (1)"
    )

    /// What the server's parseDeviceCookie reads (src/core/devices.ts).
    func testQueryIsWhatTheServerReads() throws {
        XCTAssertEqual(
            cookie.query,
            "kind=mac&id=6F9619FF-8B86-D011-B42D-00C04FC964FF&name=Fred%27s%20MacBook%20Pro&version=0.1.0%20%281%29"
        )
        let items = try XCTUnwrap(URLComponents(string: "?" + cookie.query)?.queryItems)
        XCTAssertEqual(items.map(\.name), ["kind", "id", "name", "version"])
        XCTAssertEqual(items.map(\.value), ["mac", cookie.installId, "Fred's MacBook Pro", "0.1.0 (1)"])
    }

    /// Next decodes a cookie's value once before the server reads it.
    func testValueIsTheQueryEncodedOnceMore() {
        XCTAssertEqual(
            cookie.value,
            "kind%3Dmac%26id%3D6F9619FF-8B86-D011-B42D-00C04FC964FF%26name%3DFred%2527s%2520MacBook%2520Pro%26version%3D0.1.0%2520%25281%2529"
        )
        XCTAssertEqual(cookie.value.removingPercentEncoding, cookie.query)
    }

    func testANameCantBreakTheCookieOrTheQuery() {
        let odd = DeviceCookie(installId: "abcdefgh", deviceName: "a&b=c; d,e+f\"g", appVersion: "1")
        XCTAssertEqual(odd.query, "kind=mac&id=abcdefgh&name=a%26b%3Dc%3B%20d%2Ce%2Bf%22g&version=1")
        for forbidden in [";", ",", " ", "\"", "&", "="] {
            XCTAssertFalse(odd.value.contains(forbidden), forbidden)
        }
    }

    func testCookieIsForTheServersHost() throws {
        let server = try XCTUnwrap(Server.resolve(infoValue: "https://sidetrack.it", override: nil))
        let made = try XCTUnwrap(HTTPCookie(properties: cookie.properties(for: server)))
        XCTAssertEqual(made.name, "sidetrack-app")
        XCTAssertEqual(made.value, cookie.value)
        XCTAssertEqual(made.domain, "sidetrack.it")
        XCTAssertEqual(made.path, "/")
        XCTAssertTrue(made.isSecure)
        XCTAssertFalse(made.isSessionOnly)

        let local = try XCTUnwrap(Server.resolve(infoValue: "http://localhost:3000", override: nil))
        let onThisMac = try XCTUnwrap(HTTPCookie(properties: cookie.properties(for: local)))
        XCTAssertEqual(onThisMac.domain, "localhost")
        XCTAssertFalse(onThisMac.isSecure)
    }

    func testInstallIdIsMadeOnceAndKept() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "DeviceTests-\(UUID().uuidString)"))
        let first = DeviceCookie.installId(in: defaults)
        XCTAssertNotNil(UUID(uuidString: first))
        XCTAssertEqual(DeviceCookie.installId(in: defaults), first)
    }

    func testAppVersion() {
        XCTAssertEqual(DeviceCookie.appVersion(info: ["CFBundleShortVersionString": "0.1.0", "CFBundleVersion": "7"]), "0.1.0 (7)")
        XCTAssertEqual(DeviceCookie.appVersion(info: ["CFBundleShortVersionString": "0.1.0"]), "0.1.0")
        XCTAssertEqual(DeviceCookie.appVersion(info: nil), "?")
    }
}
