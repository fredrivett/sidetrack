import XCTest

final class BridgeMessageTests: XCTestCase {
    func testDecodesClosePanel() {
        XCTAssertEqual(BridgeMessage.decode(["type": "closePanel"]), .closePanel)
    }

    func testDecodesOpenItem() {
        XCTAssertEqual(BridgeMessage.decode(["type": "openItem", "ref": "SDT-292"]), .openItem(ref: "SDT-292"))
        XCTAssertEqual(BridgeMessage.decode(["type": "openItem", "ref": "alice/SID-42"]), .openItem(ref: "alice/SID-42"))
        XCTAssertEqual(BridgeMessage.decode(["type": "openItem", "ref": "9yvYQ2cjRAbb"]), .openItem(ref: "9yvYQ2cjRAbb"))
    }

    func testIgnoresExtraFields() {
        XCTAssertEqual(BridgeMessage.decode(["type": "closePanel", "extra": 1]), .closePanel)
    }

    func testIgnoresUnknownTypes() {
        XCTAssertNil(BridgeMessage.decode(["type": "openURL", "url": "https://example.com"]))
        XCTAssertNil(BridgeMessage.decode(["type": "ClosePanel"]))
    }

    func testIgnoresMalformedMessages() {
        XCTAssertNil(BridgeMessage.decode("closePanel"))
        XCTAssertNil(BridgeMessage.decode(42))
        XCTAssertNil(BridgeMessage.decode(["closePanel"]))
        XCTAssertNil(BridgeMessage.decode([String: Any]()))
        XCTAssertNil(BridgeMessage.decode(["type": 1]))
        XCTAssertNil(BridgeMessage.decode(["type": "openItem"]))
        XCTAssertNil(BridgeMessage.decode(["type": "openItem", "ref": 42]))
    }

    func testRejectsRefsThatLeaveTheItemPath() {
        for ref in ["", "/", "../settings", "a/../b", "SDT-1/", "/SDT-1", "a/b/c", "SDT-1?x=1", "SDT-1#x", "a b", "%2e%2e", "é"] {
            XCTAssertNil(BridgeMessage.decode(["type": "openItem", "ref": ref]), ref)
        }
    }

    func testRoundTripsThroughJSON() throws {
        for message in [BridgeMessage.closePanel, .openItem(ref: "SDT-1")] {
            let data = try JSONEncoder().encode(message)
            XCTAssertEqual(try JSONDecoder().decode(BridgeMessage.self, from: data), message)
        }
    }
}

final class BridgeOriginTests: XCTestCase {
    private let server = Origin(url: URL(string: "https://sidetrack.it")!)!

    private func accepts(mainFrame: Bool = true, _ scheme: String, _ host: String, _ port: Int) -> Bool {
        BridgeMessage.accepts(isMainFrame: mainFrame, origin: Origin(scheme: scheme, host: host, port: port), server: server)
    }

    func testAcceptsTheServersMainFrame() {
        XCTAssertTrue(accepts("https", "sidetrack.it", 0))
        XCTAssertTrue(accepts("https", "sidetrack.it", 443))
        XCTAssertTrue(accepts("HTTPS", "Sidetrack.IT", 0))
    }

    func testRejectsSubframes() {
        XCTAssertFalse(accepts(mainFrame: false, "https", "sidetrack.it", 0))
    }

    func testRejectsOtherOrigins() {
        XCTAssertFalse(accepts("https", "example.com", 0))
        XCTAssertFalse(accepts("https", "evil.sidetrack.it", 0))
        XCTAssertFalse(accepts("https", "sidetrack.it.example.com", 0))
        XCTAssertFalse(accepts("http", "sidetrack.it", 0))
        XCTAssertFalse(accepts("http", "sidetrack.it", 443))
        XCTAssertFalse(accepts("https", "sidetrack.it", 8443))
        XCTAssertFalse(accepts("file", "", 0))
        XCTAssertFalse(BridgeMessage.accepts(isMainFrame: true, origin: nil, server: server))
    }

    func testMatchesADevServersPort() {
        let dev = Origin(url: URL(string: "http://localhost:3000")!)!
        XCTAssertTrue(BridgeMessage.accepts(isMainFrame: true, origin: Origin(scheme: "http", host: "localhost", port: 3000), server: dev))
        XCTAssertFalse(BridgeMessage.accepts(isMainFrame: true, origin: Origin(scheme: "http", host: "localhost", port: 3001), server: dev))
        XCTAssertFalse(BridgeMessage.accepts(isMainFrame: true, origin: Origin(scheme: "http", host: "localhost", port: 0), server: dev))
    }
}

final class NavigationTargetTests: XCTestCase {
    private let server = Origin(url: URL(string: "https://sidetrack.it")!)!

    private func target(_ url: String) -> NavigationTarget {
        NavigationTarget.of(URL(string: url)!, server: server)
    }

    func testKeepsTheServersPagesInThePanel() {
        XCTAssertEqual(target("https://sidetrack.it/quick-add"), .panel)
        XCTAssertEqual(target("https://sidetrack.it/login?redirect=%2Fquick-add"), .panel)
        XCTAssertEqual(target("about:blank"), .panel)
    }

    func testSendsOtherSitesToTheBrowser() {
        XCTAssertEqual(target("https://github.com/fredrivett/sidetrack"), .browser)
        XCTAssertEqual(target("http://sidetrack.it/quick-add"), .browser)
        XCTAssertEqual(target("https://sidetrack.it:8443/"), .browser)
        XCTAssertEqual(target("mailto:fred@example.com"), .browser)
    }

    func testBlocksOtherSchemes() {
        XCTAssertEqual(target("file:///etc/passwd"), .blocked)
        XCTAssertEqual(target("data:text/html,hi"), .blocked)
        XCTAssertEqual(target("javascript:alert(1)"), .blocked)
    }
}
