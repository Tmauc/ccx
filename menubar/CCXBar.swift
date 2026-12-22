import AppKit
import Foundation
import ServiceManagement

// CCXBar — a tiny native macOS menu bar app for ccx (Claude Context eXchange).
//
// It owns no logic of its own: it shells out to `ccx menubar` (which prints JSON)
// to build the menu, and to `ccx open <args…>` when you click an item (that opens
// a terminal running the real interactive command). Same bet as `ccx ui`: ccx
// produces the data, this app just renders it — no third-party menu bar host.

let REFRESH_INTERVAL = 20.0 // seconds; ccx also refreshes when the menu opens

// The ccx binary path is baked in at build time (see build.sh); if that didn't
// happen, fall back to the usual install locations, then bare "ccx".
func ccxBin() -> String {
    let baked = "@@CCX_BIN@@"
    if !baked.contains("@@"), FileManager.default.isExecutableFile(atPath: baked) { return baked }
    let home = NSHomeDirectory()
    let candidates = [
        "/opt/homebrew/bin/ccx", "/usr/local/bin/ccx",
        "\(home)/.local/bin/ccx", "\(home)/.bun/bin/ccx",
    ]
    for c in candidates where FileManager.default.isExecutableFile(atPath: c) { return c }
    return "ccx"
}

// GUI apps launched by launchd inherit a minimal PATH, so ccx (and the `claude`
// binary it calls) wouldn't be found. Augment PATH with the common locations.
func augmentedEnv() -> [String: String] {
    var env = ProcessInfo.processInfo.environment
    let home = NSHomeDirectory()
    let extra = "/opt/homebrew/bin:/usr/local/bin:\(home)/.local/bin:\(home)/.bun/bin"
    env["PATH"] = extra + ":" + (env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin")
    return env
}

// Run a command and capture stdout (blocking). Used off the main thread.
func runCapture(_ launchPath: String, _ args: [String]) -> String {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: launchPath)
    task.arguments = args
    task.environment = augmentedEnv()
    let pipe = Pipe()
    task.standardOutput = pipe
    task.standardError = Pipe()
    do { try task.run() } catch { return "" }
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    return String(data: data, encoding: .utf8) ?? ""
}

// Fire-and-forget: run `ccx <args…>` without blocking (menu click actions).
func runDetached(_ launchPath: String, _ args: [String]) {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: launchPath)
    task.arguments = args
    task.environment = augmentedEnv()
    task.standardOutput = Pipe()
    task.standardError = Pipe()
    try? task.run()
}

// MARK: - Data model (matches `ccx menubar` JSON)

struct Clickable: Decodable {
    let label: String
    let args: [String] // passed to `ccx open <args…>`
}

struct MenubarData: Decodable {
    let icon: String?
    let loggedIn: Int
    let accounts: [Clickable]
    let sessions: [Clickable]
    let usageTitle: String
    let usageLines: [String]
}

func fetchData() -> MenubarData? {
    let out = runCapture(ccxBin(), ["menubar"])
    guard let data = out.data(using: .utf8), !data.isEmpty else { return nil }
    return try? JSONDecoder().decode(MenubarData.self, from: data)
}

// MARK: - Launch at login (SMAppService.mainApp)

func loginEnabled() -> Bool { SMAppService.mainApp.status == .enabled }

func loginStatusString() -> String {
    switch SMAppService.mainApp.status {
    case .enabled: return "enabled"
    case .notRegistered: return "notRegistered"
    case .requiresApproval: return "requiresApproval"
    case .notFound: return "notFound"
    @unknown default: return "unknown"
    }
}

@discardableResult
func setLogin(_ enabled: Bool) -> Bool {
    do {
        if enabled, SMAppService.mainApp.status != .enabled {
            try SMAppService.mainApp.register()
        } else if !enabled, SMAppService.mainApp.status == .enabled {
            try SMAppService.mainApp.unregister()
        }
        return true
    } catch {
        NSLog("CCXBar: login toggle failed: \(error)")
        return false
    }
}

// MARK: - Menu bar app

class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    var statusItem: NSStatusItem!
    var timer: Timer?
    var data: MenubarData?

    func applicationDidFinishLaunching(_ notification: Notification) {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu
        updateIcon() // show something immediately

        // Enable auto-start once on first ever launch; respect the user afterwards.
        let defaults = UserDefaults.standard
        if !defaults.bool(forKey: "didInitialLoginSetup") {
            setLogin(true)
            defaults.set(true, forKey: "didInitialLoginSetup")
        }

        rebuildMenu() // placeholder until first fetch returns
        refreshAsync()
        timer = Timer.scheduledTimer(withTimeInterval: REFRESH_INTERVAL, repeats: true) { [weak self] _ in
            self?.refreshAsync()
        }
    }

    // Fetch off the main thread (ccx spawns `claude`, ~1s), then update on main.
    func refreshAsync() {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let d = fetchData()
            DispatchQueue.main.async {
                if let d = d { self?.data = d }
                self?.updateIcon()
                self?.rebuildMenu()
            }
        }
    }

    func updateIcon() {
        guard let button = statusItem.button else { return }
        let n = data?.loggedIn ?? 0
        let wanted = data?.icon ?? "cpu.fill"
        let base = NSImage(systemSymbolName: wanted, accessibilityDescription: "ccx")
            ?? NSImage(systemSymbolName: "cpu.fill", accessibilityDescription: "ccx")
        // Minimal, Apple-recommended rendering: a template symbol image, no
        // SymbolConfiguration and no manual resize (both mis-render in a status
        // item on macOS 26 Tahoe). AppKit sizes it to the menu bar.
        if let img = base {
            img.isTemplate = true
            button.image = img
            button.imagePosition = .imageLeading
            button.contentTintColor = (data != nil && n == 0) ? .systemRed : nil
        }
        button.title = data == nil ? "" : " \(n)"
    }

    // NSMenuDelegate: rebuild from cache the instant before the menu shows, and
    // kick a background refresh so the next open is fresh.
    func menuWillOpen(_ menu: NSMenu) {
        rebuildMenu()
        refreshAsync()
    }

    func rebuildMenu() {
        guard let menu = statusItem.menu else { return }
        menu.removeAllItems()

        guard let d = data else {
            let loading = NSMenuItem(title: "Loading…", action: nil, keyEquivalent: "")
            loading.isEnabled = false
            menu.addItem(loading)
            addFooter(menu)
            return
        }

        addHeader(menu, "Accounts")
        for a in d.accounts { menu.addItem(clickable(a)) }

        menu.addItem(.separator())
        addHeader(menu, "Recent sessions")
        if d.sessions.isEmpty {
            let none = NSMenuItem(title: "  no sessions yet", action: nil, keyEquivalent: "")
            none.isEnabled = false
            menu.addItem(none)
        } else {
            for s in d.sessions { menu.addItem(clickable(s)) }
        }

        menu.addItem(.separator())
        // Usage as a submenu to keep the main menu compact.
        let usage = NSMenuItem(title: "Usage · \(d.usageTitle)", action: nil, keyEquivalent: "")
        let sub = NSMenu()
        for line in d.usageLines {
            let li = NSMenuItem(title: line, action: nil, keyEquivalent: "")
            li.isEnabled = false
            sub.addItem(li)
        }
        if !d.usageLines.isEmpty { usage.submenu = sub }
        usage.isEnabled = !d.usageLines.isEmpty
        menu.addItem(usage)

        menu.addItem(.separator())
        let ui = NSMenuItem(title: "Open ccx ui", action: #selector(openUi), keyEquivalent: "")
        ui.target = self
        menu.addItem(ui)
        addFooter(menu)
    }

    func addHeader(_ menu: NSMenu, _ text: String) {
        let h = NSMenuItem(title: text, action: nil, keyEquivalent: "")
        h.isEnabled = false
        menu.addItem(h)
    }

    func addFooter(_ menu: NSMenu) {
        let login = NSMenuItem(title: "Launch at login", action: #selector(toggleLogin), keyEquivalent: "")
        login.target = self
        login.state = loginEnabled() ? .on : .off
        menu.addItem(login)
        let refresh = NSMenuItem(title: "Refresh", action: #selector(refreshNow), keyEquivalent: "r")
        refresh.target = self
        menu.addItem(refresh)
        let quit = NSMenuItem(title: "Quit", action: #selector(quit), keyEquivalent: "q")
        quit.target = self
        menu.addItem(quit)
    }

    func clickable(_ c: Clickable) -> NSMenuItem {
        let item = NSMenuItem(title: c.label, action: #selector(runOpen(_:)), keyEquivalent: "")
        item.target = self
        item.representedObject = c.args
        return item
    }

    @objc func runOpen(_ sender: NSMenuItem) {
        guard let args = sender.representedObject as? [String] else { return }
        runDetached(ccxBin(), ["open"] + args)
    }

    @objc func openUi() { runDetached(ccxBin(), ["open", "ui"]) }

    @objc func refreshNow() { refreshAsync() }

    @objc func toggleLogin() {
        setLogin(!loginEnabled())
        rebuildMenu()
    }

    @objc func quit() { NSApplication.shared.terminate(nil) }
}

// MARK: - Entry point

let cliArgs = CommandLine.arguments
if cliArgs.contains("--login-status") { print(loginStatusString()); exit(0) }
if cliArgs.contains("--enable-login") { setLogin(true); print(loginStatusString()); exit(0) }
if cliArgs.contains("--disable-login") { setLogin(false); print(loginStatusString()); exit(0) }

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory) // menu bar only, no Dock icon
app.run()
