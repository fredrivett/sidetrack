import AppKit
import SwiftUI
import WebKit

/// The quick-add page: one web view, loaded at launch and kept, that the
/// panel and the popover take turns showing (`view` moves between them).
/// Covers it with a native card while it loads or can't reach the server.
final class QuickAdd: NSObject {
    @Observable final class Status {
        enum State { case loading, loaded, failed }
        var state = State.loading
    }

    let server: Server
    /// The web view and the status card; whoever shows quick-add adds this.
    let view = NSView()
    let webView: WKWebView
    private let status: Status
    private let statusView: NSHostingView<StatusCard>
    /// Called when the page is done with the panel or popover.
    var onHide: () -> Void = {}

    init(server: Server) {
        self.server = server
        let configuration = WKWebViewConfiguration()
        // Persistent cookies and storage, so signing in once lasts.
        configuration.websiteDataStore = .default()
        webView = WKWebView(frame: .zero, configuration: configuration)
        let status = Status()
        self.status = status
        let host = server.url.host ?? ""
        statusView = NSHostingView(rootView: StatusCard(status: status, host: host, retry: {}))
        super.init()
        statusView.rootView = StatusCard(status: status, host: host) { [weak self] in self?.load() }

        // Transparent, so the page's own dialog card is all there is to see.
        // drawsBackground is SPI, but long-standing and what every
        // transparent WKWebView on the Mac uses.
        webView.setValue(false, forKey: "drawsBackground")
        webView.underPageBackgroundColor = .clear
        webView.navigationDelegate = self
        webView.uiDelegate = self
        // The handler is kept for the app's lifetime, like this object.
        webView.configuration.userContentController.add(self, name: BridgeMessage.handlerName)

        for subview in [webView, statusView] {
            subview.frame = view.bounds
            subview.autoresizingMask = [.width, .height]
            view.addSubview(subview)
        }
        load()
    }

    func load() {
        setState(.loading)
        webView.load(URLRequest(url: server.quickAddURL))
    }

    /// Before showing it: a page that couldn't load tries again.
    func willShow() {
        if status.state == .failed { load() }
    }

    private func setState(_ state: Status.State) {
        status.state = state
        webView.isHidden = state != .loaded
        statusView.isHidden = state == .loaded
    }

    /// The page has finished (added an item or cancelled): hide, and load a
    /// fresh form for next time while nobody's looking.
    private func finish() {
        onHide()
        load()
    }
}

extension QuickAdd: WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard BridgeMessage.accepts(
            isMainFrame: message.frameInfo.isMainFrame,
            origin: Origin(scheme: origin.`protocol`, host: origin.host, port: origin.port),
            server: server.origin
        ), let decoded = BridgeMessage.decode(message.body)
        else { return }

        switch decoded {
        case .closePanel:
            finish()
        case .openItem(let ref):
            NSWorkspace.shared.open(server.itemURL(ref: ref))
            finish()
        }
    }
}

extension QuickAdd: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        // Subframes can't use the bridge, so they're left to load.
        guard action.targetFrame?.isMainFrame ?? true, let url = action.request.url else { return .allow }
        switch NavigationTarget.of(url, server: server.origin) {
        case .panel:
            return .allow
        case .browser:
            NSWorkspace.shared.open(url)
            onHide()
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
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        load()
    }

    /// `target="_blank"` and `window.open`: the panel has no other windows,
    /// so these go to the browser too.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        // An about:blank popup has nothing to show anywhere.
        if let url = action.request.url, NavigationTarget.of(url, server: server.origin) == .browser || Origin(url: url) == server.origin {
            NSWorkspace.shared.open(url)
            onHide()
        }
        return nil
    }

    private func failed(_ error: Error) {
        // A navigation replaced by another one, not a failure.
        if (error as NSError).domain == NSURLErrorDomain, (error as NSError).code == NSURLErrorCancelled { return }
        setState(.failed)
    }
}

/// What shows instead of the page while it loads or can't be reached.
struct StatusCard: View {
    let status: QuickAdd.Status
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
