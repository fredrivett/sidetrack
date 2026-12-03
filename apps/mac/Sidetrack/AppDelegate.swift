import AppKit
import KeyboardShortcuts
import SwiftUI

extension KeyboardShortcuts.Name {
    static let quickAdd = Self("quickAdd", initial: .init(.space, modifiers: [.control, .option]))
}

/// The menu bar item, the hotkey, and what they open: the quick-add panel
/// and popover, and the main window.
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let server = Server.current
    private lazy var quickAdd = WebPage(server: server, source: .quickAdd, home: server.quickAddURL)
    /// The main window, while it's open.
    private var board: BoardWindow?
    private let panel = QuickAddPanel(size: QuickAddPanel.size)
    private let popover = NSPopover()
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let menu = NSMenu()
    private var settingsWindow: NSWindow?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = MainMenu.make()

        // Load the page now, in the panel, so the first hotkey is instant.
        host(in: panel.contentView!)
        quickAdd.load()
        quickAdd.onMessage = { [weak self] in self?.handle($0) }
        quickAdd.onOpenedInBrowser = { [weak self] in self?.hideQuickAdd() }
        quickAdd.onOpenInApp = { [weak self] url in
            self?.hideQuickAdd()
            self?.showBoard(at: url)
        }
        panel.onDismiss = { [weak self] in self?.panel.hide() }

        let popoverContent = NSViewController()
        popoverContent.view = NSView(frame: NSRect(x: 0, y: 0, width: 520, height: 480))
        popoverContent.preferredContentSize = popoverContent.view.frame.size
        popover.contentViewController = popoverContent
        popover.behavior = .transient

        if let button = statusItem.button {
            button.image = NSImage(systemSymbolName: "checklist", accessibilityDescription: "Sidetrack")
            button.target = self
            button.action = #selector(statusItemClicked)
            button.sendAction(on: [.leftMouseUp, .rightMouseUp])
        }
        buildMenu()

        KeyboardShortcuts.onKeyDown(for: .quickAdd) { [weak self] in self?.togglePanel() }
    }

    // MARK: Quick add

    /// Moves the one quick-add view into `container`.
    private func host(in container: NSView) {
        quickAdd.view.removeFromSuperview()
        quickAdd.view.frame = container.bounds
        quickAdd.view.autoresizingMask = [.width, .height]
        container.addSubview(quickAdd.view)
    }

    @objc private func togglePanel() {
        if panel.isVisible { return panel.hide() }
        popover.performClose(nil)
        quickAdd.willShow()
        host(in: panel.contentView!)
        panel.show(focusing: quickAdd.webView)
    }

    private func showPopover(from button: NSStatusBarButton) {
        panel.hide()
        quickAdd.willShow()
        host(in: popover.contentViewController!.view)
        // A popover only takes typing when its app is active.
        NSApp.activate(ignoringOtherApps: true)
        popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        popover.contentViewController?.view.window?.makeFirstResponder(quickAdd.webView)
    }

    private func hideQuickAdd() {
        panel.hide()
        popover.performClose(nil)
    }

    // MARK: The bridge

    /// A message a page is allowed to send (WebPage checks where it's from).
    private func handle(_ message: BridgeMessage) {
        switch message {
        case .closePanel:
            finishQuickAdd()
        case .openItem(let id):
            finishQuickAdd()
            showBoard(at: server.itemURL(id: id))
        case .setBadge(let count):
            // Not from a page still closing with its window.
            guard board != nil else { return }
            NSApp.dockTile.badgeLabel = BridgeMessage.badgeLabel(count)
        }
    }

    /// The page has finished (added an item or cancelled): hide, and load a
    /// fresh form for next time while nobody's looking.
    private func finishQuickAdd() {
        hideQuickAdd()
        quickAdd.load()
    }

    // MARK: Main window

    /// Opens the main window, or brings it forward, at `url` if given.
    private func showBoard(at url: URL? = nil) {
        let board: BoardWindow
        if let open = self.board {
            board = open
            if let url { board.page.load(url) }
        } else {
            board = makeBoard()
            board.page.load(url)
        }
        // The Dock icon and the app's menus come with the window, as for
        // any app with a window open; it goes back to the menu bar alone
        // when the window closes (boardClosed).
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        board.show()
    }

    private func makeBoard() -> BoardWindow {
        let page = WebPage(server: server, source: .board, home: server.url)
        page.onMessage = { [weak self] in self?.handle($0) }
        // Cmd-click and target="_blank" on the board: this window, as it's
        // the only one.
        page.onOpenInApp = { [weak page] url in page?.load(url) }
        let board = BoardWindow(page: page)
        board.onClose = { [weak self] in self?.boardClosed() }
        self.board = board
        return board
    }

    private func boardClosed() {
        // Dropped once AppKit has finished closing it, which frees its page.
        let closing = board
        board = nil
        DispatchQueue.main.async { withExtendedLifetime(closing) {} }
        NSApp.dockTile.badgeLabel = nil
        NSApp.setActivationPolicy(.accessory)
    }

    /// The Dock icon clicked, or the app opened again from Finder.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showBoard()
        return false
    }

    // MARK: Status item and menu

    @objc private func statusItemClicked(_ button: NSStatusBarButton) {
        let event = NSApp.currentEvent
        if event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true {
            // The panel stays key through a click on the menu bar.
            panel.hide()
            // Attached only while it's open, so a left click still reaches
            // this action.
            statusItem.menu = menu
            button.performClick(nil)
        } else if popover.isShown {
            popover.performClose(nil)
        } else {
            showPopover(from: button)
        }
    }

    private func buildMenu() {
        menu.delegate = self
        let quickAddItem = NSMenuItem(title: "Quick Add", action: #selector(togglePanel), keyEquivalent: "")
        quickAddItem.setShortcut(for: .quickAdd)
        let quit = NSMenuItem(title: "Quit Sidetrack", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        quit.target = NSApp
        let items: [NSMenuItem] = [
            quickAddItem,
            NSMenuItem(title: "Open Sidetrack", action: #selector(openSidetrack), keyEquivalent: ""),
            .separator(),
            NSMenuItem(title: "Settings…", action: #selector(showSettings), keyEquivalent: ","),
            .separator(),
            quit,
        ]
        for item in items {
            if item.target == nil { item.target = self }
            menu.addItem(item)
        }
    }

    @objc private func openSidetrack() {
        showBoard()
    }

    @objc func showSettings() {
        if settingsWindow == nil {
            // Our own window rather than a SwiftUI Settings scene: since
            // macOS 14 an AppKit menu can't open that scene reliably
            // (showSettingsWindow: is gone, and openSettings needs a live
            // SwiftUI window, which a menu bar app doesn't have).
            let window = NSWindow(contentViewController: NSHostingController(rootView: SettingsView(server: server)))
            window.title = "Sidetrack Settings"
            window.styleMask = [.titled, .closable]
            window.isReleasedWhenClosed = false
            window.center()
            settingsWindow = window
        }
        // A menu bar app isn't active until it asks to be, and its windows
        // open behind otherwise.
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.makeKeyAndOrderFront(nil)
    }
}

extension AppDelegate: NSMenuDelegate {
    // NSMenu holds keyboard events while it's open, which would fire the
    // hotkey as it closes (KeyboardShortcuts' advice).
    func menuWillOpen(_ menu: NSMenu) {
        KeyboardShortcuts.disable(.quickAdd)
    }

    func menuDidClose(_ menu: NSMenu) {
        KeyboardShortcuts.enable(.quickAdd)
        statusItem.menu = nil
    }
}
