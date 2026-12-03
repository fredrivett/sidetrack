# Sidetrack for Mac

A menu bar app that's a thin native shell around the Sidetrack web app. The
UI comes from the server, so a web deploy updates it. The Swift only does
what a web page can't:

- a menu bar item: click for quick add in a popover, right-click (or
  Control-click) for Quick Add, Open Sidetrack, Settings… and Quit
- a global hotkey (⌃⌥Space by default) that opens quick add in a floating
  panel over whatever you're doing, full-screen apps included, without
  switching apps
- launch at login, and a Settings window for both

Quick add is the server's `/quick-add` page in a `WKWebView`. The page talks
to the app only through `window.webkit.messageHandlers.sidetrack`
(`Sidetrack/Bridge.swift`).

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
Actions (`Mac app` workflow). Download the run's `Sidetrack-mac` artifact, unzip it, then unzip
the `Sidetrack.zip` inside (the inner zip keeps the app bundle intact) and
move `Sidetrack.app` to Applications.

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
  hotkey, popover, Settings window
- `Sidetrack/QuickAdd.swift`: the one quick-add web view, its navigation
  rules and the "Can't reach Sidetrack" card
- `Sidetrack/SettingsView.swift`: the Settings window's content
- `Sidetrack/MainMenu.swift`: the hidden main menu that makes ⌘C, ⌘V and
  ⌘A work
- `Sidetrack/QuickAddPanel.swift`: the hotkey's floating panel
- `Sidetrack/Bridge.swift`: the page-to-app messages and the origin check
- `Sidetrack/Server.swift`: which server, and its URLs
- `SidetrackTests/`: unit tests for the bridge, origins and server URL
