import AppKit

/// A menu bar app never shows its main menu, but key equivalents still go
/// through it: without an Edit menu, ⌘C, ⌘V and ⌘A do nothing in the
/// quick-add page. No Quit here, so ⌘Q while typing doesn't quit the app
/// (the status item's menu has Quit).
enum MainMenu {
    static func make() -> NSMenu {
        let main = NSMenu()
        main.addItem(submenu("Sidetrack", [
            NSMenuItem(title: "Settings…", action: #selector(AppDelegate.showSettings), keyEquivalent: ","),
        ]))
        main.addItem(submenu("Edit", [
            NSMenuItem(title: "Undo", action: Selector(("undo:")), keyEquivalent: "z"),
            shifted(NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "z")),
            .separator(),
            NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x"),
            NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c"),
            NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v"),
            NSMenuItem(title: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"),
        ]))
        main.addItem(submenu("Window", [
            NSMenuItem(title: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"),
        ]))
        return main
    }

    private static func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.submenu = NSMenu(title: title)
        for child in items { item.submenu!.addItem(child) }
        return item
    }

    private static func shifted(_ item: NSMenuItem) -> NSMenuItem {
        item.keyEquivalentModifierMask = [.command, .shift]
        return item
    }
}
