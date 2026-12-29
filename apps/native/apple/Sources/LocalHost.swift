import SwiftUI
import WebKit

// This runs off the main thread, including the first database migration.
// No path, private URL, credential or document body is written to logs.
private func launchService() -> URL? {
    do {
        let manager = FileManager.default
        let support = try manager.url(for: .applicationSupportDirectory,
                                      in: .userDomainMask, appropriateFor: nil, create: true)
        #if os(macOS)
        // Keep separately packaged applications isolated even on an unsigned
        // developer launch without an App Sandbox container.
        let folder = Bundle.main.bundleIdentifier ?? "cn.cogrowth.local"
        guard !folder.isEmpty, folder != ".", folder != "..", !folder.contains("/") else { return nil }
        #else
        let folder = "cn.cogrowth.local"
        #endif
        var root = support.appendingPathComponent(folder, isDirectory: true)
        try manager.createDirectory(at: root, withIntermediateDirectories: true,
                                    attributes: [.posixPermissions: 0o700])
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try root.setResourceValues(flags)
        var buffer = [CChar](repeating: 0, count: Int(CG_LOCAL_URL_BYTES))
        let result = root.path.withCString { path in
            buffer.withUnsafeMutableBufferPointer { output in
                cg_local_entry(path, output.baseAddress, output.count)
            }
        }
        guard result == 1 else { return nil }
        return URL(string: String(cString: buffer))
    } catch {
        return nil
    }
}

@MainActor
final class LocalHost: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    enum State { case starting, ready, failed }
    @Published private(set) var state: State = .starting
    let web: WKWebView
    private var started = false
    private var port: Int?
    var downloads = [ObjectIdentifier: URL]()
    #if os(iOS)
    var exportDirectory: URL?
    private var pendingFiles: [URL] = []
    private let imports = DispatchQueue(label: "cn.cogrowth.local.imports", qos: .userInitiated)
    #endif

    override init() {
        let config = WKWebViewConfiguration()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        #if os(iOS)
        config.applicationNameForUserAgent = "CoGrowthLocal/iOS"
        #else
        config.applicationNameForUserAgent = "CoGrowthLocal/macOS"
        #endif
        web = WKWebView(frame: .zero, configuration: config)
        super.init()
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        #if os(iOS)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        #endif
    }

    func startIfNeeded() {
        if !started { start() }
    }

    func start() {
        started = true
        state = .starting
        DispatchQueue.global(qos: .userInitiated).async {
            let entry = launchService()
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                guard let entry, let number = entry.port, number > 1023, number <= 65535,
                      entry.fragment?.hasPrefix("unlock=") == true else {
                    self.state = .failed
                    return
                }
                self.port = number
                guard self.local(entry) else { self.state = .failed; return }
                self.web.load(URLRequest(url: entry, cachePolicy: .reloadIgnoringLocalCacheData))
            }
        }
    }

    func flush() {
        if state == .ready {
            web.evaluateJavaScript("window.dispatchEvent(new Event('cg-native-save'))")
        }
    }

    #if os(iOS)
    func resume() {
        guard state == .ready else { return }
        web.evaluateJavaScript("window.dispatchEvent(new Event('cg-native-resume'))")
        receivePending()
    }

    func receive(_ url: URL) {
        guard url.isFileURL, ["cgraph", "cgraphx"].contains(url.pathExtension.lowercased()),
              pendingFiles.count < 16 else { return }
        pendingFiles.append(url)
        receivePending()
    }

    private func receivePending() {
        guard state == .ready, !pendingFiles.isEmpty else { return }
        let urls = pendingFiles
        pendingFiles.removeAll()
        for url in urls {
            imports.async { [weak self] in
                let accepted = importGraph(url)
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    if accepted {
                        self.web.evaluateJavaScript("window.dispatchEvent(new Event('cg-document-open'))")
                    } else {
                        self.importFailed()
                    }
                }
            }
        }
    }
    #endif

    func local(_ url: URL) -> Bool {
        port != nil && url.scheme == "http" && url.host == "127.0.0.1" && url.port == port
            && url.user == nil && url.password == nil && url.query == nil
            && ["/", "/index.html"].contains(url.path)
    }

    private func ownBlob(_ url: URL) -> Bool {
        guard let port else { return false }
        return url.absoluteString.hasPrefix("blob:http://127.0.0.1:\(port)/")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == true && local(url) {
            decisionHandler(.allow)
            return
        }
        if action.shouldPerformDownload && action.sourceFrame.isMainFrame && ownBlob(url) {
            decisionHandler(.download)
            return
        }
        decisionHandler(.cancel)
        guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
              url.absoluteString.withCString({ cg_local_external($0) }) == 1 else { return }
        #if os(iOS)
        UIApplication.shared.open(url)
        #else
        NSWorkspace.shared.open(url)
        #endif
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction,
                 didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let current = webView.url, local(current) else { state = .failed; return }
        state = .ready
        #if os(iOS)
        receivePending()
        #endif
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if state == .starting { state = .failed }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        if state == .starting { state = .failed }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        state = .failed
    }
}
