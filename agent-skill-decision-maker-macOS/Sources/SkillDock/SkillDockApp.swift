import AppKit
import Combine

@MainActor
final class SkillDockApp: NSObject, NSApplicationDelegate {
    private let backend = Backend()
    private var stateObservation: AnyCancellable?
    private var dashboard: DashboardWindow?
    private var quitting = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        installMenus()
        let dashboard = DashboardWindow(onRetry: { [weak self] in self?.backend.start() },
                                        onLanguageChanged: { [weak self] in self?.installMenus() })
        self.dashboard = dashboard
        stateObservation = backend.$state.sink { [weak self] state in
            guard let self, !quitting else { return }
            dashboard.show(state)
        }
        dashboard.showWindow(nil)
        NSApp.activate(ignoringOtherApps: true)
        backend.start()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { dashboard?.showWindow(nil) }
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !quitting else { return .terminateLater }
        quitting = true
        DispatchQueue.main.async { [self] in
            backend.stop { sender.reply(toApplicationShouldTerminate: true) }
        }
        return .terminateLater
    }

    private func installMenus() {
        let main = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            let submenu = NSMenu(title: title)
            item.submenu = submenu
            main.addItem(item)
            return submenu
        }

        let app = menu(desktopAppName)
        app.addItem(withTitle: desktopText("About \(desktopAppName)", "关于 \(desktopAppName)"),
                    action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: desktopText("Hide \(desktopAppName)", "隐藏 \(desktopAppName)"), action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = app.addItem(withTitle: desktopText("Hide Others", "隐藏其他应用"), action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        app.addItem(withTitle: desktopText("Show All", "显示全部应用"), action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: desktopText("Quit \(desktopAppName)", "退出 \(desktopAppName)"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let file = menu(desktopText("File", "文件"))
        file.addItem(withTitle: desktopText("Import Skill…", "导入技能…"), action: #selector(importSkill), keyEquivalent: "i").target = self
        file.addItem(.separator())
        file.addItem(withTitle: desktopText("Close Window", "关闭窗口"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

        let edit = menu(desktopText("Edit", "编辑"))
        edit.addItem(withTitle: desktopText("Undo", "撤销"), action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: desktopText("Redo", "重做"), action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: desktopText("Cut", "剪切"), action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: desktopText("Copy", "复制"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: desktopText("Paste", "粘贴"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: desktopText("Select All", "全选"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

        let view = menu(desktopText("View", "显示"))
        view.addItem(withTitle: desktopText("Refresh", "刷新"), action: #selector(refresh), keyEquivalent: "r").target = self

        let window = menu(desktopText("Window", "窗口"))
        window.addItem(withTitle: desktopText("Minimize", "最小化"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: desktopText("Zoom", "缩放"), action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        NSApp.windowsMenu = window

        let help = menu(desktopText("Help", "帮助"))
        help.addItem(withTitle: desktopText("File Access…", "文件访问权限…"), action: #selector(showFileAccessHelp), keyEquivalent: "").target = self
        NSApp.helpMenu = help
        NSApp.mainMenu = main
    }

    @objc private func importSkill() { dashboard?.activateImport() }

    @objc private func refresh() { dashboard?.activateRefresh() }

    @objc private func showFileAccessHelp() {
        guard let window = dashboard?.window else { return }
        dashboard?.showWindow(nil)
        let alert = NSAlert()
        alert.messageText = desktopText("File access", "文件访问权限")
        alert.informativeText = desktopText(
            "\(desktopAppName) uses your current account to read and update agent skill directories. Use the system picker when importing a ZIP or folder. If macOS has denied access to a protected directory, review the app’s permissions under System Settings › Privacy & Security › Files and Folders.",
            "\(desktopAppName) 以当前账户读取和更新各 Agent 的技能目录。导入 ZIP 或文件夹时可使用系统选择器。如果 macOS 拒绝访问受保护目录，请在「系统设置 › 隐私与安全性 › 文件与文件夹」中检查应用的权限。"
        )
        alert.addButton(withTitle: desktopText("OK", "好"))
        alert.beginSheetModal(for: window)
    }
}
