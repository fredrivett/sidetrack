import AppKit

/// The hotkey's floating panel, like Spotlight's: above other apps' windows
/// and full-screen apps, on every Space, takes typing at once, and never
/// activates the app, so the app you were in keeps the menu bar.
final class QuickAddPanel: NSPanel {
    static let size = NSSize(width: 640, height: 560)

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

    /// Centred horizontally in the upper third of the screen with the mouse.
    func show(focusing view: NSView) {
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
        if let area = screen?.visibleFrame {
            let centreY = area.maxY - area.height / 3
            setFrameOrigin(NSPoint(
                x: area.midX - frame.width / 2,
                y: min(area.maxY - frame.height, max(area.minY, centreY - frame.height / 2))
            ))
        }
        makeKeyAndOrderFront(nil)
        makeFirstResponder(view)
        // Clicks in other apps; resignKey covers the rest.
        clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) { [weak self] _ in
            MainActor.assumeIsolated { self?.onDismiss() }
        }
    }

    func hide() {
        if let clickMonitor { NSEvent.removeMonitor(clickMonitor) }
        clickMonitor = nil
        orderOut(nil)
    }
}
