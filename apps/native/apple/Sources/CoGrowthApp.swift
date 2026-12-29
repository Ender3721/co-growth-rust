import SwiftUI
import WebKit

#if os(iOS)
@main
struct CoGrowthApp: App {
    var body: some Scene {
        WindowGroup { LibraryView() }
    }
}
#endif

struct LibraryView: View {
    #if os(iOS)
    @StateObject private var host = LocalHost()
    @Environment(\.scenePhase) private var phase
    #else
    @ObservedObject var host: LocalHost
    #endif

    var body: some View {
        ZStack {
            Browser(web: host.web)
                .opacity(host.state == .ready ? 1 : 0)
            if host.state == .starting {
                #if os(iOS)
                VStack(spacing: 24) {
                    Image("Brand").resizable().scaledToFit().frame(width: 76, height: 76)
                    ProgressView(localize("Opening this device’s library…", "正在打开本机库…"))
                }
                #else
                VStack(spacing: 18) {
                    Image(nsImage: NSApp.applicationIconImage).resizable().scaledToFit().frame(width: 84, height: 84)
                    ProgressView(localize("Opening this device’s library…", "正在打开本机库…"))
                }
                #endif
            } else if host.state == .failed {
                VStack(spacing: 18) {
                    Text(localize("Unable to open the local library. Check available storage and try again.",
                                  "无法打开本机库。请检查剩余存储空间后重试。"))
                    Button(localize("Try again", "重试")) { host.start() }
                        .buttonStyle(.borderedProminent)
                }.padding(24)
            }
        }
        .tint(Color(red: 0.06, green: 0.47, blue: 0.40))
        .onAppear { host.startIfNeeded() }
        #if os(iOS)
        .onOpenURL { url in host.receive(url) }
        .onChange(of: phase) { next in
            if next != .active { host.flush() }
            if next == .active { host.resume() }
        }
        #endif
    }
}

func localize(_ en: String, _ zh: String) -> String {
    Locale.preferredLanguages.first?.hasPrefix("zh") == true ? zh : en
}

#if os(iOS)
private struct Browser: UIViewRepresentable {
    let web: WKWebView
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
#else
private struct Browser: NSViewRepresentable {
    let web: WKWebView
    func makeNSView(context: Context) -> WKWebView { web }
    func updateNSView(_ view: WKWebView, context: Context) {}
}
#endif
