import AppKit
import SwiftUI
import WebKit

/// One of the app's web views on the server's pages: the quick-add page in
/// the panel, or the board in the main window. What they have
/// in common lives here: the bridge only hears the server's own main frame,
/// other sites open in the browser, the browser's dialogs and file picker
/// are native ones, and a native card covers the page while it loads or
/// can't reach the server.
final class WebPage: NSObject {
    @Observable final class Status {
        enum State { case loading, loaded, failed }
        var state = State.loading
    }

    let server: Server
    let source: BridgeSource
    /// The web view and the status card; whoever shows the page adds this.
    let view = NSView()
    let webView: WKWebView
    /// What `load()` loads: the page's start.
    private let home: URL
    /// What Retry loads.
    private var current: URL
    private let status: Status
    private let statusView: NSHostingView<StatusCard>

    /// A message the page sent and is allowed to (`BridgeMessage.isAllowed`).
    var onMessage: (BridgeMessage) -> Void = { _ in }
    /// A link to the server meant for a window of its own: Cmd-click,
    /// `target="_blank"`, `window.open`. The app shows it in the main window.
    var onOpenInApp: (URL) -> Void = { _ in }
    /// The page sent the user to the default browser.
    var onOpenedInBrowser: () -> Void = {}

    init(server: Server, source: BridgeSource, home: URL) {
        self.server = server
        self.source = source
        self.home = home
        current = home
        let configuration = WKWebViewConfiguration()
        // Persistent cookies and storage, shared by every web view in the
        // app, so signing in once lasts and covers the panel and the board.
        configuration.websiteDataStore = .default()
        webView = WKWebView(frame: .zero, configuration: configuration)
        let status = Status()
        self.status = status
        let host = server.url.host ?? ""
        statusView = NSHostingView(rootView: StatusCard(status: status, host: host, retry: {}))
        super.init()
        statusView.rootView = StatusCard(status: status, host: host) { [weak self] in
            guard let self else { return }
            load(current)
        }

        if source == .quickAdd {
            // Transparent, so the page's own dialog card is all there is to
            // see. drawsBackground is SPI, but long-standing and what every
            // transparent WKWebView on the Mac uses.
            webView.setValue(false, forKey: "drawsBackground")
            webView.underPageBackgroundColor = .clear
        }
        webView.allowsBackForwardNavigationGestures = source == .board
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.configuration.userContentController.add(WeakMessageHandler(self), name: BridgeMessage.handlerName)
        // Which of the app's windows the page is in, for its styles there
        // (globals.css): set before any of it runs, so it never shows
        // without them.
        addScriptAtStart("document.documentElement.dataset.macApp = \"\(source.attribute)\"")

        for subview in [webView, statusView] {
            subview.frame = view.bounds
            subview.autoresizingMask = [.width, .height]
            view.addSubview(subview)
        }
    }

    /// Loads `url`, or the page's start, once the app has named itself to
    /// the server (`DeviceCookie`). The cookie is set before every load, so
    /// it's back even if someone clears the app's website data.
    func load(_ url: URL? = nil) {
        let target = url ?? home
        current = target
        setState(.loading)
        Task {
            if let cookie = HTTPCookie(properties: Self.deviceCookie.properties(for: server)) {
                await webView.configuration.websiteDataStore.httpCookieStore.setCookie(cookie)
            }
            // A later load has taken over meanwhile.
            guard current == target else { return }
            webView.load(URLRequest(url: target))
        }
    }

    private static let deviceCookie = DeviceCookie(
        installId: DeviceCookie.installId(in: .standard),
        deviceName: Host.current().localizedName ?? "Mac",
        appVersion: DeviceCookie.appVersion(info: Bundle.main.infoDictionary)
    )

    /// Before showing it: a page that couldn't load tries again.
    func willShow() {
        if status.state == .failed { load(current) }
    }

    /// Once it's shown: tells the page, which puts the caret where it
    /// belongs (quick add's title). The page's own focus is from when it
    /// loaded, out of sight, and WebKit doesn't keep it. A page still
    /// loading (a retry, or a fresh form) is told once it has. `room`: how
    /// far below the window's top its menus may reach, in points (quick
    /// add's panel, `PanelFrame.room`), passed as the event's `detail`.
    func didShow(room: Double? = nil) {
        guard status.state == .loaded else {
            shownWhileLoading = true
            roomWhenShown = room
            return
        }
        // A number the app worked out, never the page's: no quoting needed.
        let detail = room.map { $0.isFinite ? "{room: \($0)}" : "{}" } ?? "{}"
        webView.evaluateJavaScript("dispatchEvent(new CustomEvent(\"\(Self.shownEvent)\", {detail: \(detail)}))", completionHandler: nil)
    }

    /// The room `didShow` was given before the page had loaded.
    private var roomWhenShown: Double?

    /// Shown before it had loaded: `didShow` waits for it.
    private var shownWhileLoading = false

    /// The event `didShow` sends: `onShown` in native-bridge.ts.
    static let shownEvent = "sidetrack:shown"

    /// Called each time a page has loaded.
    var onLoaded: () -> Void = {}

    /// POSTs `json` to `path` on the server from the loaded page, so the
    /// page's session and the device cookie go with it and the app never
    /// holds a credential: the status the server answered, or nil when the
    /// page isn't the server's or the request didn't get an answer. In the
    /// app's own script world, out of reach of the page's scripts.
    func post(path: String, json: String) async -> Int? {
        guard status.state == .loaded, let url = webView.url, Origin(url: url) == server.origin else { return nil }
        let result = try? await webView.callAsyncJavaScript(
            """
            // Against the page's own origin, not a <base> its scripts set.
            const response = await fetch(new URL(path, location.origin), {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body,
            });
            return response.status;
            """,
            arguments: ["path": path, "body": json],
            in: nil,
            contentWorld: .defaultClient
        )
        return (result as? NSNumber)?.intValue
    }

    /// Runs `source` in the main frame of every page it loads, before the
    /// page's own scripts.
    func addScriptAtStart(_ source: String) {
        webView.configuration.userContentController.addUserScript(
            WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }

    private func setState(_ state: Status.State) {
        status.state = state
        webView.isHidden = state != .loaded
        statusView.isHidden = state == .loaded
    }

    fileprivate func receive(_ message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard BridgeMessage.accepts(
            isMainFrame: message.frameInfo.isMainFrame,
            origin: Origin(scheme: origin.`protocol`, host: origin.host, port: origin.port),
            server: server.origin
        ), let decoded = BridgeMessage.decode(message.body), decoded.isAllowed(from: source)
        else { return }
        onMessage(decoded)
    }
}

/// Holds its page weakly: a WKUserContentController keeps its handlers, and
/// the page keeps the web view, so a page as its own handler would never be
/// freed when the main window closes.
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var page: WebPage?

    init(_ page: WebPage) {
        self.page = page
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        page?.receive(message)
    }
}

extension WebPage: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        // Subframes can't use the bridge, so they're left to load.
        guard action.targetFrame?.isMainFrame ?? true, let url = action.request.url else { return .allow }
        switch NavigationTarget.of(url, server: server.origin) {
        case .app:
            if action.navigationType == .linkActivated, action.modifierFlags.contains(.command) {
                onOpenInApp(url)
                return .cancel
            }
            // So Retry, if it fails, tries this page again.
            current = url
            return .allow
        case .browser:
            NSWorkspace.shared.open(url)
            onOpenedInBrowser()
            return .cancel
        case .blocked:
            return .cancel
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        // A deploy's brief outage answers 502/503: show "Can't reach" rather
        // than the proxy's error page.
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse, http.statusCode >= 500 {
            setState(.failed)
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if status.state == .loading { setState(.loaded) }
        if status.state == .loaded { onLoaded() }
        if shownWhileLoading, status.state == .loaded {
            shownWhileLoading = false
            // It was hidden when its window made it first responder.
            webView.window?.makeFirstResponder(webView)
            didShow(room: roomWhenShown)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        load(webView.url ?? current)
    }

    /// `target="_blank"` and `window.open`: the app has no windows for
    /// them, so the server's pages go to the main window and other sites to
    /// the browser.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        switch NavigationTarget.of(url, server: server.origin) {
        case .browser:
            NSWorkspace.shared.open(url)
            onOpenedInBrowser()
        case .app where Origin(url: url) == server.origin:
            onOpenInApp(url)
        default:
            // An about:blank popup has nothing to show anywhere.
            break
        }
        return nil
    }

    // A WKWebView shows none of the browser's own dialogs unless the app
    // does: without these, alert() and prompt() (a list's ID prefix) return
    // at once and a file input (an avatar) opens nothing.

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        let alert = NSAlert()
        alert.messageText = message
        _ = await present(alert)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        return await present(alert) == .alertFirstButtonReturn
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo
    ) async -> String? {
        let alert = NSAlert()
        alert.messageText = prompt
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        let field = NSTextField(string: defaultText ?? "")
        field.frame = NSRect(x: 0, y: 0, width: 260, height: 24)
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        return await present(alert) == .alertFirstButtonReturn ? field.stringValue : nil
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        guard let window = webView.window else { return panel.runModal() == .OK ? panel.urls : nil }
        return await panel.beginSheetModal(for: window) == .OK ? panel.urls : nil
    }

    /// As a sheet on the page's window, or on its own without one.
    private func present(_ alert: NSAlert) async -> NSApplication.ModalResponse {
        guard let window = webView.window else { return alert.runModal() }
        return await alert.beginSheetModal(for: window)
    }

    private func failed(_ error: Error) {
        // A navigation replaced by another one, not a failure.
        if (error as NSError).domain == NSURLErrorDomain, (error as NSError).code == NSURLErrorCancelled { return }
        setState(.failed)
    }
}

/// What shows instead of the page while it loads or can't be reached.
struct StatusCard: View {
    let status: WebPage.Status
    let host: String
    let retry: () -> Void

    var body: some View {
        Group {
            if status.state == .failed {
                VStack(spacing: 8) {
                    Image(systemName: "wifi.exclamationmark")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                    Text("Can't reach Sidetrack")
                        .font(.headline)
                    Text("\(host) didn't answer. You may be offline, or it's mid-update.")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    Button("Retry", action: retry)
                        .keyboardShortcut(.defaultAction)
                        .padding(.top, 4)
                }
                .padding(24)
                .frame(width: 300)
                .modifier(CardBackground())
            } else {
                ProgressView().controlSize(.small)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct CardBackground: ViewModifier {
    func body(content: Content) -> some View {
        if #available(macOS 26, *) {
            content.glassEffect(.regular, in: .rect(cornerRadius: 20))
        } else {
            content.background(.regularMaterial, in: .rect(cornerRadius: 20))
        }
    }
}
