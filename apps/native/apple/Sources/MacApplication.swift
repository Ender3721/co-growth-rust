import AppKit
import Combine
import SwiftUI
import UniformTypeIdentifiers
import WebKit

// One window owns one service and one WebKit instance. Closing the window
// leaves the app available to Finder and the Dock without starting a second
// server or racing the library lock.
@main
@MainActor
final class MacApplication: NSObject, NSApplicationDelegate, NSWindowDelegate {
    static func main() {
        let app = NSApplication.shared
        let delegate = MacApplication()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    let host = LocalHost()
    private(set) var window: NSWindow?
    private var picker: MacRoomPicker?
    private var titleObservation: NSKeyValueObservation?
    private var stateObservation: AnyCancellable?
    private enum CloseRequest { case window, quit }
    private var closeAfterDelivery: CloseRequest?
    private var checkingClose = false
    private var allowTermination = false
    private var pending: [URL] = []
    private var receiving = false
    private var waitingForEditor = false
    private var staged = false
    private var rejected = false
    private let imports = DispatchQueue(label: "cn.cogrowth.local.finder", qos: .userInitiated)
    private(set) var documentOpen = false

    var canUseMenu: Bool {
        host.state == .ready && !checkingClose && !receiving && window?.attachedSheet == nil
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        picker = MacRoomPicker(host: host)
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1150, height: 800),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false
        )
        self.window = window
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.isRestorable = false
        window.collectionBehavior = [.fullScreenPrimary]
        window.title = "Co-Growth Local"
        window.contentView = NSHostingView(rootView: LibraryView(host: host))
        window.contentMinSize = NSSize(width: 480, height: 480)
        window.center()
        window.setFrameAutosaveName("CoGrowthLibrary")
        installMenus()
        titleObservation = host.web.observe(\.title, options: [.initial, .new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.updateTitle() }
        }
        stateObservation = host.$state.sink { [weak self] state in
            if state == .ready {
                DispatchQueue.main.async { self?.receiveNext() }
            } else if state == .failed {
                DispatchQueue.main.async { self?.picker?.end() }
            }
        }
        showLibrary()
        host.startIfNeeded()
        #if CG_MAC_CHECK
        MacWindowCheck.start(self)
        #endif
    }

    private func updateTitle() {
        guard let window, let url = host.web.url, host.local(url) else { return }
        let title = host.web.title ?? ""
        let edited = title.hasPrefix("* ")
        let display = edited ? String(title.dropFirst(2)) : title
        let lower = display.lowercased()
        documentOpen = lower.hasSuffix(".cgraph · co-growth") || lower.hasSuffix(".cgraphx · co-growth")
        window.isDocumentEdited = documentOpen && edited
        window.title = display.isEmpty ? "Co-Growth Local" : String(display.prefix(220))
    }

    @objc func showLibrary() {
        guard let window else { return }
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(host.web)
        if #available(macOS 14.0, *) { NSApp.activate() }
        else { NSApp.activate(ignoringOtherApps: true) }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showLibrary()
        return true
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        if host.state == .ready {
            host.web.evaluateJavaScript("window.dispatchEvent(new Event('cg-native-resume'))")
        }
        receiveNext()
    }

    func applicationWillResignActive(_ notification: Notification) {
        if !checkingClose && window?.attachedSheet == nil { host.flush() }
    }

    @objc func openDocuments() {
        guard let window, canUseMenu else { return }
        showLibrary()
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = true
        panel.allowedContentTypes = [
            UTType(exportedAs: "cn.cogrowth.cgraph"), UTType(exportedAs: "cn.cogrowth.cgraphx")
        ]
        panel.message = localize("Edit a local copy. The original will stay unchanged.",
                                 "将打开可编辑的本地副本，原文件保持不变。")
        panel.beginSheetModal(for: window) { [weak self] result in
            if result == .OK { self?.receive(panel.urls) }
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        receive(urls)
    }

    func application(_ sender: NSApplication, openFiles filenames: [String]) {
        let accepted = receive(filenames.map { URL(fileURLWithPath: $0) })
        sender.reply(toOpenOrPrint: accepted ? .success : .failure)
    }

    @discardableResult
    private func receive(_ urls: [URL]) -> Bool {
        // A new Finder request supersedes a close queued for an earlier file.
        closeAfterDelivery = nil
        var accepted = false
        for url in urls {
            guard url.isFileURL, (url.host ?? "").isEmpty || url.host == "localhost",
                  ["cgraph", "cgraphx"].contains(url.pathExtension.lowercased()),
                  pending.count < 16 else {
                if url.isFileURL { url.stopAccessingSecurityScopedResource() }
                rejected = true
                continue
            }
            pending.append(url)
            accepted = true
        }
        showLibrary()
        receiveNext()
        return accepted
    }

    // Deliver one offer at a time. A burst of Finder events can arrive
    // before app launch, while React is mounting or during a save prompt.
    private func receiveNext() {
        guard let window, !checkingClose, !receiving, !waitingForEditor else { return }
        guard !pending.isEmpty else {
            if rejected && window.attachedSheet == nil {
                rejected = false
                host.importFailed()
            }
            return
        }
        guard host.state == .ready else { return }
        guard canUseMenu else { retryDelivery(); return }
        receiving = true
        if staged {
            command(.pending) { [weak self] ok in
                guard let self else { return }
                self.receiving = false
                let close = self.closeAfterDelivery
                self.closeAfterDelivery = nil
                guard ok else { self.retryDelivery(); return }
                self.pending.removeFirst()
                self.staged = false
                if let close, self.pending.isEmpty, !self.rejected, self.host.state == .ready {
                    self.checkClose(close)
                } else { self.receiveNext() }
            }
            return
        }
        let url = pending[0]
        command(.canOpen) { [weak self] ready in
            guard let self else { return }
            guard ready else {
                self.receiving = false
                self.retryDelivery()
                return
            }
            self.imports.async { [weak self] in
                let accepted = importGraph(url)
                // Release AppKit's implicit Finder / Open Panel access too.
                url.stopAccessingSecurityScopedResource()
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    self.receiving = false
                    if accepted { self.staged = true }
                    else {
                        self.pending.removeFirst()
                        self.rejected = true
                    }
                    self.receiveNext()
                }
            }
        }
    }

    private func retryDelivery() {
        guard !waitingForEditor else { return }
        waitingForEditor = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            self?.waitingForEditor = false
            self?.receiveNext()
        }
    }

    enum Command: String {
        case new, newExtended, save, duplicate, export, close, closeWindow, next, previous, pending, canOpen
    }

    func command(_ action: Command, completion: @escaping (Bool) -> Void) {
        guard host.state == .ready, let url = host.web.url, host.local(url) else {
            completion(false)
            return
        }
        host.web.callAsyncJavaScript(
            "return typeof window.__coGrowthMacCommand === 'function' && await window.__coGrowthMacCommand(action);",
            arguments: ["action": action.rawValue], in: nil, in: .page
        ) { result in
            if case .success(let value) = result { completion((value as? Bool) == true) }
            else { completion(false) }
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        checkClose(.window)
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if allowTermination || host.state != .ready || window?.isVisible != true { return .terminateNow }
        // Keep the normal event loop available for the editor's Save,
        // Discard or Cancel sheet, then request termination again on success.
        checkClose(.quit)
        return .terminateCancel
    }

    func windowWillClose(_ notification: Notification) {
        picker?.end()
    }

    private func checkClose(_ request: CloseRequest) {
        guard let window, !checkingClose, window.attachedSheet == nil else { return }
        if window.isMiniaturized { showLibrary() }
        if host.state != .ready { window.close(); return }
        guard host.downloads.isEmpty else { NSSound.beep(); return }
        // The library can already contain the new preview while WebKit is
        // still mounting the last tab. Resume the same unsaved-changes check
        // once, only for this delivery. Never retry a cancelled prompt.
        if receiving && staged && pending.count == 1 && !rejected {
            closeAfterDelivery = request
            return
        }
        guard !receiving && pending.isEmpty else { NSSound.beep(); return }
        checkingClose = true
        command(.closeWindow) { [weak self] ok in
            guard let self else { return }
            self.checkingClose = false
            guard ok && self.pending.isEmpty else {
                self.receiveNext()
                return
            }
            if request == .quit {
                self.picker?.end()
                self.allowTermination = true
                NSApp.terminate(nil)
            } else {
                self.window?.close()
            }
        }
    }
}
