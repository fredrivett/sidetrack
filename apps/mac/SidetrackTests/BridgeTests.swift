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

    func testRoundTripsThroughJSON() throws {
        for message in [BridgeMessage.closePanel, .openItem(id: "9yvYQ2cjRAbb")] {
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
