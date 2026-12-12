import Foundation

func fail(_ reason: String) -> Never {
    fputs("\(reason)\n", stderr)
    exit(1)
}

let args = CommandLine.arguments
guard args.count >= 4, let root = Int32(args[1]), root > 1,
    let seconds = Int(args[2]), (1...3600).contains(seconds)
else {
    fail("Expected root PID, duration in seconds and agent executable names")
}
let agents = Set(args.dropFirst(3))
let clock = { DispatchTime.now().uptimeNanoseconds }

func usage(_ pid: pid_t) -> rusage_info_v0? {
    var info = rusage_info_v0()
    let status = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
            proc_pid_rusage(pid, RUSAGE_INFO_V0, $0)
        }
    }
    guard status == 0, info.ri_proc_exit_abstime == 0 else { return nil }
    return info
}

func isAgent(_ pid: pid_t) -> Bool? {
    var buffer = [CChar](repeating: 0, count: 4096)
    guard proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else { return nil }
    let path = String(cString: buffer) as NSString
    return agents.contains(path.lastPathComponent)
        || (agents.contains("claude")
            && path.deletingLastPathComponent.hasSuffix("/claude/versions"))
}

struct Tick: Encodable {
    let elapsedMs: Int
    var appBytes: UInt64 = 0
    var agentBytes: UInt64 = 0
    var agentRoots = 0
    var processes = 0
    var missed = 0
}

guard let identity = usage(root)?.ri_proc_start_abstime else {
    fail("Cannot read the root process")
}
let start = clock()
print("\(identity) \(start)")
let step: UInt64 = 250_000_000
var children = [pid_t](repeating: 0, count: 4096)
for index in 0..<(seconds * 4) {
    let now = clock()
    var tick = Tick(elapsedMs: Int((now - start) / 1_000_000))
    var pending = [(root, false)]
    var seen = Set<pid_t>()
    while let (pid, underAgent) = pending.popLast() {
        guard seen.insert(pid).inserted else { continue }
        if pid == getppid() || pid == getpid() { fail("Run the probe outside the measured tree") }
        guard let info = usage(pid), let agent = pid == root || underAgent ? false : isAgent(pid)
        else {
            if pid == root { fail("Lost the root process") }
            tick.missed += 1
            continue
        }
        if pid == root && info.ri_proc_start_abstime != identity { fail("Root PID was reused") }
        tick.processes += 1
        if agent { tick.agentRoots += 1 }
        if agent || underAgent {
            tick.agentBytes += info.ri_phys_footprint
        } else {
            tick.appBytes += info.ri_phys_footprint
        }
        let count = Int(
            proc_listchildpids(pid, &children, Int32(children.count * MemoryLayout<pid_t>.stride)))
        guard count >= 0 && count < children.count else { fail("Incomplete child process table") }
        for child in children.prefix(count) { pending.append((child, agent || underAgent)) }
    }
    print(String(decoding: try JSONEncoder().encode(tick), as: UTF8.self))
    let deadline = start + UInt64(index + 1) * step
    let end = clock()
    if end < deadline { Thread.sleep(forTimeInterval: Double(deadline - end) / 1e9) }
}
