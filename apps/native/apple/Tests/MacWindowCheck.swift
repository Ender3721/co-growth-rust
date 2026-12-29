// This file is not part of either Xcode target. The verification build uses
// the regular app entry point with CG_MAC_CHECK and a fresh sandbox.
import AppKit
import WebKit

@MainActor
final class MacWindowCheck {
    enum Failure: Error { case unavailable, timedOut, failed }
    private let app: MacApplication
    private let output: URL
    private var step = "launch"
    private var web: WKWebView { app.host.web }

    static func start(_ application: MacApplication) {
        guard let id = Bundle.main.bundleIdentifier, id.hasPrefix("cn.cogrowth.local.verify."),
              let support = try? FileManager.default.url(for: .applicationSupportDirectory,
                  in: .userDomainMask, appropriateFor: nil, create: true),
              support.pathComponents.contains(id) else { return }
        let folder = support.appendingPathComponent(id + "/CoGrowthLocal/window-check",
                                                   isDirectory: true)
        let check = MacWindowCheck(app: application, output: folder)
        Task { await check.run() }
    }

    private init(app: MacApplication, output: URL) {
        self.app = app
        self.output = output
    }

    // Only the fixed sample and its empty guest library can be photographed.
    // No desktop capture, Accessibility permission or remote inspector.
    private func capture(_ name: String) async throws {
        try await Task.sleep(nanoseconds: 180_000_000)
        let image: NSImage = try await withCheckedThrowingContinuation { result in
            web.takeSnapshot(with: nil) { image, _ in
                if let image { result.resume(returning: image) }
                else { result.resume(throwing: Failure.unavailable) }
            }
        }
        guard let bytes = image.tiffRepresentation,
              let bitmap = NSBitmapImageRep(data: bytes), bitmap.pixelsWide > 300,
              let png = bitmap.representation(using: .png, properties: [:]) else { throw Failure.failed }
        try png.write(to: output.appendingPathComponent(name + ".png"), options: .atomic)
    }

    private func check(_ body: String) async -> Bool {
        guard app.host.state == .ready, let url = web.url, app.host.local(url) else { return false }
        return await withCheckedContinuation { result in
            web.callAsyncJavaScript(body, arguments: [:], in: nil, in: .page) { response in
                if case .success(let value) = response { result.resume(returning: (value as? Bool) == true) }
                else { result.resume(returning: false) }
            }
        }
    }

    private func waitFor(_ label: String, _ condition: () async -> Bool) async throws {
        step = label
        for _ in 0..<150 {
            if await condition() { return }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw Failure.timedOut
    }

    private func press(_ action: MacApplication.Command) throws {
        guard let bar = NSApp.mainMenu else { throw Failure.unavailable }
        for menu in bar.items.compactMap(\.submenu) {
            for item in menu.items where (item.representedObject as? String) == action.rawValue {
                guard app.validateMenuItem(item), let selector = item.action,
                      NSApp.sendAction(selector, to: item.target, from: item) else { throw Failure.failed }
                return
            }
        }
        throw Failure.unavailable
    }

    private func run() async {
        do {
            try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
            try await verify()
            try "passed".write(to: output.appendingPathComponent("status.txt"), atomically: true, encoding: .utf8)
        } catch {
            if app.window?.isVisible == true { try? await capture("problem") }
            try? step.write(to: output.appendingPathComponent("status.txt"), atomically: true, encoding: .utf8)
        }
    }

    private func verify() async throws {
        guard let window = app.window else { throw Failure.unavailable }
        try await waitFor("Finder document") {
            guard self.app.documentOpen, window.isVisible else { return false }
            return await self.check("""
                return document.querySelector('.cg-file-name strong')?.textContent === 'mentoring.zh-CN.cgraph'
                    && document.querySelectorAll('.cg-file-editor .react-flow__node').length === 2;
                """)
        }
        try await capture("document")
        step = "open reader"
        guard await check("""
            const button = document.querySelector('.react-flow__node[data-id="A"] .card-inspect');
            button?.click();
            return !!button;
            """) else { throw Failure.failed }
        try await waitFor("edit body") {
            await self.check("""
                const area = document.querySelector('dialog.canvas-reading-dialog[open] .canvas-reading-content');
                area?.click();
                return !!area;
                """)
        }
        try await waitFor("insert text") {
            await self.check("""
                const field = document.querySelector('.canvas-reading-editor [contenteditable="true"]');
                if (!field) return false;
                field.focus();
                return document.execCommand('insertText', false, 'Mac check ');
                """)
        }
        try await waitFor("window edited flag") {
            guard window.isDocumentEdited else { return false }
            return await self.check("""
                const button = document.querySelector('dialog.canvas-reading-dialog[open] .card-reader-toolbar > button');
                button?.click();
                return !!button;
                """)
        }
        try await waitFor("leave reader") {
            await self.check("return !document.querySelector('dialog[open]');")
        }
        window.performClose(nil)
        try await waitFor("unsaved prompt") {
            await self.check("return !!document.querySelector('dialog.cg-file-prompt[open] footer .cg-primary');")
        }
        try await capture("unsaved")
        guard await check("""
            document.querySelector('dialog.cg-file-prompt[open] footer button').click();
            return true;
            """) else { throw Failure.failed }
        try await waitFor("cancel close") {
            guard self.app.canUseMenu, window.isVisible, window.isDocumentEdited else { return false }
            return await self.check("return !document.querySelector('dialog[open]');")
        }
        step = "save menu"
        try press(.save)
        try await waitFor("save completed") {
            guard !window.isDocumentEdited, self.app.documentOpen else { return false }
            return await self.check("return !!document.querySelector('.lc-right > .cg-primary:not(:disabled) .lucide-check');")
        }
        window.performClose(nil)
        try await waitFor("close window") { !window.isVisible }
        _ = app.applicationShouldHandleReopen(NSApp, hasVisibleWindows: false)
        try await waitFor("reopen library") {
            guard window.isVisible, window === self.app.window, !window.isDocumentEdited else { return false }
            return await self.check("return !!document.querySelector('.cg-reopen');")
        }
        try await capture("reopened")
        step = "reopen saved document"
        guard await check("document.querySelector('.cg-reopen').click(); return true;") else { throw Failure.failed }
        try await waitFor("saved content") {
            await self.check("""
                return [...document.querySelectorAll('.react-flow__node')].some(n => n.textContent.includes('Mac check'));
                """)
        }
        try press(.close)
        try await waitFor("close document") {
            await self.check("return !document.querySelector('.cg-file-editor') && !!document.querySelector('.cg-reopen');")
        }
        step = "room picker registration"
        guard await check("""
            const picker = window.webkit?.messageHandlers?.cgRoom;
            if (!picker) return false;
            const invalid = await picker.postMessage({action:'invalid'});
            return invalid === 'invalid' && await picker.postMessage({action:'clear'}) === 'cleared';
            """) else { throw Failure.failed }
    }
}
