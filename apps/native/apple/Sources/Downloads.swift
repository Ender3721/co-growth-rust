import SwiftUI
import WebKit

// WebKit does not hand a destination to JavaScript. Only an explicit blob
// export from our top-level document can reach this delegate.
extension LocalHost: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let name = (suggestedFilename as NSString).lastPathComponent
        guard !name.isEmpty, !name.hasPrefix("."), name.utf8.count <= 240,
              !name.contains(":"), !name.contains("\\"),
              name.rangeOfCharacter(from: .controlCharacters) == nil else {
            completionHandler(nil)
            exportFailed()
            return
        }
        let manager = FileManager.default
        let folder = manager.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try manager.createDirectory(at: folder, withIntermediateDirectories: false,
                                        attributes: [.posixPermissions: 0o700])
            let file = folder.appendingPathComponent(name)
            downloads[ObjectIdentifier(download)] = file
            completionHandler(file)
        } catch {
            completionHandler(nil)
            exportFailed()
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = downloads.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
            exportFailed()
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let directory = file.deletingLastPathComponent()
        #if os(iOS)
        guard let controller = presenter, exportDirectory == nil else {
            try? FileManager.default.removeItem(at: directory)
            exportFailed()
            return
        }
        exportDirectory = directory
        let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        picker.delegate = self
        controller.present(picker, animated: true)
        #else
        guard let window = web.window, window.attachedSheet == nil else {
            try? FileManager.default.removeItem(at: directory)
            exportFailed()
            return
        }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = file.lastPathComponent
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { [weak self] result in
            let manager = FileManager.default
            defer { try? manager.removeItem(at: directory) }
            guard result == .OK, let destination = panel.url else { return }
            defer { destination.stopAccessingSecurityScopedResource() }
            do {
                let data = try Data(contentsOf: file, options: .mappedIfSafe)
                try data.write(to: destination, options: .atomic)
            } catch { self?.exportFailed() }
        }
        #endif
    }
}

// Keep the provider's security scope and coordinated read open until Rust
// has persisted a separate local copy. No bookmark or provider URL is saved.
func importGraph(_ url: URL) -> Bool {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    let coordinator = NSFileCoordinator(filePresenter: nil)
    var problem: NSError?
    var accepted = false
    coordinator.coordinate(readingItemAt: url, options: .withoutChanges, error: &problem) { source in
        guard let values = try? source.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey]),
              values.isRegularFile == true, values.isSymbolicLink != true,
              let file = try? FileHandle(forReadingFrom: source) else { return }
        defer { try? file.close() }
        accepted = url.lastPathComponent.withCString { cg_local_offer($0, file.fileDescriptor) == 1 }
    }
    return problem == nil && accepted
}

#if os(iOS)
extension LocalHost: UIDocumentPickerDelegate {
    private func finishExport() {
        if let directory = exportDirectory { try? FileManager.default.removeItem(at: directory) }
        exportDirectory = nil
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finishExport() }
    func documentPicker(_ controller: UIDocumentPickerViewController,
                        didPickDocumentsAt urls: [URL]) { finishExport() }
}
#endif
