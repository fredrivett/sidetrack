import AppKit
import XCTest

final class PanelFrameTests: XCTestCase {
    // A 1440×900 screen: menu bar above y = 875, no Dock.
    private let screen = CGRect(x: 0, y: 0, width: 1440, height: 875)
    // The panel is the dialog's card, 36rem wide.
    private let size = CGSize(width: 576, height: 400)

    func testFromTheHotkeyNearTheTopOfTheScreen() {
        XCTAssertEqual(
            PanelFrame.forHotkey(size: size, visibleFrame: screen),
            CGRect(x: 432, y: 387.5, width: 576, height: 400)
        )
        // A second screen, to the right, with the Dock below y = 70.
        let other = CGRect(x: 1440, y: 70, width: 1280, height: 700)
        XCTAssertEqual(
            PanelFrame.forHotkey(size: size, visibleFrame: other),
            CGRect(x: 1792, y: 300, width: 576, height: 400)
        )
    }

    func testFromTheMenuBarCentredUnderItsButtonWithAGap() {
        let button = CGRect(x: 1000, y: 875, width: 30, height: 24)
        let frame = PanelFrame.underStatusItem(size: size, button: button, visibleFrame: screen)
        XCTAssertEqual(frame, CGRect(x: 727, y: 469, width: 576, height: 400))
        XCTAssertEqual(button.minY - frame.maxY, 6)
    }

    func testFromAButtonNearTheEdgeStaysOnScreen() {
        let right = CGRect(x: 1400, y: 875, width: 30, height: 24)
        XCTAssertEqual(PanelFrame.underStatusItem(size: size, button: right, visibleFrame: screen).maxX, 1440)
        let left = CGRect(x: 10, y: 875, width: 30, height: 24)
        XCTAssertEqual(PanelFrame.underStatusItem(size: size, button: left, visibleFrame: screen).minX, 0)
    }

    func testGrowsAndShrinksDownwardsKeepingItsTop() {
        let shown = CGRect(x: 727, y: 469, width: 576, height: 400)
        let grown = PanelFrame.resized(current: shown, height: 600, visibleFrame: screen)
        XCTAssertEqual(grown, CGRect(x: 727, y: 269, width: 576, height: 600))
        XCTAssertEqual(PanelFrame.resized(current: grown, height: 400, visibleFrame: screen), shown)
    }

    func testNeverTallerThanTheScreen() {
        let shown = CGRect(x: 727, y: 469, width: 576, height: 400)
        XCTAssertEqual(
            PanelFrame.resized(current: shown, height: 2000, visibleFrame: screen),
            CGRect(x: 727, y: 0, width: 576, height: 875)
        )
    }

    func testMovesUpRatherThanRunOffTheBottom() {
        let low = CGRect(x: 432, y: 50, width: 576, height: 400)
        XCTAssertEqual(
            PanelFrame.resized(current: low, height: 600, visibleFrame: screen),
            CGRect(x: 432, y: 0, width: 576, height: 600)
        )
    }

    func testKeepsItsTopUnderTheMenuBar() {
        let high = CGRect(x: 432, y: 500, width: 576, height: 400)
        XCTAssertEqual(PanelFrame.resized(current: high, height: 400, visibleFrame: screen).maxY, 875)
    }

    func testGrowsDownwardsForAnOpenMenuAndBackWhenItCloses() {
        let shown = CGRect(x: 727, y: 469, width: 576, height: 400)
        let open = PanelFrame.resized(current: shown, height: 400, overflow: 250, visibleFrame: screen)
        XCTAssertEqual(open, CGRect(x: 727, y: 219, width: 576, height: 650))
        // The card: the dialog's 400 at the top of the window's 650.
        XCTAssertEqual(
            PanelFrame.card(height: 400, in: CGRect(origin: .zero, size: open.size)),
            CGRect(x: 0, y: 250, width: 576, height: 400)
        )
        XCTAssertEqual(PanelFrame.resized(current: open, height: 400, visibleFrame: screen), shown)
        // The dialog grows while it's open: the menu's still below it.
        XCTAssertEqual(
            PanelFrame.resized(current: open, height: 450, overflow: 200, visibleFrame: screen),
            CGRect(x: 727, y: 219, width: 576, height: 650)
        )
    }

    func testAMenuReachesNoFurtherThanTheScreenAndNeverMovesTheDialog() {
        let low = CGRect(x: 432, y: 100, width: 576, height: 400)
        let open = PanelFrame.resized(current: low, height: 400, overflow: 250, visibleFrame: screen)
        XCTAssertEqual(open, CGRect(x: 432, y: 0, width: 576, height: 500))
        XCTAssertEqual(open.maxY, low.maxY)
        XCTAssertEqual(
            PanelFrame.card(height: 400, in: CGRect(origin: .zero, size: open.size)),
            CGRect(x: 0, y: 100, width: 576, height: 400)
        )
        // At the screen's bottom already: no room, so no taller.
        let bottom = CGRect(x: 432, y: 0, width: 576, height: 400)
        XCTAssertEqual(PanelFrame.resized(current: bottom, height: 400, overflow: 250, visibleFrame: screen), bottom)
        // A screen-tall dialog leaves none either.
        XCTAssertEqual(
            PanelFrame.resized(current: low, height: 2000, overflow: 250, visibleFrame: screen),
            CGRect(x: 432, y: 0, width: 576, height: 875)
        )
        // Nonsense below 0 is none.
        XCTAssertEqual(PanelFrame.resized(current: low, height: 400, overflow: -50, visibleFrame: screen), low)
    }

    func testTheCardIsNoTallerThanTheWindow() {
        XCTAssertEqual(
            PanelFrame.card(height: 2000, in: CGRect(x: 0, y: 0, width: 576, height: 875)),
            CGRect(x: 0, y: 0, width: 576, height: 875)
        )
    }

    func testRoomForMenusIsFromThePanelsTopToTheScreensBottom() {
        XCTAssertEqual(PanelFrame.room(below: CGRect(x: 727, y: 469, width: 576, height: 400), visibleFrame: screen), 869)
        // A second screen, with the Dock below y = 70.
        let other = CGRect(x: 1440, y: 70, width: 1280, height: 700)
        XCTAssertEqual(PanelFrame.room(below: CGRect(x: 1792, y: 300, width: 576, height: 400), visibleFrame: other), 630)
    }
}

final class TitleBarTests: XCTestCase {
    func testDoubleClickFollowsTheUsersSetting() {
        XCTAssertEqual(TitleBar.doubleClickAction("Maximize"), .zoom)
        XCTAssertEqual(TitleBar.doubleClickAction("Fill"), .zoom)
        XCTAssertEqual(TitleBar.doubleClickAction(nil), .zoom)
        XCTAssertEqual(TitleBar.doubleClickAction("Minimize"), .minimize)
        XCTAssertEqual(TitleBar.doubleClickAction("None"), .nothing)
    }

    func testMovesTheTrafficLightsTwentyPointsIn() {
        // AppKit's close button, about 7pt in on macOS 15 and 26.
        XCTAssertEqual(TitleBar.shift(closeMinX: 7), 13)
        XCTAssertEqual(TitleBar.shift(closeMinX: 8.5), 11.5)
        // Already moved: stays put, so placing them again changes nothing.
        XCTAssertEqual(TitleBar.shift(closeMinX: 20), 0)
    }

    func testLeavesTheHeaderRoomForTheTrafficLights() {
        // The zoom button, moved: 20pt in, three 14pt buttons 6pt apart.
        XCTAssertEqual(TitleBar.headerInset(zoomMaxX: 74), 92)
        XCTAssertEqual(TitleBar.headerInset(zoomMaxX: 75.5), 94)
        // From AppKit's own place, before the move.
        XCTAssertEqual(TitleBar.headerInset(zoomMaxX: 61 + TitleBar.shift(closeMinX: 7)), 92)
    }
}

final class StatusIconTests: XCTestCase {
    func testIsASquareTemplateImage() {
        let image = StatusIcon.image()
        XCTAssertEqual(image.size, CGSize(width: 18, height: 18))
        XCTAssertTrue(image.isTemplate)
    }

    func testGlyphIsCentredWithEvenMargins() {
        let glyph = StatusIcon.glyphRect
        XCTAssertEqual(glyph.height, 16)
        XCTAssertEqual(glyph.minX, StatusIcon.size.width - glyph.maxX, accuracy: 0.001)
        XCTAssertEqual(glyph.minY, StatusIcon.size.height - glyph.maxY, accuracy: 0.001)
        XCTAssertEqual(glyph.width / glyph.height, 288 / 304, accuracy: 0.001)
    }

    func testDrawsSomething() throws {
        let image = StatusIcon.image()
        let rep = try XCTUnwrap(NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: 36, pixelsHigh: 36, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        ))
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        image.draw(in: NSRect(x: 0, y: 0, width: 36, height: 36))
        NSGraphicsContext.restoreGraphicsState()
        // The middle bar's centre is ink; the corner, in the
        // margin round it, is not.
        XCTAssertGreaterThan(rep.colorAt(x: 18, y: 18)?.alphaComponent ?? 0, 0.9)
        XCTAssertLessThan(rep.colorAt(x: 0, y: 0)?.alphaComponent ?? 1, 0.1)
    }

    /// The bars are the logo's: public/icons/mark.svg, the one source of it.
    func testMatchesTheLogo() throws {
        let svg = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .appendingPathComponent("../../../public/icons/mark.svg")
        let text = try String(contentsOf: svg, encoding: .utf8)
        let rect = try NSRegularExpression(pattern: #"<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" rx="(\d+)"/>"#)
        let matches = rect.matches(in: text, range: NSRange(text.startIndex..., in: text))
        let numbers = matches.map { match in
            (1...5).map { CGFloat(Double((text as NSString).substring(with: match.range(at: $0)))!) }
        }
        XCTAssertEqual(numbers.map { CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) }, StatusIcon.bars)
        XCTAssertEqual(Set(numbers.map { $0[4] }), [StatusIcon.cornerRadius])
        XCTAssertTrue(text.contains(#"viewBox="112 96 288 304""#))
    }
}
