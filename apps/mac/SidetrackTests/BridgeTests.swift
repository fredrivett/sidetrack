import XCTest

final class BridgeMessageTests: XCTestCase {
    func testDecodesClosePanel() {
        XCTAssertEqual(BridgeMessage.decode(["type": "closePanel"]), .closePanel)
    }

    func testDecodesOpenItem() {
        XCTAssertEqual(BridgeMessage.decode(["type": "openItem", "id": "9yvYQ2cjRAbb"]), .openItem(id: "9yvYQ2cjRAbb"))
        XCTAssertEqual(BridgeMessage.decode(["type": "openItem", "id": "a_B-9"]), .openItem(id: "a_B-9"))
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
        XCTAssertNil(BridgeMessage.decode(["type": "openItem", "id": 42]))
        // The old field name isn't an id.
        XCTAssertNil(BridgeMessage.decode(["type": "openItem", "ref": "9yvYQ2cjRAbb"]))
    }

    func testRejectsAnythingButANanoid() {
        for id in ["", ".", "..", "/", "../settings", "a/b", "alice/SID-42", "a.b", "SDT-1?x=1", "SDT-1#x", "a b", "%2e%2e", "é", "a\n"] {
            XCTAssertNil(BridgeMessage.decode(["type": "openItem", "id": id]), id)
        }
    }

    func testDecodesSetBadge() {
        XCTAssertEqual(BridgeMessage.decode(["type": "setBadge", "count": 3]), .setBadge(count: 3))
        XCTAssertEqual(BridgeMessage.decode(["type": "setBadge", "count": 0]), .setBadge(count: 0))
        // How WebKit may hand over a JavaScript number.
        XCTAssertEqual(BridgeMessage.decode(["type": "setBadge", "count": 12.0]), .setBadge(count: 12))
        XCTAssertEqual(BridgeMessage.decode(["type": "setBadge", "count": 1_000_000]), .setBadge(count: 1_000_000))
    }

    func testRejectsBadgesThatArentCounts() {
        for count: Any in [-1, 2.5, "3", true, NSNull(), 1_000_001, 1e12, [3]] {
            XCTAssertNil(BridgeMessage.decode(["type": "setBadge", "count": count]), "\(count)")
        }
        XCTAssertNil(BridgeMessage.decode(["type": "setBadge"]))
    }

    func testBadgeLabel() {
        XCTAssertNil(BridgeMessage.badgeLabel(0))
        XCTAssertEqual(BridgeMessage.badgeLabel(1), "1")
        XCTAssertEqual(BridgeMessage.badgeLabel(120), "120")
    }

    func testEachWebViewSendsOnlyItsOwnMessages() {
        // The panel's page adds items; only the board sets the badge.
        XCTAssertTrue(BridgeMessage.closePanel.isAllowed(from: .quickAdd))
        XCTAssertTrue(BridgeMessage.openItem(id: "9yvYQ2cjRAbb").isAllowed(from: .quickAdd))
        XCTAssertFalse(BridgeMessage.setBadge(count: 1).isAllowed(from: .quickAdd))
        XCTAssertTrue(BridgeMessage.setBadge(count: 1).isAllowed(from: .board))
        XCTAssertFalse(BridgeMessage.closePanel.isAllowed(from: .board))
        XCTAssertFalse(BridgeMessage.openItem(id: "9yvYQ2cjRAbb").isAllowed(from: .board))
    }

    func testRoundTripsThroughJSON() throws {
        for message in [BridgeMessage.closePanel, .openItem(id: "9yvYQ2cjRAbb"), .setBadge(count: 4)] {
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

    func testKeepsTheServersPagesInTheApp() {
        XCTAssertEqual(target("https://sidetrack.it/quick-add"), .app)
        XCTAssertEqual(target("https://sidetrack.it/"), .app)
        XCTAssertEqual(target("https://sidetrack.it/item/9yvYQ2cjRAbb"), .app)
        XCTAssertEqual(target("https://sidetrack.it/login?redirect=%2Fquick-add"), .app)
        XCTAssertEqual(target("about:blank"), .app)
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
