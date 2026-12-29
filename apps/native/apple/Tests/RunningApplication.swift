// Inspect only a temporary, uniquely identified copy made by smoke-macos.sh.
// Do not send Apple events or request accessibility or screen-recording access.
import AppKit

guard CommandLine.arguments.count == 4 else { exit(2) }
let action = CommandLine.arguments[1]
let id = CommandLine.arguments[2]
let bundle = URL(fileURLWithPath: CommandLine.arguments[3]).resolvingSymlinksInPath()
guard id.hasPrefix("cn.cogrowth.local.verify."), Bundle(url: bundle)?.bundleIdentifier == id else { exit(2) }
let apps = NSRunningApplication.runningApplications(withBundleIdentifier: id)
    .filter { $0.bundleURL?.resolvingSymlinksInPath().path == bundle.path && !$0.isTerminated }
if apps.isEmpty { exit(0) }
guard apps.count == 1, let app = apps.first else { exit(3) }
switch action {
case "pid": print(app.processIdentifier)
case "quit": print(app.terminate() ? "requested" : "refused")
case "cleanup": _ = app.forceTerminate()
default: exit(2)
}
