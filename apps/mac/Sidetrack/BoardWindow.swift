import AppKit
import WebKit

/// The main window: the board, the whole of Sidetrack, from the server like
/// the panel's page. Made when it opens and dropped when it closes, so a
/// closed window costs nothing and opens on the latest deploy.
///
/// It has no title bar of its own: the page runs up to the top, and the
/// board's header takes the title bar's place, with the traffic lights in
/// it, centred on its row. The page leaves them room (`data-mac-app`,
/// globals.css), and asks the app to drag the window or act on a
/// double-click from the header's empty parts (`drag`,
/// `titleBarDoubleClicked`), since WKWebView has no `-webkit-app-region`.
final class BoardWindow: NSObject, NSWindowDelegate {
    let page: WebPage
    let window: NSWindow
    /// Called as the window closes.
    var onClose: () -> Void = {}
    private var titleObservation: NSKeyValueObservation?
    private var frameObservers: [NSObjectProtocol] = []
    /// Set while `placeTrafficLights` moves them. Moving a button posts its
    /// frame change at once, which calls it again; during a live resize
    /// AppKit's own placement and ours fed each other until the stack ran
    /// out (the crash on resizing the window).
    private var placing = false
    /// A frame change arrived while `placing`: AppKit laid them out again
    /// mid-placement, so place them once more on the next turn of the run
    /// loop (not from inside this one, which is what overflowed the stack).
    private var placeAgain = false
    /// Each button's distance from the close button, as AppKit first lays
    /// them out on this macOS, so each one's place is known on its own:
    /// AppKit can put back some of them and not others.
    private var offsets: [NSWindow.ButtonType: CGFloat] = [:]

    init(page: WebPage) {
        self.page = page
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1200, height: 800),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        super.init()
        // Still named, for the Window menu, Mission Control and VoiceOver.
        window.title = "Sidetrack"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.minSize = NSSize(width: 480, height: 400)
        window.contentView = page.view
        window.center()
        // Puts it back where it was last time, and remembers where it goes.
        window.setFrameAutosaveName("Board")
        window.delegate = self
        // The page's title, as a browser shows it.
        titleObservation = page.webView.observe(\.title, options: [.new]) { [weak self] webView, _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                let title = webView.title ?? ""
                self.window.title = title.isEmpty ? "Sidetrack" : title
            }
        }
        if let close = window.standardWindowButton(.closeButton) {
            for type in Self.buttonTypes {
                if let button = window.standardWindowButton(type) { offsets[type] = button.frame.minX - close.frame.minX }
            }
        }
        placeTrafficLights()
        // The header's height, the row they're centred on.
        page.addScriptAtStart("document.documentElement.style.setProperty(\"--mac-title-bar-height\", \"\(Int(TitleBar.height))px\")")
        // The header's room for them, from where they go on this macOS.
        if let zoom = window.standardWindowButton(.zoomButton), let offset = offsets[.zoomButton] {
            let inset = TitleBar.headerInset(zoomMaxX: TitleBar.leading + offset + zoom.frame.width)
            page.addScriptAtStart("document.documentElement.style.setProperty(\"--mac-title-bar-inset\", \"\(Int(inset))px\")")
        }
        // AppKit lays the title bar out again whenever it likes (a resize,
        // a new title, full screen), putting them back at the top.
        for view in trafficLightViews {
            view.postsFrameChangedNotifications = true
            frameObservers.append(NotificationCenter.default.addObserver(
                forName: NSView.frameDidChangeNotification, object: view, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.placeTrafficLights() }
            })
        }
    }

    private static let buttonTypes: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]

    /// The buttons and the title bar view they're in.
    private var trafficLightViews: [NSView] {
        let buttons: [NSView] = Self.buttonTypes.compactMap { window.standardWindowButton($0) }
        let row = buttons.first?.superview
        return buttons + [row, row?.superview].compactMap { $0 }
    }

    /// Centres the traffic lights on the header's row, `TitleBar.leading`
    /// from the window's edge: the title bar made as tall as the row, so
    /// they're inside it and take clicks, and each button centred in it.
    /// Its own moves don't call it again (`placing`); a layout AppKit does
    /// in the middle of them places them again just after, once (`retry`
    /// false then), so AppKit undoing every move can't keep it going.
    private func placeTrafficLights(retry: Bool = true) {
        guard !placing else {
            placeAgain = true
            return
        }
        guard !window.styleMask.contains(.fullScreen),
              let close = window.standardWindowButton(.closeButton),
              let titleBar = close.superview?.superview
        else { return }
        placing = true
        defer {
            placing = false
            if placeAgain {
                placeAgain = false
                if retry {
                    DispatchQueue.main.async { [weak self] in
                        MainActor.assumeIsolated { self?.placeTrafficLights(retry: false) }
                    }
                }
            }
        }
        let height = TitleBar.height
        let frame = NSRect(x: titleBar.frame.minX, y: window.frame.height - height, width: titleBar.frame.width, height: height)
        if titleBar.frame != frame { titleBar.frame = frame }
        // Each to its own place, keeping AppKit's spacing, wherever AppKit
        // left it.
        for type in Self.buttonTypes {
            guard let button = window.standardWindowButton(type), let row = button.superview, let offset = offsets[type] else { continue }
            // The buttons' own view fills the title bar's height.
            if row.frame.height != height { row.frame = NSRect(x: row.frame.minX, y: 0, width: row.frame.width, height: height) }
            let origin = NSPoint(x: TitleBar.leading + offset, y: ((height - button.frame.height) / 2).rounded())
            if button.frame.origin != origin { button.setFrameOrigin(origin) }
        }
    }

    /// Brings it forward, out of the Dock if it was minimised.
    func show() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        placeTrafficLights()
        page.willShow()
    }

    /// The header was pressed on its empty part: drags the window while the
    /// button's held, as a title bar does.
    func drag() {
        // Only while it's still held: the message arrives a moment after
        // the press, from the web view's process.
        guard NSEvent.pressedMouseButtons & 1 == 1 else { return }
        if let event = NSApp.currentEvent, [.leftMouseDown, .leftMouseDragged].contains(event.type), event.window == window {
            window.performDrag(with: event)
        } else if let event = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: window.mouseLocationOutsideOfEventStream,
            modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 0,
            clickCount: 1,
            pressure: 1
        ) {
            window.performDrag(with: event)
        }
    }

    /// The header was double-clicked on its empty part: what double-clicking
    /// a title bar does, as set in System Settings.
    func titleBarDoubleClicked() {
        switch TitleBar.doubleClickAction(UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick")) {
        case .zoom: window.zoom(nil)
        case .minimize: window.miniaturize(nil)
        case .nothing: break
        }
    }

    func windowDidResize(_ notification: Notification) {
        placeTrafficLights()
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        placeTrafficLights()
    }

    func windowWillClose(_ notification: Notification) {
        frameObservers.forEach(NotificationCenter.default.removeObserver)
        frameObservers = []
        onClose()
    }
}
