# Mac app

A Swift menu bar app (README.md) that wraps the hosted web app. Build and
test it with XcodeGen and Xcode 26 on a Mac; elsewhere, push and read the
`Mac app` workflow (`.github/workflows/mac.yml`).

- **The shell stays thin.** UI belongs in the web app, where a deploy ships
  it to everyone. Swift does only what a page can't: the menu bar item, the
  global hotkey, the floating panel, launch at login, opening the browser.
  Before adding Swift, check whether the page could do it instead.
- **The bridge is a contract.** `BridgeMessage` (`Sidetrack/Bridge.swift`)
  must match what the web side posts to
  `window.webkit.messageHandlers.sidetrack`. Change both together, and keep
  the app ignoring types it doesn't know, so an older app survives a newer
  page.
- **Keep messages minimal.** Anything a message can do, any script running
  on the server's origin can do. Prefer messages that only close or open
  things over ones that take URLs, paths or commands, and validate every
  field (`openItem` only takes item refs). Only the main frame on the
  server's exact origin is listened to; keep that check and its tests.
- Pure logic (bridge, origins, server URL) lives in `nonisolated` types the
  test target compiles directly; add tests there for anything that could
  break quietly.
- Dependencies are pinned to exact versions at least 7 days old, like the
  rest of the repo.
