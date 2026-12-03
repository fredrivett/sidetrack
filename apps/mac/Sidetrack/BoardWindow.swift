import AppKit
import WebKit

/// The main window: the board, the whole of Sidetrack, from the server like
/// the panel's page. Made when it opens and dropped when it closes, so a
/// closed window costs nothing and opens on the latest deploy.
final class BoardWindow: NSObject, NSWindowDelegate {
    let page: WebPage
    let window: NSWindow
    /// Called as the window closes.
    var onClose: () -> Void = {}
    private var titleObservation: NSKeyValueObservation?

    init(page: WebPage) {
        self.page = page
        // The standard title bar: the board's own title bar styles are for
        // Chrome's window-controls-overlay, which WKWebView doesn't have.
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1200, height: 800),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        super.init()
        window.title = "Sidetrack"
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
    }

    /// Brings it forward, out of the Dock if it was minimised.
    func show() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        page.willShow()
    }

    func windowWillClose(_ notification: Notification) {
        onClose()
    }
}
