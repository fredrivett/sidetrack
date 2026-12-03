# Mac app

A Swift app (README.md) with a menu bar item and a board window that wraps
the hosted web app. Build and
test it with XcodeGen and Xcode 26 on a Mac; elsewhere, push and read the
`Mac app` workflow (`.github/workflows/mac.yml`).

- **The shell stays thin.** UI belongs in the web app, where a deploy ships
  it to everyone. Swift does only what a page can't: the menu bar item, the
  global hotkey, the floating panel, the window and Dock badge, launch at
  login, opening the browser, the browser's own dialogs.
  Before adding Swift, check whether the page could do it instead.
- **The bridge is a contract.** The `NativeMessage` union in
  `src/components/native-bridge.ts` is the source of truth; `BridgeMessage`
  (`Sidetrack/Bridge.swift`) mirrors it. Change both together, and keep
  the app ignoring types it doesn't know, so an older app survives a newer
  page.
- **Keep messages minimal.** Anything a message can do, any script running
  on the server's origin can do. Prefer messages that only close or open
  things over ones that take URLs, paths or commands, and validate every
  field (`openItem` only takes an item id, a nanoid). Only the main frame on
  the server's exact origin is listened to, and each web view only for its
  own messages (`isAllowed(from:)`: `setBadge` from the board alone); keep
  those checks and their tests.
- **Web changes for the app stay invisible outside it.** Key them off
  `inMacApp()` (`native-bridge.ts`, the handler's presence), never the
  user agent, which is Safari's.
- Pure logic (bridge, origins, server URL) lives in `nonisolated` types the
  test target compiles directly; add tests there for anything that could
  break quietly.
- Dependencies are pinned to exact versions at least 7 days old, like the
  rest of the repo.
