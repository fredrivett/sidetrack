import AppKit

/// The quick-add panel, from the hotkey like Spotlight's or under the menu
/// bar item: above other apps' windows and full-screen apps, on every Space,
/// takes typing at once, and never activates the app, so the app you were
/// in keeps the menu bar and the main window stays where it is. It's as tall
/// as its page's dialog says (`fit(height:)`).
final class QuickAddPanel: NSPanel {
    /// The dialog's width (36rem, globals.css) and its 1rem margin each side;
    /// a height for until the page says.
    static let size = NSSize(width: 608, height: 400)

    /// Esc, or a click anywhere else.
    var onDismiss: () -> Void = {}
    private var clickMonitor: Any?

    init(size: NSSize) {
        super.init(
            contentRect: NSRect(origin: .zero, size: size),
            // Non-activating has to be set here: changing it later leaves
            // the window server's idea of the panel out of date.
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = false
        isReleasedWhenClosed = false
        // The page draws its own card and shadow.
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        animationBehavior = .utilityWindow
        contentView = NSView()
    }

    // Borderless windows can't become key unless they say so.
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    /// Esc that the page didn't use itself.
    override func cancelOperation(_ sender: Any?) {
        onDismiss()
    }

    override func resignKey() {
        super.resignKey()
        if isVisible { onDismiss() }
    }

    /// The height the page last asked for.
    private var contentHeight = QuickAddPanel.size.height

    /// Shows it under the status item's `button`, or else near the top of the
    /// screen with the mouse.
    func show(under button: NSStatusBarButton?, focusing view: NSView) {
        let size = NSSize(width: frame.width, height: contentHeight)
        if let button, let buttonWindow = button.window, let area = (buttonWindow.screen ?? NSScreen.main)?.visibleFrame {
            let onScreen = buttonWindow.convertToScreen(button.convert(button.bounds, to: nil))
            setFrame(PanelFrame.underStatusItem(size: size, button: onScreen, visibleFrame: area), display: false)
        } else {
            let mouse = NSEvent.mouseLocation
            let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
            if let area = screen?.visibleFrame {
                setFrame(PanelFrame.forHotkey(size: size, visibleFrame: area), display: false)
            }
        }
        makeKeyAndOrderFront(nil)
        makeFirstResponder(view)
        // Clicks in other apps; resignKey covers the rest.
        clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) { [weak self] _ in
            MainActor.assumeIsolated { self?.onDismiss() }
        }
    }

    /// `height` tall, keeping its top edge where it is and on screen: what
    /// the page's dialog needs, which changes as it grows and shrinks.
    func fit(height: Double) {
        contentHeight = height
        guard let area = (screen ?? NSScreen.main)?.visibleFrame else { return }
        let fitted = PanelFrame.resized(current: frame, height: height, visibleFrame: area)
        if fitted != frame { setFrame(fitted, display: true) }
    }

    func hide() {
        if let clickMonitor { NSEvent.removeMonitor(clickMonitor) }
        clickMonitor = nil
        orderOut(nil)
    }
}
