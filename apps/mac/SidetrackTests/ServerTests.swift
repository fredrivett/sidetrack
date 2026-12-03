import XCTest

final class ServerTests: XCTestCase {
    func testUsesTheBuildsURL() throws {
        let server = try XCTUnwrap(Server.resolve(infoValue: "https://tasks.example.com", override: nil))
        XCTAssertEqual(server.url.absoluteString, "https://tasks.example.com")
        XCTAssertFalse(server.isOverridden)
    }

    func testTheDefaultOverridesTheBuild() throws {
        let server = try XCTUnwrap(Server.resolve(infoValue: "https://sidetrack.it", override: "http://localhost:3000"))
        XCTAssertEqual(server.url.absoluteString, "http://localhost:3000")
        XCTAssertTrue(server.isOverridden)
    }

    func testIgnoresAnUnusableOverride() throws {
        for override in ["", "localhost:3000", "ftp://example.com", "not a url", "https://"] {
            let server = try XCTUnwrap(Server.resolve(infoValue: "https://sidetrack.it", override: override))
            XCTAssertEqual(server.url.absoluteString, "https://sidetrack.it", override)
            XCTAssertFalse(server.isOverridden, override)
        }
    }

    func testHasNoServerWhenTheBuildHasNoUsableURL() {
        // An unset SIDETRACK_URL expands to "" in Info.plist.
        for value: Any? in [nil, "", "$(SIDETRACK_URL)", "sidetrack.it", 42] {
            XCTAssertNil(Server.resolve(infoValue: value, override: nil))
        }
    }

    func testAllowsHTTPOnlyOnThisMac() throws {
        for url in ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000", "http://LOCALHOST"] {
            XCTAssertNotNil(Server.resolve(infoValue: url, override: nil), url)
        }
        for url in ["http://sidetrack.it", "http://192.168.1.10:3000", "http://localhost.example.com", "http://mac.local"] {
            XCTAssertNil(Server.resolve(infoValue: url, override: nil), url)
            XCTAssertFalse(try XCTUnwrap(Server.resolve(infoValue: "https://sidetrack.it", override: url)).isOverridden, url)
        }
    }

    func testDropsTrailingSlashesAndTidiesTheURL() {
        XCTAssertEqual(Server.resolve(infoValue: "https://sidetrack.it/", override: nil)?.url.absoluteString, "https://sidetrack.it")
        XCTAssertEqual(Server.resolve(infoValue: nil, override: " http://localhost:3000// ")?.url.absoluteString, "http://localhost:3000")
        XCTAssertEqual(Server.resolve(infoValue: "HTTPS://Example.COM/sidetrack/?a=1#b", override: nil)?.url.absoluteString, "https://example.com/sidetrack")
    }

    func testBuildsPageURLs() throws {
        let server = try XCTUnwrap(Server.resolve(infoValue: "https://sidetrack.it/", override: nil))
        XCTAssertEqual(server.quickAddURL.absoluteString, "https://sidetrack.it/quick-add")
        XCTAssertEqual(server.itemURL(ref: "SDT-292").absoluteString, "https://sidetrack.it/item/SDT-292")
        XCTAssertEqual(server.itemURL(ref: "alice/SID-42").absoluteString, "https://sidetrack.it/item/alice/SID-42")
        let dev = try XCTUnwrap(Server.resolve(infoValue: nil, override: "http://localhost:3000/"))
        XCTAssertEqual(dev.quickAddURL.absoluteString, "http://localhost:3000/quick-add")
    }

    func testOriginFillsInDefaultPorts() {
        XCTAssertEqual(Server.resolve(infoValue: "https://sidetrack.it", override: nil)?.origin, Origin(scheme: "https", host: "sidetrack.it", port: 443))
        XCTAssertEqual(Server.resolve(infoValue: "http://localhost:3000", override: nil)?.origin, Origin(scheme: "http", host: "localhost", port: 3000))
    }
}
