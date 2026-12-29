import AppKit
import WebKit

// The page may ask for the system picker. It cannot supply a path, receive
// the folder's contents, or approve an agent through this message handler.
@MainActor
final class MacRoomPicker: NSObject, WKScriptMessageHandlerWithReply {
    private weak var host: LocalHost?
    private var selected: URL?
    private var generation = 0
    private let worker = DispatchQueue(label: "cn.cogrowth.local.room-choice", qos: .userInitiated)

    init(host: LocalHost) {
        self.host = host
        super.init()
        host.web.configuration.userContentController.addScriptMessageHandler(
            self, contentWorld: .page, name: "cgRoom")
    }

    func clear() {
        generation += 1
        let previous = selected
        selected = nil
        worker.async {
            _ = cg_local_room_choice(nil, nil, nil)
            // The open panel granted this scope. Keep it only until the
            // user approves or dismisses the request. Never save a bookmark.
            previous?.stopAccessingSecurityScopedResource()
        }
    }

    func end() {
        // Invalidate access before the close notification returns. Releasing
        // file access stays on the serial queue behind any outstanding review.
        guard let host, host.state != .starting else { return }
        cg_local_end_room()
        clear()
        if host.state == .ready {
            host.web.evaluateJavaScript("window.dispatchEvent(new Event('cg-room-ended'))")
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard let host, host.state == .ready, message.webView === host.web,
              message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, host.local(url),
              let body = message.body as? [String: String] else { replyHandler("invalid", nil); return }
        if body["action"] == "clear" {
            clear()
            replyHandler("cleared", nil)
            return
        }
        guard body["action"] == "choose", let space = body["space"], let view = body["view"],
              [space, view].allSatisfy({ !$0.isEmpty && $0.utf8.count <= 256 && !$0.utf8.contains(0) }),
              let window = host.web.window, window.isKeyWindow, window.attachedSheet == nil else {
            replyHandler("invalid", nil)
            return
        }
        clear()
        let ticket = generation
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = false
        panel.allowsMultipleSelection = false
        panel.resolvesAliases = false
        panel.showsHiddenFiles = true
        panel.prompt = localize("Review Request", "核对请求")
        panel.message = localize("Press ⇧⌘G and paste the request folder from the plugin. Review access on the canvas.",
                                 "按 ⇧⌘G 粘贴插件给出的请求目录。回到画布后再确认权限。")
        panel.beginSheetModal(for: window) { [weak self] result in
            guard result == .OK, let directory = panel.url else { replyHandler("cancel", nil); return }
            guard let self, ticket == self.generation, directory.isFileURL,
                  (directory.host ?? "").isEmpty || directory.host == "localhost" else {
                directory.stopAccessingSecurityScopedResource()
                replyHandler("cancel", nil)
                return
            }
            self.selected = directory
            self.worker.async { [weak self] in
                let valid = directory.path.withCString { path in
                    space.withCString { spaceID in
                        view.withCString { viewID in cg_local_room_choice(path, spaceID, viewID) == 1 }
                    }
                }
                DispatchQueue.main.async { [weak self] in
                    guard let self, ticket == self.generation else { replyHandler("cancel", nil); return }
                    if valid {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 610) { [weak self] in
                            if self?.generation == ticket { self?.clear() }
                        }
                    } else { self.clear() }
                    replyHandler(valid ? "review" : "invalid", nil)
                }
            }
        }
    }
}
