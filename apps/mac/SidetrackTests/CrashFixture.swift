// Fred's crash from #560 (BoardWindow.placeTrafficLights recursing), as
// macOS wrote it, cut down to what CrashLog reads plus its versions and
// timestamp: its identifiers, paths and other fields removed, and fake ones
// (FAKE-…, a pid, a user id, another thread) put in their place so the tests
// can check none reach a report.
let fredsCrash = #"""
{"app_name":"Sidetrack","app_version":"0.1.0","build_version":"1","bug_type":"309","bundleID":"it.sidetrack.mac","name":"Sidetrack","os_version":"macOS 26.6.2 (25G83)","platform":1,"timestamp":"2026-12-04 07:39:47.00 +0000","incident_id":"FAKE-INCIDENT-0000"}
{
 "bundleInfo": {
  "CFBundleShortVersionString": "0.1.0",
  "CFBundleVersion": "1",
  "CFBundleIdentifier": "it.sidetrack.mac"
 },
 "cpuType": "ARM-64",
 "osVersion": {
  "train": "macOS 26.6.2",
  "build": "25G83",
  "releaseType": "User"
 },
 "exception": {
  "codes": "0x0000000000000002, 0x000000016cd1bfd8",
  "message": "Could not determine thread index for stack guard region",
  "rawCodes": [
   2,
   6120652760
  ],
  "type": "EXC_BAD_ACCESS",
  "signal": "SIGSEGV",
  "subtype": "KERN_PROTECTION_FAILURE at 0x000000016cd1bfd8"
 },
 "faultingThread": 0,
 "crashReporterKey": "FAKE-CRASH-REPORTER-KEY",
 "pid": 4242,
 "procPath": "/Users/someone/FAKE-PATH/Sidetrack.app/Contents/MacOS/Sidetrack",
 "userID": 501,
 "threads": [
  {
   "triggered": true,
   "id": 1,
   "originalLength": 30495,
   "queue": "com.apple.main-thread",
   "frames": [
    {
     "imageIndex": 4,
     "imageOffset": 1803520,
     "symbol": "CFXNotificationRegistrarFind",
     "symbolLocation": 68
    },
    {
     "imageIndex": 4,
     "imageOffset": 267160,
     "symbol": "_CFXNotificationPost",
     "symbolLocation": 628
    },
    {
     "imageIndex": 5,
     "imageOffset": 431636,
     "symbol": "-[NSView _postFrameChangeNotification]",
     "symbolLocation": 240
    },
    {
     "imageIndex": 5,
     "imageOffset": 431112,
     "symbol": "-[NSView setFrameOrigin:]",
     "symbolLocation": 616
    },
    {
     "imageIndex": 5,
     "imageOffset": 3201020,
     "symbol": "-[_NSThemeWidget setFrameOrigin:]",
     "symbolLocation": 60
    },
    {
     "imageIndex": 0,
     "imageOffset": 26184,
     "symbol": "BoardWindow.placeTrafficLights()",
     "symbolLocation": 816
    },
    {
     "imageIndex": 0,
     "imageOffset": 28020,
     "symbol": "closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 164
    },
    {
     "imageIndex": 0,
     "imageOffset": 33472,
     "symbol": "partial apply for closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 16
    },
    {
     "imageIndex": 0,
     "imageOffset": 25108,
     "symbol": "specialized static MainActor.assumeIsolated<A>(_:file:line:)",
     "symbolLocation": 132
    },
    {
     "imageIndex": 0,
     "imageOffset": 27836,
     "symbol": "closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 76
    },
    {
     "imageIndex": 0,
     "imageOffset": 28192,
     "symbol": "thunk for @escaping @callee_guaranteed @Sendable (@in_guaranteed Notification) -> ()",
     "symbolLocation": 116
    },
    {
     "imageIndex": 4,
     "imageOffset": 469464,
     "symbol": "__CFNOTIFICATIONCENTER_IS_CALLING_OUT_TO_AN_OBSERVER__",
     "symbolLocation": 128
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044668,
     "symbol": "___CFXRegistrationPost_block_invoke",
     "symbolLocation": 92
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044480,
     "symbol": "_CFXRegistrationPost",
     "symbolLocation": 440
    },
    {
     "imageIndex": 4,
     "imageOffset": 267272,
     "symbol": "_CFXNotificationPost",
     "symbolLocation": 740
    },
    {
     "imageIndex": 5,
     "imageOffset": 431636,
     "symbol": "-[NSView _postFrameChangeNotification]",
     "symbolLocation": 240
    },
    {
     "imageIndex": 5,
     "imageOffset": 431112,
     "symbol": "-[NSView setFrameOrigin:]",
     "symbolLocation": 616
    },
    {
     "imageIndex": 5,
     "imageOffset": 3201020,
     "symbol": "-[_NSThemeWidget setFrameOrigin:]",
     "symbolLocation": 60
    },
    {
     "imageIndex": 0,
     "imageOffset": 26184,
     "symbol": "BoardWindow.placeTrafficLights()",
     "symbolLocation": 816
    },
    {
     "imageIndex": 0,
     "imageOffset": 28020,
     "symbol": "closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 164
    },
    {
     "imageIndex": 0,
     "imageOffset": 33472,
     "symbol": "partial apply for closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 16
    },
    {
     "imageIndex": 0,
     "imageOffset": 25108,
     "symbol": "specialized static MainActor.assumeIsolated<A>(_:file:line:)",
     "symbolLocation": 132
    },
    {
     "imageIndex": 0,
     "imageOffset": 27836,
     "symbol": "closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 76
    },
    {
     "imageIndex": 0,
     "imageOffset": 28192,
     "symbol": "thunk for @escaping @callee_guaranteed @Sendable (@in_guaranteed Notification) -> ()",
     "symbolLocation": 116
    },
    {
     "imageIndex": 4,
     "imageOffset": 469464,
     "symbol": "__CFNOTIFICATIONCENTER_IS_CALLING_OUT_TO_AN_OBSERVER__",
     "symbolLocation": 128
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044668,
     "symbol": "___CFXRegistrationPost_block_invoke",
     "symbolLocation": 92
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044480,
     "symbol": "_CFXRegistrationPost",
     "symbolLocation": 440
    },
    {
     "imageIndex": 4,
     "imageOffset": 267272,
     "symbol": "_CFXNotificationPost",
     "symbolLocation": 740
    },
    {
     "imageIndex": 5,
     "imageOffset": 431636,
     "symbol": "-[NSView _postFrameChangeNotification]",
     "symbolLocation": 240
    },
    {
     "imageIndex": 5,
     "imageOffset": 431112,
     "symbol": "-[NSView setFrameOrigin:]",
     "symbolLocation": 616
    },
    {
     "imageIndex": 5,
     "imageOffset": 3201020,
     "symbol": "-[_NSThemeWidget setFrameOrigin:]",
     "symbolLocation": 60
    },
    {
     "imageIndex": 0,
     "imageOffset": 26184,
     "symbol": "BoardWindow.placeTrafficLights()",
     "symbolLocation": 816
    },
    {
     "imageIndex": 0,
     "imageOffset": 28020,
     "symbol": "closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 164
    },
    {
     "imageIndex": 0,
     "imageOffset": 33472,
     "symbol": "partial apply for closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 16
    },
    {
     "imageIndex": 0,
     "imageOffset": 25108,
     "symbol": "specialized static MainActor.assumeIsolated<A>(_:file:line:)",
     "symbolLocation": 132
    },
    {
     "imageIndex": 0,
     "imageOffset": 27836,
     "symbol": "closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 76
    },
    {
     "imageIndex": 0,
     "imageOffset": 28192,
     "symbol": "thunk for @escaping @callee_guaranteed @Sendable (@in_guaranteed Notification) -> ()",
     "symbolLocation": 116
    },
    {
     "imageIndex": 4,
     "imageOffset": 469464,
     "symbol": "__CFNOTIFICATIONCENTER_IS_CALLING_OUT_TO_AN_OBSERVER__",
     "symbolLocation": 128
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044668,
     "symbol": "___CFXRegistrationPost_block_invoke",
     "symbolLocation": 92
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044480,
     "symbol": "_CFXRegistrationPost",
     "symbolLocation": 440
    },
    {
     "imageIndex": 4,
     "imageOffset": 267272,
     "symbol": "_CFXNotificationPost",
     "symbolLocation": 740
    },
    {
     "imageIndex": 5,
     "imageOffset": 431636,
     "symbol": "-[NSView _postFrameChangeNotification]",
     "symbolLocation": 240
    },
    {
     "imageIndex": 5,
     "imageOffset": 431112,
     "symbol": "-[NSView setFrameOrigin:]",
     "symbolLocation": 616
    },
    {
     "imageIndex": 5,
     "imageOffset": 3201020,
     "symbol": "-[_NSThemeWidget setFrameOrigin:]",
     "symbolLocation": 60
    },
    {
     "imageIndex": 0,
     "imageOffset": 26184,
     "symbol": "BoardWindow.placeTrafficLights()",
     "symbolLocation": 816
    },
    {
     "imageIndex": 0,
     "imageOffset": 28020,
     "symbol": "closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 164
    },
    {
     "imageIndex": 0,
     "imageOffset": 33472,
     "symbol": "partial apply for closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 16
    },
    {
     "imageIndex": 0,
     "imageOffset": 25108,
     "symbol": "specialized static MainActor.assumeIsolated<A>(_:file:line:)",
     "symbolLocation": 132
    },
    {
     "imageIndex": 0,
     "imageOffset": 27836,
     "symbol": "closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 76
    },
    {
     "imageIndex": 0,
     "imageOffset": 28192,
     "symbol": "thunk for @escaping @callee_guaranteed @Sendable (@in_guaranteed Notification) -> ()",
     "symbolLocation": 116
    },
    {
     "imageIndex": 4,
     "imageOffset": 469464,
     "symbol": "__CFNOTIFICATIONCENTER_IS_CALLING_OUT_TO_AN_OBSERVER__",
     "symbolLocation": 128
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044668,
     "symbol": "___CFXRegistrationPost_block_invoke",
     "symbolLocation": 92
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044480,
     "symbol": "_CFXRegistrationPost",
     "symbolLocation": 440
    },
    {
     "imageIndex": 4,
     "imageOffset": 267272,
     "symbol": "_CFXNotificationPost",
     "symbolLocation": 740
    },
    {
     "imageIndex": 5,
     "imageOffset": 431636,
     "symbol": "-[NSView _postFrameChangeNotification]",
     "symbolLocation": 240
    },
    {
     "imageIndex": 5,
     "imageOffset": 431112,
     "symbol": "-[NSView setFrameOrigin:]",
     "symbolLocation": 616
    },
    {
     "imageIndex": 5,
     "imageOffset": 3201020,
     "symbol": "-[_NSThemeWidget setFrameOrigin:]",
     "symbolLocation": 60
    },
    {
     "imageIndex": 0,
     "imageOffset": 26184,
     "symbol": "BoardWindow.placeTrafficLights()",
     "symbolLocation": 816
    },
    {
     "imageIndex": 0,
     "imageOffset": 28020,
     "symbol": "closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 164
    },
    {
     "imageIndex": 0,
     "imageOffset": 33472,
     "symbol": "partial apply for closure #1 in closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 16
    },
    {
     "imageIndex": 0,
     "imageOffset": 25108,
     "symbol": "specialized static MainActor.assumeIsolated<A>(_:file:line:)",
     "symbolLocation": 132
    },
    {
     "imageIndex": 0,
     "imageOffset": 27836,
     "symbol": "closure #2 in BoardWindow.init(page:)",
     "symbolLocation": 76
    },
    {
     "imageIndex": 0,
     "imageOffset": 28192,
     "symbol": "thunk for @escaping @callee_guaranteed @Sendable (@in_guaranteed Notification) -> ()",
     "symbolLocation": 116
    },
    {
     "imageIndex": 4,
     "imageOffset": 469464,
     "symbol": "__CFNOTIFICATIONCENTER_IS_CALLING_OUT_TO_AN_OBSERVER__",
     "symbolLocation": 128
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044668,
     "symbol": "___CFXRegistrationPost_block_invoke",
     "symbolLocation": 92
    },
    {
     "imageIndex": 4,
     "imageOffset": 1044480,
     "symbol": "_CFXRegistrationPost",
     "symbolLocation": 440
    },
    {
     "imageIndex": 4,
     "imageOffset": 267272,
     "symbol": "_CFXNotificationPost",
     "symbolLocation": 740
    },
    {
     "imageIndex": 5,
     "imageOffset": 431636,
     "symbol": "-[NSView _postFrameChangeNotification]",
     "symbolLocation": 240
    },
    {
     "imageIndex": 5,
     "imageOffset": 431112,
     "symbol": "-[NSView setFrameOrigin:]",
     "symbolLocation": 616
    },
    {
     "imageIndex": 5,
     "imageOffset": 430468,
     "symbol": "-[_NSThemeWidget setFrameOrigin:ignoreRentry:]",
     "symbolLocation": 76
    },
    {
     "imageIndex": 5,
     "imageOffset": 427616,
     "symbol": "-[NSThemeFrame _updateButtonPositions]",
     "symbolLocation": 148
    },
    {
     "imageIndex": 5,
     "imageOffset": 421100,
     "symbol": "-[NSThemeFrame _tileTitlebarAndRedisplay:]",
     "symbolLocation": 64
    },
    {
     "imageIndex": 5,
     "imageOffset": 510644,
     "symbol": "-[NSThemeFrame setFrameSize:]",
     "symbolLocation": 348
    },
    {
     "imageIndex": 5,
     "imageOffset": 508832,
     "symbol": "-[NSWindow _oldPlaceWindow:fromServer:]",
     "symbolLocation": 612
    },
    {
     "imageIndex": 5,
     "imageOffset": 505960,
     "symbol": "-[NSWindow _setFrameCommon:display:fromServer:]",
     "symbolLocation": 1876
    },
    {
     "imageIndex": 5,
     "imageOffset": 3173636,
     "symbol": "-[NSWindow(NSWindowResizing) _resizeWithEvent:]",
     "symbolLocation": 1688
    },
    {
     "imageIndex": 5,
     "imageOffset": 2264812,
     "symbol": "-[NSTitledFrame attemptResizeWithEvent:]",
     "symbolLocation": 156
    },
    {
     "imageIndex": 5,
     "imageOffset": 2264320,
     "symbol": "-[NSThemeFrame handleMouseDown:]",
     "symbolLocation": 196
    },
    {
     "imageIndex": 5,
     "imageOffset": 2743800,
     "symbol": "-[NSThemeFrame mouseDown:]",
     "symbolLocation": 32
    },
    {
     "imageIndex": 5,
     "imageOffset": 1895524,
     "symbol": "-[NSWindow(NSEventRouting) _handleMouseDownEvent:isDelayedEvent:]",
     "symbolLocation": 3696
    },
    {
     "imageIndex": 5,
     "imageOffset": 1430052,
     "symbol": "-[NSWindow(NSEventRouting) _reallySendEvent:isDelayedEvent:]",
     "symbolLocation": 492
    },
    {
     "imageIndex": 5,
     "imageOffset": 1429140,
     "symbol": "-[NSWindow(NSEventRouting) sendEvent:]",
     "symbolLocation": 380
    },
    {
     "imageIndex": 5,
     "imageOffset": 12375240,
     "symbol": "-[NSApplication(NSEventRouting) sendEvent:]",
     "symbolLocation": 1276
    },
    {
     "imageIndex": 5,
     "imageOffset": 8496856,
     "symbol": "-[NSApplication _handleEvent:]",
     "symbolLocation": 60
    },
    {
     "imageIndex": 5,
     "imageOffset": 180580,
     "symbol": "-[NSApplication run]",
     "symbolLocation": 408
    },
    {
     "imageIndex": 0,
     "imageOffset": 6296,
     "symbol": "main",
     "symbolLocation": 88
    },
    {
     "imageIndex": 6,
     "imageOffset": 132324,
     "symbol": "start",
     "symbolLocation": 6992
    }
   ]
  },
  {
   "id": 2,
   "frames": [
    {
     "imageIndex": 4,
     "imageOffset": 1,
     "symbol": "FAKE_OTHER_THREAD_SYMBOL",
     "symbolLocation": 4
    }
   ]
  }
 ],
 "usedImages": [
  {
   "name": "Sidetrack",
   "path": "/Users/someone/FAKE-PATH/Sidetrack",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "libobjc-trampolines.dylib",
   "path": "/Users/someone/FAKE-PATH/libobjc-trampolines.dylib",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "AGXMetalG14X",
   "path": "/Users/someone/FAKE-PATH/AGXMetalG14X",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "AppleMetalOpenGLRenderer",
   "path": "/Users/someone/FAKE-PATH/AppleMetalOpenGLRenderer",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "CoreFoundation",
   "path": "/Users/someone/FAKE-PATH/CoreFoundation",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "AppKit",
   "path": "/Users/someone/FAKE-PATH/AppKit",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "dyld",
   "path": "/Users/someone/FAKE-PATH/dyld",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "???",
   "path": "/Users/someone/FAKE-PATH/x",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "libsystem_platform.dylib",
   "path": "/Users/someone/FAKE-PATH/libsystem_platform.dylib",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "libsystem_kernel.dylib",
   "path": "/Users/someone/FAKE-PATH/libsystem_kernel.dylib",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "libsystem_pthread.dylib",
   "path": "/Users/someone/FAKE-PATH/libsystem_pthread.dylib",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "JavaScriptCore",
   "path": "/Users/someone/FAKE-PATH/JavaScriptCore",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "WebKit",
   "path": "/Users/someone/FAKE-PATH/WebKit",
   "uuid": "FAKE-UUID-0000"
  },
  {
   "name": "CoreVideo",
   "path": "/Users/someone/FAKE-PATH/CoreVideo",
   "uuid": "FAKE-UUID-0000"
  }
 ]
}
"""#
