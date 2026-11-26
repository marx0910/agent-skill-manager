import Combine
import Darwin
import Foundation
import OSLog
import Security

@MainActor
final class Backend: ObservableObject {
    struct Session {
        let url: URL
        let cookie: HTTPCookie
    }

    enum State {
        case stopped
        case starting
        case running(Session)
        case failed(String)
    }

    private enum Failure {
        case resources
        case launch
        case timeout
        case exited

        var message: String {
            let chinese = Locale.preferredLanguages.first?.hasPrefix("zh") == true
            switch self {
            case .resources:
                return chinese
                    ? "应用的后台组件缺失。请从 DMG 重新安装。"
                    : "A required backend component is missing. Reinstall the app from its disk image."
            case .launch:
                return chinese
                    ? "本地后台无法启动。请重试，或从 DMG 重新安装。"
                    : "The local backend could not start. Retry or reinstall the app from its disk image."
            case .timeout:
                return chinese
                    ? "本地后台启动超时。请重试。"
                    : "The local backend took too long to start. Retry."
            case .exited:
                return chinese
                    ? "本地后台已退出。请重试。"
                    : "The local backend exited. Retry."
            }
        }
    }

    private struct Bootstrap: Encodable {
        let secret: String
        let cookie: String
    }

    private struct Report: Decodable {
        let event: String
        let port: Int?
        let code: String?
    }

    private final class Launch {
        let id = UUID()
        let process = Process()
        let input = Pipe()
        let output = Pipe()
        let bootstrap: Bootstrap
        var buffer = Data()
        var stopping = false
        var failure: Failure?
        var completions: [() -> Void] = []

        init(bootstrap: Bootstrap) {
            self.bootstrap = bootstrap
        }
    }

    @Published private(set) var state: State = .stopped

    private static let log = Logger(subsystem: "com.skilldock.macos", category: "backend")
    private var launch: Launch?

    func start() {
        guard launch == nil else { return }
        state = .starting

        let runtime = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/node")
        let server = Bundle.main.resourceURL?
            .appendingPathComponent("Dashboard/scripts/macos-server.mjs")
        let files = FileManager.default
        guard files.isExecutableFile(atPath: runtime.path), let server,
              files.isReadableFile(atPath: server.path) else {
            Self.log.error("event=backend_resources_missing")
            state = .failed(Failure.resources.message)
            return
        }
        guard let secret = Self.randomHex(count: 32), let nonce = Self.randomHex(count: 16) else {
            Self.log.error("event=backend_random_failure")
            state = .failed(Failure.launch.message)
            return
        }

        let current = Launch(bootstrap: Bootstrap(secret: secret, cookie: "skilldock_\(nonce)"))
        let process = current.process
        let id = current.id
        let environment = Self.runtimeEnvironment()
        process.executableURL = runtime
        process.arguments = [server.path]
        process.environment = environment
        process.currentDirectoryURL = environment["SKILL_DOCK_HOME"].map {
            URL(fileURLWithPath: $0, isDirectory: true)
        } ?? files.homeDirectoryForCurrentUser
        process.standardInput = current.input
        process.standardOutput = current.output
        process.standardError = current.output
        _ = fcntl(current.input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)

        current.output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let bytes = handle.availableData
            if bytes.isEmpty {
                handle.readabilityHandler = nil
                return
            }
            DispatchQueue.main.async { [weak self] in self?.receive(bytes, from: id) }
        }
        process.terminationHandler = { [weak self] process in
            let status = process.terminationStatus
            DispatchQueue.main.async { [weak self] in self?.processExited(id, status: status) }
        }

        do {
            try process.run()
        } catch {
            current.output.fileHandleForReading.readabilityHandler = nil
            Self.log.error("event=backend_spawn_failed code=\((error as NSError).code, privacy: .public)")
            state = .failed(Failure.launch.message)
            return
        }
        launch = current
        do {
            var data = try JSONEncoder().encode(current.bootstrap)
            data.append(0x0A)
            try current.input.fileHandleForWriting.write(contentsOf: data)
        } catch {
            Self.log.error("event=backend_bootstrap_failed code=\((error as NSError).code, privacy: .public)")
            finish(current, failure: .launch)
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            guard let self, let current = self.launch, current.id == id, !current.stopping,
                  case .starting = self.state else { return }
            Self.log.error("event=backend_start_timeout")
            self.finish(current, failure: .timeout)
        }
    }

    func stop(completion: (() -> Void)? = nil) {
        guard let launch else {
            completion?()
            return
        }
        if let completion { launch.completions.append(completion) }
        finish(launch)
    }

    private func finish(_ current: Launch, failure: Failure? = nil) {
        guard !current.stopping else { return }
        current.stopping = true
        current.failure = failure
        let id = current.id
        // EOF tells the backend to finish active requests and discard previews.
        try? current.input.fileHandleForWriting.close()
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in
            guard let self, let current = self.launch, current.id == id,
                  current.process.isRunning else { return }
            Self.log.warning("event=backend_shutdown_timeout")
            current.process.terminate()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 17) { [weak self] in
            guard let self, let current = self.launch, current.id == id,
                  current.process.isRunning else { return }
            Self.log.error("event=backend_forced_exit")
            kill(current.process.processIdentifier, SIGKILL)
        }
    }

    private func receive(_ bytes: Data, from id: UUID) {
        guard let current = launch, current.id == id else { return }
        current.buffer.append(bytes)
        while let newline = current.buffer.firstIndex(of: 0x0A) {
            let line = current.buffer.prefix(upTo: newline)
            current.buffer.removeSubrange(...newline)
            guard let report = try? JSONDecoder().decode(Report.self, from: line) else {
                Self.log.error("event=backend_unstructured_output")
                continue
            }
            switch report.event {
            case "ready":
                guard !current.stopping, case .starting = state,
                      let port = report.port, (1...65535).contains(port),
                      let url = URL(string: "http://127.0.0.1:\(port)/") else { continue }
                let header = "\(current.bootstrap.cookie)=\(current.bootstrap.secret); Path=/; HttpOnly; SameSite=Strict"
                guard let cookie = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: url).first else {
                    Self.log.error("event=backend_cookie_failure")
                    finish(current, failure: .launch)
                    continue
                }
                Self.log.info("event=backend_ready pid=\(current.process.processIdentifier, privacy: .public)")
                state = .running(Session(url: url, cookie: cookie))
            case "error":
                let code = report.code ?? "BACKEND_ERROR"
                Self.log.error("event=backend_error code=\(code, privacy: .public)")
            default:
                Self.log.error("event=backend_unknown_record")
            }
        }
        if current.buffer.count > 64 * 1024 {
            current.buffer.removeAll(keepingCapacity: true)
            Self.log.error("event=backend_oversized_record")
        }
    }

    private func processExited(_ id: UUID, status: Int32) {
        guard let current = launch, current.id == id else { return }
        current.output.fileHandleForReading.readabilityHandler = nil
        try? current.input.fileHandleForWriting.close()
        launch = nil
        if current.stopping {
            Self.log.info("event=backend_stopped status=\(status, privacy: .public)")
            state = current.failure.map { .failed($0.message) } ?? .stopped
        } else {
            Self.log.error("event=backend_exit_unexpected status=\(status, privacy: .public)")
            if case .starting = state {
                state = .failed(Failure.launch.message)
            } else {
                state = .failed(Failure.exited.message)
            }
        }
        current.completions.forEach { $0() }
    }

    private static func randomHex(count: Int) -> String? {
        var bytes = [UInt8](repeating: 0, count: count)
        let result = bytes.withUnsafeMutableBytes { buffer in
            SecRandomCopyBytes(kSecRandomDefault, count, buffer.baseAddress!)
        }
        guard result == errSecSuccess else { return nil }
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    static func runtimeEnvironment() -> [String: String] {
        // These are the variables read by the shared target resolver and Foundation/Node.
        // Finder launches receive their process environment without invoking shell profiles.
        let keys: Set<String> = [
            "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE",
            "SKILL_DOCK_HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_CONFIG_HOME",
            "GEMINI_CLI_HOME", "COPILOT_HOME", "DSH_HOME", "KIMI_CODE_HOME",
            "WORKBUDDY_CONFIG_DIR", "MINIMAX_DATA_DIR", "MAVIS_DATA_DIR", "HERMES_HOME",
            "PI_CODING_AGENT_DIR", "PI_CONFIG_DIR", "OMP_PROFILE", "PI_PROFILE"
        ]
        var environment = ProcessInfo.processInfo.environment.filter { keys.contains($0.key) }
        if let path = environment["SKILL_DOCK_HOME"], !path.isEmpty {
            let home = FileManager.default.homeDirectoryForCurrentUser
            let expandedPath = NSString(string: path).expandingTildeInPath
            environment["SKILL_DOCK_HOME"] = URL(fileURLWithPath: expandedPath, relativeTo: home)
                .standardizedFileURL.path
        } else {
            environment.removeValue(forKey: "SKILL_DOCK_HOME")
        }
        return environment
    }
}

@MainActor
enum BackendSmokeTest {
    static func run() -> Never {
        var isDirectory: ObjCBool = false
        guard let fixture = Backend.runtimeEnvironment()["SKILL_DOCK_HOME"],
              FileManager.default.fileExists(atPath: fixture, isDirectory: &isDirectory),
              isDirectory.boolValue else {
            report(["event": "error", "message": "Set SKILL_DOCK_HOME to a fixture directory."])
            exit(EXIT_FAILURE)
        }
        let backend = Backend()
        let observation = backend.$state.sink { state in
            switch state {
            case let .running(session):
                report([
                    "event": "ready",
                    "url": session.url.absoluteString,
                    "cookie": "\(session.cookie.name)=\(session.cookie.value)"
                ])
            case let .failed(message):
                report(["event": "error", "message": message])
                exit(EXIT_FAILURE)
            default:
                break
            }
        }
        FileHandle.standardInput.readabilityHandler = { handle in
            _ = handle.availableData
            handle.readabilityHandler = nil
            DispatchQueue.main.async { backend.stop { exit(EXIT_SUCCESS) } }
        }
        backend.start()
        withExtendedLifetime(observation) { RunLoop.main.run() }
        exit(EXIT_FAILURE)
    }

    private static func report(_ fields: [String: String]) {
        guard var line = try? JSONEncoder().encode(fields) else { return }
        line.append(0x0A)
        try? FileHandle.standardOutput.write(contentsOf: line)
    }
}
