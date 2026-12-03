import AppKit
import KeyboardShortcuts
import SwiftUI

extension KeyboardShortcuts.Name {
    static let quickAdd = Self("quickAdd", initial: .init(.space, modifiers: [.control, .option]))
}

/// The menu bar item, the hotkey, and what they open.
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let server = Server.current
    private lazy var quickAdd = QuickAdd(server: server)
    private let panel = QuickAddPanel(size: QuickAddPanel.size)
    private let popover = NSPopover()
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let menu = NSMenu()
    private var settingsWindow: NSWindow?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = MainMenu.make()

        // Load the page now, in the panel, so the first hotkey is instant.
        host(in: panel.contentView!)
        quickAdd.onHide = { [weak self] in self?.hideQuickAdd() }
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

    /// The board in the browser, until the app has its own window (SDT-293).
    @objc private func openSidetrack() {
        NSWorkspace.shared.open(server.url)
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
