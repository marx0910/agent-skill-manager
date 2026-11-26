import AppKit
import OSLog
import UniformTypeIdentifiers
import WebKit

private let themeKey = "skill-dock-theme"
private let languageKey = "skill-dock-locale"
private let pageSizeKey = "skill-dock-page-size"
private let historyPageSizeKey = "skill-dock-history-page-size"

let desktopAppName = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "Agent skill manager"

func desktopText(_ english: String, _ chinese: String) -> String {
    let preferred = UserDefaults.standard.string(forKey: languageKey) ?? Locale.preferredLanguages.first ?? "en"
    return preferred.hasPrefix("zh") ? chinese : english
}

@MainActor
final class DashboardWindow: NSWindowController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private let log = Logger(subsystem: "com.skilldock.macos", category: "dashboard")
    private let onRetry: () -> Void
    private let onLanguageChanged: () -> Void
    private let host = NSView()
    private let status = NSVisualEffectView()
    private let progress = NSProgressIndicator()
    private let statusTitle = NSTextField(labelWithString: "")
    private let statusMessage = NSTextField(wrappingLabelWithString: "")
    private let retryButton = NSButton()
    private var webView: WKWebView?
    private var session: Backend.Session?
    private var ready = false

    init(onRetry: @escaping () -> Void, onLanguageChanged: @escaping () -> Void) {
        self.onRetry = onRetry
        self.onLanguageChanged = onLanguageChanged
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1230, height: 780),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        super.init(window: window)
        window.title = desktopAppName
        window.contentMinSize = NSSize(width: 790, height: 560)
        window.collectionBehavior = [.fullScreenPrimary]
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("SkillDockDashboard")
        window.contentView = host
        buildStatusView()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Use init(onRetry:onLanguageChanged:)") }

    func show(_ state: Backend.State) {
        switch state {
        case .stopped, .starting:
            session = nil
            removeDashboard()
            showStatus()
        case .running(let session):
            load(session)
        case .failed(let message):
            session = nil
            removeDashboard()
            showStatus(error: message)
        }
    }

    func activateImport() {
        performPageAction("""
            const openImport = () => document.querySelector('.import-button:enabled')?.click();
            if (document.querySelector('.history-view')) {
                document.querySelector('.workspace-sections button:first-child')?.click();
                requestAnimationFrame(openImport);
            } else {
                openImport();
            }
            """)
    }

    func activateRefresh() {
        performPageAction("document.querySelector('.refresh-button:enabled')?.click()")
    }

    private func performPageAction(_ action: String) {
        guard ready, window?.isKeyWindow == true else { return }
        webView?.evaluateJavaScript("if (!document.querySelector('dialog[open]')) { \(action); }", completionHandler: nil)
    }

    private func buildStatusView() {
        status.material = .windowBackground
        status.blendingMode = .withinWindow
        host.addSubview(status)
        pin(status)

        progress.style = .spinning
        progress.controlSize = .small
        progress.setAccessibilityLabel(desktopText("Loading", "正在载入"))
        statusTitle.font = .systemFont(ofSize: 21, weight: .semibold)
        statusTitle.alignment = .center
        statusMessage.font = .systemFont(ofSize: 13)
        statusMessage.textColor = .secondaryLabelColor
        statusMessage.alignment = .center
        retryButton.bezelStyle = .rounded
        retryButton.target = self
        retryButton.action = #selector(retry)
        retryButton.keyEquivalent = "\r"

        let stack = NSStackView(views: [progress, statusTitle, statusMessage, retryButton])
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 10
        status.addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: status.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: status.centerYAnchor),
            stack.widthAnchor.constraint(lessThanOrEqualToConstant: 440),
            statusMessage.widthAnchor.constraint(lessThanOrEqualTo: stack.widthAnchor),
        ])
    }

    private func pin(_ view: NSView) {
        view.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            view.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            view.topAnchor.constraint(equalTo: host.topAnchor),
            view.bottomAnchor.constraint(equalTo: host.bottomAnchor),
        ])
    }

    private func showStatus(error: String? = nil) {
        ready = false
        status.isHidden = false
        statusTitle.stringValue = error == nil
            ? desktopText("Opening \(desktopAppName)…", "正在打开 \(desktopAppName)…")
            : desktopText("\(desktopAppName) couldn’t open", "无法打开 \(desktopAppName)")
        statusMessage.stringValue = error ?? ""
        statusMessage.isHidden = error == nil
        retryButton.title = desktopText("Retry", "重试")
        retryButton.isHidden = error == nil
        progress.isHidden = error != nil
        if error == nil { progress.startAnimation(nil) } else { progress.stopAnimation(nil) }
    }

    @objc private func retry() {
        if let session { load(session) } else { onRetry() }
    }

    private func load(_ session: Backend.Session) {
        removeDashboard()
        self.session = session
        showStatus()

        let defaults = UserDefaults.standard
        let preferences = [
            themeKey: defaults.string(forKey: themeKey) ?? "system",
            languageKey: desktopText("en", "zh-CN"),
            pageSizeKey: defaults.string(forKey: pageSizeKey) ?? "10",
            historyPageSizeKey: defaults.string(forKey: historyPageSizeKey) ?? "10",
        ]
        guard let resource = Bundle.main.url(forResource: "desktop", withExtension: "js"),
              let bridge = try? String(contentsOf: resource, encoding: .utf8),
              let data = try? JSONSerialization.data(withJSONObject: preferences),
              let json = String(data: data, encoding: .utf8) else {
            log.error("event=bridge_unavailable")
            showStatus(error: desktopText("The dashboard files are incomplete. Reinstall \(desktopAppName).", "后台资源不完整。请重新安装 \(desktopAppName)。"))
            return
        }

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        let controller = configuration.userContentController
        controller.add(self, name: "desktopPreference")
        controller.addScriptMessageHandler(self, contentWorld: .page, name: "desktopCopy")
        controller.addUserScript(WKUserScript(source: "globalThis.skillDockDesktopPreferences = \(json);\n\(bridge)",
                                              injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        webView = view
        host.addSubview(view, positioned: .below, relativeTo: status)
        pin(view)
        configuration.websiteDataStore.httpCookieStore.setCookie(session.cookie) { [weak self, weak view] in
            guard let self, let view, webView === view else { return }
            view.load(URLRequest(url: session.url))
        }
    }

    private func removeDashboard() {
        guard let view = webView else { return }
        webView = nil
        view.stopLoading()
        view.configuration.userContentController.removeScriptMessageHandler(forName: "desktopPreference")
        view.configuration.userContentController.removeScriptMessageHandler(forName: "desktopCopy", contentWorld: .page)
        view.removeFromSuperview()
    }

    private func meetsOrigin(_ url: URL?) -> Bool {
        guard let url, let origin = session?.url else { return false }
        return url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port
    }

    private func trusts(_ frame: WKFrameInfo, in view: WKWebView?) -> Bool {
        guard let view else { return false }
        return view === webView && frame.isMainFrame && meetsOrigin(frame.request.url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        let url = navigationAction.request.url
        let allowed = webView === self.webView && navigationAction.targetFrame?.isMainFrame == true
            && meetsOrigin(url) && (url?.path == "/" || url?.path == "") && url?.query == nil
        return allowed ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard webView === self.webView, navigationResponse.isForMainFrame,
              meetsOrigin(navigationResponse.response.url),
              let response = navigationResponse.response as? HTTPURLResponse else {
            return .cancel
        }
        if (200..<300).contains(response.statusCode) && navigationResponse.canShowMIMEType {
            return .allow
        }
        showNavigationFailure(code: response.statusCode)
        return .cancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === self.webView, meetsOrigin(webView.url) else { return }
        Task { [weak self, weak webView] in
            guard let self, let webView else { return }
            for _ in 0..<40 {
                guard webView === self.webView else { return }
                let mounted = try? await webView.evaluateJavaScript("Boolean(document.querySelector('.app-header'))") as? Bool
                guard webView === self.webView else { return }
                if mounted == true {
                    ready = true
                    progress.stopAnimation(nil)
                    status.isHidden = true
                    window?.makeFirstResponder(webView)
                    log.info("event=dashboard_loaded")
                    return
                }
                try? await Task.sleep(for: .milliseconds(150))
            }
            guard webView === self.webView else { return }
            log.error("event=dashboard_render_timeout")
            showRetry()
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let failure = error as NSError
        guard webView === self.webView, !(failure.domain == NSURLErrorDomain && failure.code == NSURLErrorCancelled) else { return }
        showNavigationFailure(code: failure.code)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard webView === self.webView else { return }
        showNavigationFailure(code: (error as NSError).code)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === self.webView else { return }
        showNavigationFailure(code: WKError.webContentProcessTerminated.rawValue)
    }

    private func showNavigationFailure(code: Int) {
        log.error("event=dashboard_load_failed code=\(code, privacy: .public)")
        showRetry()
    }

    private func showRetry() {
        showStatus(error: desktopText("The local dashboard couldn’t load. Retry to open it again.", "本机后台载入失败。请重试。"))
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        guard ready, trusts(frame, in: webView), let window else {
            return nil
        }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = !parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        if !parameters.allowsDirectories { panel.allowedContentTypes = [.zip] }
        let response = await panel.beginSheetModal(for: window)
        return response == .OK ? panel.urls : nil
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "desktopPreference", trusts(message.frameInfo, in: message.webView),
              let preference = message.body as? [String: String],
              let key = preference["key"], let value = preference["value"] else { return }

        switch key {
        case themeKey: guard ["system", "light", "dark"].contains(value) else { return }
        case languageKey: guard ["en", "zh-CN"].contains(value) else { return }
        case pageSizeKey, historyPageSizeKey:
            guard let size = Int(value), size > 0, size <= 9_007_199_254_740_991 else { return }
        default: return
        }
        let defaults = UserDefaults.standard
        let changed = defaults.string(forKey: key) != value
        defaults.set(value, forKey: key)
        if changed && key == languageKey { onLanguageChanged() }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.name == "desktopCopy", ready, trusts(message.frameInfo, in: message.webView),
              let text = message.body as? String, text.utf8.count <= 16_384 else {
            return (nil, "Clipboard request denied")
        }
        let clipboard = NSPasteboard.general
        clipboard.clearContents()
        if clipboard.setString(text, forType: .string) {
            return (true, nil)
        }
        return (nil, "Clipboard unavailable")
    }
}
