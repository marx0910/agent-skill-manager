import AppKit

MainActor.assumeIsolated {
    if CommandLine.arguments.dropFirst().first == "--smoke-test" {
        BackendSmokeTest.run()
    }

    let application = NSApplication.shared
    let delegate = SkillDockApp()
    application.setActivationPolicy(.regular)
    application.delegate = delegate
    withExtendedLifetime(delegate) { application.run() }
}
