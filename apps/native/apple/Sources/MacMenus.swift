import AppKit

extension MacApplication: NSMenuItemValidation {
    func installMenus() {
        let main = NSMenu()
        func submenu(_ title: String) -> NSMenu {
            let menu = NSMenu(title: title)
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            item.submenu = menu
            main.addItem(item)
            return menu
        }
        @discardableResult
        func item(_ menu: NSMenu, _ title: String, _ action: Selector, _ key: String = "",
                  _ modifiers: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
            let result = NSMenuItem(title: title, action: action, keyEquivalent: key)
            result.keyEquivalentModifierMask = modifiers
            result.target = target
            menu.addItem(result)
            return result
        }
        func fileCommand(_ menu: NSMenu, _ action: Command, _ title: String, _ key: String,
                         _ modifiers: NSEvent.ModifierFlags = .command) {
            let result = item(menu, title, #selector(runMenuCommand(_:)), key, modifiers, target: self)
            result.representedObject = action.rawValue
        }

        let application = submenu("Co-Growth Local")
        item(application, localize("About Co-Growth Local", "关于 Co-Growth 本地版"),
             #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        application.addItem(.separator())
        item(application, localize("Hide Co-Growth Local", "隐藏 Co-Growth 本地版"),
             #selector(NSApplication.hide(_:)), "h")
        item(application, localize("Hide Others", "隐藏其他"), #selector(NSApplication.hideOtherApplications(_:)),
             "h", [.option, .command])
        item(application, localize("Show All", "全部显示"), #selector(NSApplication.unhideAllApplications(_:)))
        application.addItem(.separator())
        item(application, localize("Quit Co-Growth Local", "退出 Co-Growth 本地版"),
             #selector(NSApplication.terminate(_:)), "q")

        let file = submenu(localize("File", "文件"))
        fileCommand(file, .new, localize("New Graph", "新建图文档"), "n")
        fileCommand(file, .newExtended, localize("New Live Graph", "新建活图文档"), "n", [.command, .shift])
        item(file, localize("Open…", "打开…"), #selector(openDocuments), "o", target: self)
        file.addItem(.separator())
        fileCommand(file, .save, localize("Save", "保存"), "s")
        fileCommand(file, .export, localize("Save a Copy As…", "另存副本为…"), "s", [.command, .shift])
        fileCommand(file, .duplicate, localize("Duplicate in Local Library", "在本机库中创建副本"), "d", [.command, .shift])
        file.addItem(.separator())
        fileCommand(file, .close, localize("Close", "关闭"), "w")
        item(file, localize("Close Window", "关闭窗口"), #selector(NSWindow.performClose(_:)), "w", [.command, .shift])

        // Keep editing in the first responder, including WebKit's selection,
        // input methods and the controls of the system Open/Save panels.
        let edit = submenu(localize("Edit", "编辑"))
        item(edit, localize("Undo", "撤销"), NSSelectorFromString("undo:"), "z")
        item(edit, localize("Redo", "重做"), NSSelectorFromString("redo:"), "z", [.command, .shift])
        edit.addItem(.separator())
        item(edit, localize("Cut", "剪切"), NSSelectorFromString("cut:"), "x")
        item(edit, localize("Copy", "复制"), NSSelectorFromString("copy:"), "c")
        item(edit, localize("Paste", "粘贴"), NSSelectorFromString("paste:"), "v")
        item(edit, localize("Paste and Match Style", "粘贴并匹配样式"),
             NSSelectorFromString("pasteAsPlainText:"), "v", [.command, .shift, .option])
        item(edit, localize("Select All", "全选"), NSSelectorFromString("selectAll:"), "a")

        let view = submenu(localize("View", "显示"))
        item(view, localize("Enter Full Screen", "进入全屏幕"), #selector(NSWindow.toggleFullScreen(_:)),
             "f", [.control, .command])
        let windows = submenu(localize("Window", "窗口"))
        item(windows, localize("Minimize", "最小化"), #selector(NSWindow.performMiniaturize(_:)), "m")
        item(windows, localize("Zoom", "缩放"), #selector(NSWindow.performZoom(_:)))
        windows.addItem(.separator())
        fileCommand(windows, .previous, localize("Previous Document", "上一个文档"), "[", [.command, .shift])
        fileCommand(windows, .next, localize("Next Document", "下一个文档"), "]", [.command, .shift])
        item(windows, localize("Show Local Library", "显示本机库"), #selector(showLibrary), "1", target: self)
        NSApp.mainMenu = main
        NSApp.windowsMenu = windows
    }

    private func menuAction(_ item: NSMenuItem) -> Command? {
        guard let id = item.representedObject as? String else { return nil }
        return Command(rawValue: id)
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if menuItem.action == #selector(showLibrary) { return true }
        guard canUseMenu else { return false }
        switch menuAction(menuItem) {
        case .export, .duplicate, .previous, .next: return documentOpen
        case .save, .close: return window?.isVisible == true
        default: return true
        }
    }

    @objc private func runMenuCommand(_ sender: NSMenuItem) {
        guard canUseMenu, let action = menuAction(sender) else { return }
        if action == .close && !documentOpen {
            window?.performClose(nil)
            return
        }
        if window?.isVisible != true { showLibrary() }
        command(action) { ok in if !ok { NSSound.beep() } }
    }
}
