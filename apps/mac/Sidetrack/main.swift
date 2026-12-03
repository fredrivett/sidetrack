import AppKit

// AppKit's own entry point: the app is a menu bar item and a panel, with no
// SwiftUI scenes (AppDelegate.showSettings says why). NSApp has to exist
// before the delegate makes its status item and panel.
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
