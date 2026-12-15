# Sidetrack for Mac

Sidetrack on the Mac: a thin native shell around the Sidetrack web app. The
UI comes from the server, so a web deploy updates it. The Swift only does
what a web page can't:

- a window with the board (Open Sidetrack), with a Dock icon while it's
  open that badges your unread notifications; closed, the app goes back to
  the menu bar alone
- a menu bar item, Sidetrack's S: click for quick add in the same panel as
  the hotkey's, just under the item, right-click (or
  Control-click) for Quick Add, Open Sidetrack, Settings… and Quit
- a global hotkey (⌃⌥Space by default) that opens quick add in a floating
  panel over whatever you're doing, full-screen apps included, without
  switching apps
- launch at login, and a Settings window for both

Quick add is the server's `/quick-add` page and the main window shows its
board, each in a `WKWebView`, signed in together. The pages talk to the app only through
`window.webkit.messageHandlers.sidetrack` (`src/components/native-bridge.ts`,
mirrored in `Sidetrack/Bridge.swift`). Notifications on the Mac (push) come
later; the web view has no Web Push.

Needs macOS 15 or later. It's ad-hoc signed for now, not notarized.

## Build and run

You need Xcode 26 and [XcodeGen](https://github.com/yonaskolb/XcodeGen)
(`brew install xcodegen`). The Xcode project is generated from
`project.yml` and isn't committed.

```sh
cd apps/mac
xcodegen generate
open Sidetrack.xcodeproj   # then Run (⌘R)
```

From the command line:

```sh
xcodebuild test -project Sidetrack.xcodeproj -scheme Sidetrack -destination 'platform=macOS'
xcodebuild build -project Sidetrack.xcodeproj -scheme Sidetrack -configuration Release \
  -derivedDataPath build/DerivedData
open build/DerivedData/Build/Products/Release/Sidetrack.app
```

Run `xcodegen generate` again after adding or removing files, or editing
`project.yml`.

## Trying a CI build

Pull requests and pushes to `main` that change `apps/mac/` build on GitHub
Actions (`Mac app` workflow). The latest build from `main` is always at
<https://github.com/fredrivett/sidetrack/releases/download/mac-dev/Sidetrack.zip>
(the `mac-dev` pre-release, which each build moves); the build for a pull
request is the run's `Sidetrack.zip` artifact. Open it and move `Sidetrack.app` to
Applications.

It isn't notarized, so macOS blocks it the first time: open it, then allow
it under System Settings → Privacy & Security → "Open Anyway". Or clear the
quarantine flag yourself:

```sh
xattr -dr com.apple.quarantine /Applications/Sidetrack.app
```

## Against a dev server

The server comes from the build (`SIDETRACK_URL`, below). To point a build
at another server for testing, set the `serverURL` default and relaunch:

```sh
defaults write it.sidetrack.mac serverURL http://localhost:3000
defaults delete it.sidetrack.mac serverURL   # back to the build's server
```

Settings shows which server it's using. Sign in once in the panel (the page
sends you to /login); the session is kept across launches, per server.

## Self-hosting

Build your own copy with your server's URL: one build setting,
`SIDETRACK_URL` in `project.yml` (it lands in Info.plist as
`SidetrackURL`), or on the command line:

```sh
xcodebuild build -project Sidetrack.xcodeproj -scheme Sidetrack -configuration Release \
  SIDETRACK_URL=https://tasks.example.com
```

It has to be https: plain http is only accepted for this Mac (`localhost`,
`127.0.0.1`), since the page's messages to the app are trusted by origin. A
build without a usable `SIDETRACK_URL` stops at launch rather than guess.

## Layout

- `Sidetrack/main.swift`, `AppDelegate.swift`: entry point, menu bar item,
  hotkey, quick-add panel, main window and Dock icon, Settings window
- `Sidetrack/WebPage.swift`: a web view on the server (quick add's, and the
  board's), its navigation rules, the browser's dialogs, and the "Can't
  reach Sidetrack" card
- `Sidetrack/BoardWindow.swift`: the main window, whose title bar is the
  board's header, traffic lights and all
- `Sidetrack/QuickAddPanel.swift`, `WindowLayout.swift`: the quick-add
  panel, sized to its page's dialog, and where it and the traffic lights go
- `Sidetrack/CrashLog.swift`, `CrashReports.swift`: crash reports, read
  from macOS's logs of the app's crashes, sent (if you agree) from the
  signed-in quick-add page to `/api/crash-reports`, filed in the feedback list
- `Sidetrack/StatusIcon.swift`: the menu bar item's S, drawn from the logo
- `Sidetrack/SettingsView.swift`: the Settings window's content
- `Sidetrack/MainMenu.swift`: the app's menus (Edit, View → Reload,
  Window), whose key equivalents work in the panel too
- `Sidetrack/Bridge.swift`: the page-to-app messages and the origin check
- `Sidetrack/Server.swift`: which server, and its URLs
- `SidetrackTests/`: unit tests for the bridge, origins, server URL, the
  panel's and traffic lights' placement and the menu bar icon
