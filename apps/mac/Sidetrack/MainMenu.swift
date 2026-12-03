import AppKit
import WebKit

/// The app's menus, in the menu bar while the main window is open. Key
/// equivalents go through them even while they're hidden: without the Edit
/// menu, ⌘C, ⌘V and ⌘A would do nothing in the quick-add panel. No Quit
/// here, so ⌘Q while typing doesn't quit the app and take the hotkey with
/// it: the menu bar item's menu and the Dock icon's have Quit.
enum MainMenu {
    static func make() -> NSMenu {
        let main = NSMenu()
        main.addItem(submenu("Sidetrack", [
            NSMenuItem(title: "About Sidetrack", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""),
            .separator(),
            NSMenuItem(title: "Settings…", action: #selector(AppDelegate.showSettings), keyEquivalent: ","),
            .separator(),
            NSMenuItem(title: "Hide Sidetrack", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"),
            with([.command, .option], NSMenuItem(title: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")),
            NSMenuItem(title: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: ""),
        ]))
        main.addItem(submenu("Edit", [
            NSMenuItem(title: "Undo", action: Selector(("undo:")), keyEquivalent: "z"),
            with([.command, .shift], NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "z")),
            .separator(),
            NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x"),
            NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c"),
            NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v"),
            NSMenuItem(title: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"),
        ]))
        // The web view in the key window takes these (it's first responder).
        main.addItem(submenu("View", [
            NSMenuItem(title: "Reload", action: #selector(WKWebView.reload(_:)), keyEquivalent: "r"),
            .separator(),
            NSMenuItem(title: "Back", action: #selector(WKWebView.goBack(_:)), keyEquivalent: "["),
            NSMenuItem(title: "Forward", action: #selector(WKWebView.goForward(_:)), keyEquivalent: "]"),
        ]))
        let window = submenu("Window", [
            NSMenuItem(title: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"),
            NSMenuItem(title: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: ""),
            .separator(),
            NSMenuItem(title: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"),
            .separator(),
            NSMenuItem(title: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: ""),
        ])
        main.addItem(window)
        // AppKit lists the open windows at its end.
        NSApp.windowsMenu = window.submenu
        return main
    }

    private static func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.submenu = NSMenu(title: title)
        for child in items { item.submenu!.addItem(child) }
        return item
    }

    private static func with(_ modifiers: NSEvent.ModifierFlags, _ item: NSMenuItem) -> NSMenuItem {
        item.keyEquivalentModifierMask = modifiers
        return item
    }
}
