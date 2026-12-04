import KeyboardShortcuts
import ServiceManagement
import SwiftUI

struct SettingsView: View {
    let server: Server
    @State private var loginItem = SMAppService.mainApp.status
    @State private var launchAtLogin = SettingsView.isOn(SMAppService.mainApp.status)
    @State private var loginItemError: String?
    /// "Always send" from the crash report question (CrashReports).
    @AppStorage(CrashReports.alwaysSendKey) private var alwaysSendCrashReports = false

    var body: some View {
        Form {
            KeyboardShortcuts.Recorder("Quick Add:", name: .quickAdd)

            Toggle("Launch at login", isOn: $launchAtLogin)
                .onChange(of: launchAtLogin) { _, on in setLaunchAtLogin(on) }
            if loginItem == .requiresApproval {
                LabeledContent("Allow Sidetrack in System Settings to finish.") {
                    Button("Open Login Items") { SMAppService.openSystemSettingsLoginItems() }
                }
                .font(.callout)
            }
            if let loginItemError {
                Text(loginItemError).font(.callout).foregroundStyle(.red)
            }

            Toggle("Send crash reports without asking", isOn: $alwaysSendCrashReports)

            LabeledContent("Server") {
                Text(server.url.absoluteString).textSelection(.enabled)
            }
            if server.isOverridden {
                Text("Set by the serverURL default. `defaults delete it.sidetrack.mac serverURL` and relaunch to go back.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
        .frame(width: 440)
        .fixedSize()
        // System Settings can change it while this is open.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            refreshLoginItem()
        }
    }

    private func refreshLoginItem() {
        loginItem = SMAppService.mainApp.status
        launchAtLogin = Self.isOn(loginItem)
    }

    /// Waiting for approval in System Settings counts as on, so the toggle
    /// doesn't snap back, and turning it off cancels the request.
    private static func isOn(_ status: SMAppService.Status) -> Bool {
        status == .enabled || status == .requiresApproval
    }

    /// Also called when refreshLoginItem moves the toggle to match the
    /// system, which needs nothing doing.
    private func setLaunchAtLogin(_ on: Bool) {
        guard on != Self.isOn(SMAppService.mainApp.status) else { return refreshLoginItem() }
        do {
            if on {
                try SMAppService.mainApp.register()
            } else {
                try SMAppService.mainApp.unregister()
            }
            loginItemError = nil
        } catch {
            loginItemError = error.localizedDescription
        }
        refreshLoginItem()
    }
}
