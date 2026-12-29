import SwiftUI
import WebKit

extension LocalHost {
    func importFailed() {
        ask(localize("Could not import the document. Choose a local .cgraph or .cgraphx file of up to 32 MB.",
                     "无法导入文档。请选择不超过 32 MB 的本地 .cgraph 或 .cgraphx 文件。"),
            initial: nil, cancellable: false) { _ in }
    }

    #if os(iOS)
    var presenter: UIViewController? {
        var top = web.window?.rootViewController
        while let shown = top?.presentedViewController { top = shown }
        return top
    }

    private func ask(_ message: String, initial: String?, cancellable: Bool,
                     answer: @escaping (String?) -> Void) {
        guard let controller = presenter, !controller.isBeingDismissed else { answer(nil); return }
        let alert = UIAlertController(title: "Co-Growth", message: message, preferredStyle: .alert)
        if let initial { alert.addTextField { $0.text = initial } }
        if cancellable {
            alert.addAction(UIAlertAction(title: localize("Cancel", "取消"), style: .cancel) { _ in
                answer(nil)
            })
        }
        alert.addAction(UIAlertAction(title: localize("OK", "确定"), style: .default) { [weak alert] _ in
            answer(alert?.textFields?.first?.text ?? "")
        })
        controller.present(alert, animated: true)
    }
    #else
    private func ask(_ message: String, initial: String?, cancellable: Bool,
                     answer: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = "Co-Growth"
        alert.informativeText = message
        alert.addButton(withTitle: localize("OK", "确定"))
        if cancellable { alert.addButton(withTitle: localize("Cancel", "取消")) }
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 25))
        if let initial {
            field.stringValue = initial
            alert.accessoryView = field
            alert.window.initialFirstResponder = field
        }
        answer(alert.runModal() == .alertFirstButtonReturn ? field.stringValue : nil)
    }

    // On iOS, WebKit presents its system document picker for file inputs.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = !parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        guard let window = webView.window, window.attachedSheet == nil else { completionHandler(nil); return }
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }
    #endif

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard frame.isMainFrame else { completionHandler(); return }
        ask(message, initial: nil, cancellable: false) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame else { completionHandler(false); return }
        ask(message, initial: nil, cancellable: true) { completionHandler($0 != nil) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        guard frame.isMainFrame else { completionHandler(nil); return }
        ask(prompt, initial: defaultText ?? "", cancellable: true, answer: completionHandler)
    }

    func exportFailed() {
        ask(localize("Could not export this file. Your local copy is unchanged.",
                     "导出失败，本地副本已保留。"), initial: nil, cancellable: false) { _ in }
    }
}
