import XCTest

final class CrashLogTests: XCTestCase {
    private func fred() throws -> CrashReport {
        try XCTUnwrap(CrashLog.parse(fredsCrash, id: "8E5B0C4A-1D2F-4E3A-9B7C-6D5E4F3A2B1C"))
    }

    func testReadsTheVersionsAndException() throws {
        let report = try fred()
        XCTAssertEqual(report.appVersion, "0.1.0")
        XCTAssertEqual(report.build, "1")
        XCTAssertEqual(report.os, "macOS 26.6.2 (25G83)")
        XCTAssertEqual(report.cpu, "ARM-64")
        XCTAssertEqual(report.exception.type, "EXC_BAD_ACCESS")
        XCTAssertEqual(report.exception.signal, "SIGSEGV")
        XCTAssertEqual(report.exception.subtype, "KERN_PROTECTION_FAILURE at 0x000000016cd1bfd8")
        XCTAssertEqual(report.totalFrames, 30495)
    }

    func testEachReportHasItsOwnID() throws {
        XCTAssertEqual(try fred().id, "8E5B0C4A-1D2F-4E3A-9B7C-6D5E4F3A2B1C")
        XCTAssertNotEqual(CrashLog.parse(fredsCrash)?.id, CrashLog.parse(fredsCrash)?.id)
    }

    func testSignatureIsTheExceptionAndTheAppsFirstFrame() throws {
        XCTAssertEqual(try fred().signature, "EXC_BAD_ACCESS · BoardWindow.placeTrafficLights()")
    }

    func testFoldsTheRecursion() throws {
        let frames = try fred().frames
        XCTAssertEqual(frames.count, 36)
        XCTAssertEqual(frames.first, "CoreFoundation  CFXNotificationRegistrarFind+68")
        XCTAssertEqual(frames[5], "Sidetrack  BoardWindow.placeTrafficLights()+816")
        XCTAssertEqual(frames[15], "… the 13 frames above, 4 more times")
        XCTAssertEqual(frames.filter { $0.contains("placeTrafficLights") }.count, 1)
        XCTAssertEqual(frames.last, "dyld  start+6992")
    }

    func testLeavesOutIdentifiersPathsAndOtherThreads() throws {
        let data = try JSONEncoder().encode(try fred())
        let json = try XCTUnwrap(String(data: data, encoding: .utf8))
        for secret in ["FAKE", "/Users/", "4242", "501", "crashReporterKey", "incident"] {
            XCTAssertFalse(json.contains(secret), secret)
        }
    }

    func testFoldsRunsOfAnyLength() {
        XCTAssertEqual(CrashLog.fold(["a", "a", "a", "b"]), ["a", "… the frame above, 2 more times", "b"])
        XCTAssertEqual(CrashLog.fold(["x", "a", "b", "a", "b", "y"]), ["x", "a", "b", "… the 2 frames above, 1 more time", "y"])
        XCTAssertEqual(CrashLog.fold(["a", "b", "c"]), ["a", "b", "c"])
        XCTAssertEqual(CrashLog.fold([]), [])
    }

    func testCapsTheFrames() {
        let lines = (0..<100).map { "f\($0)" }
        let capped = CrashLog.cap(lines)
        XCTAssertEqual(capped.count, CrashLog.maxFrames)
        XCTAssertEqual(capped.last, "… 37 more lines")
    }

    func testIgnoresWhatIsntACrashOfTheApp() {
        XCTAssertNil(CrashLog.parse(""))
        XCTAssertNil(CrashLog.parse("not json\n{}"))
        // A hang report, bug type 288.
        XCTAssertNil(CrashLog.parse(fredsCrash.replacingOccurrences(of: #""bug_type":"309""#, with: #""bug_type":"288""#)))
    }

    func testFindsOnlyTheAppsNewLogs() {
        let t = Date(timeIntervalSince1970: 1_000)
        let files: [(name: String, modified: Date)] = [
            ("Sidetrack-2026-12-04-2.ips", t.addingTimeInterval(20)),
            ("Sidetrack-2026-12-04-1.ips", t.addingTimeInterval(10)),
            ("Sidetrack-2026-12-03.ips", t.addingTimeInterval(-10)),
            ("Safari-2026-12-04.ips", t.addingTimeInterval(30)),
            ("Sidetrack-2026-12-04.diag", t.addingTimeInterval(30)),
        ]
        XCTAssertEqual(CrashLog.newLogs(files, after: t), ["Sidetrack-2026-12-04-1.ips", "Sidetrack-2026-12-04-2.ips"])
    }

    func testKeepsReportsTheServerCouldStillTake() {
        for status in [201, 400, 404, 413] { XCTAssertFalse(CrashLog.keepAfterSending(status: status), "\(status)") }
        for status: Int? in [nil, 401, 403, 429, 500, 502] { XCTAssertTrue(CrashLog.keepAfterSending(status: status), "\(String(describing: status))") }
    }
}
