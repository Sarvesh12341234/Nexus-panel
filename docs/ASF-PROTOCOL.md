# ASF — Advanced Sandbox Fabric

**NexusPanel's own kernel-level isolation protocol. Linux-only. No Docker. No Windows.**

ASF is the successor to NexusMark. It keeps everything that made NexusMark strong
(Landlock LSM, seccomp BPF, cgroup v2, per-server identities) and adds the layers
that made Docker attractive — without a daemon, without images, without overlayfs.

## Design goals

| Goal | How ASF achieves it |
|---|---|
| Kernel isolation | Landlock ABI ≥ 3 filesystem rules, verified TCP and UDP bind rules, seccomp, systemd namespaces, cgroup v2 and per-server identities |
| Launch overhead | Direct process execution with cached host preflight and per-server permission verification |
| Memory overhead | The native launcher replaces itself with the game process using `exec` |
| Java compatibility | Select a compatible host or bundled Java runtime for the requested game version |
| File storage | Direct access to each server's assigned storage |

## Protocol layers (applied in order, all fail-closed)

```
┌─────────────────────────────────────────────────────────────┐
│ L0  Preflight      kernel probe: landlock abi, cgroup v2,   │
│                    systemd version, seccomp actions         │
│ L1  Identity       per-server locked system user            │
│                    (asf-s<id>, nologin, ACL-scoped)        │
│ L2  Namespaces     unshare: mount, pid, ipc, uts, cgroup    │
│                    (user-ns optional, net-ns optional)      │
│ L3  Landlock       filesystem: write/execute scoped to      │
│                    server root + runtime paths only         │
│                    network: assigned TCP/UDP ports verified │
│                    using Landlock and systemd cgroup BPF    │
│ L4  Seccomp BPF    deny @mount @swap @reboot @raw-io        │
│                    @privileged; no_new_privs; SCMP_ACT_ERRNO│
│ L5  Cgroup v2      MemoryMax, MemoryHigh, MemorySwapMax,    │
│                    CPUQuota (startup burst → steady),       │
│                    TasksMax, IOWeight                       │
│ L6  Supervisor     asf_runtime execs the payload, forwards  │
│                    signals, enforces exit-code contract     │
└─────────────────────────────────────────────────────────────┘
```

## Exit-code contract (supervisor ↔ panel)

| Code | Meaning | Panel action |
|---|---|---|
| 0 | clean exit | normal |
| 1 | payload exited non-zero | passthrough |
| 126 | payload not executable | surface to user |
| 127 | payload not found | surface to user |
| 64 | Invalid launcher arguments | Report configuration error |
| 66 | Invalid or inaccessible server root | Report storage error |
| 77 | ASF isolation setup or port-policy verification failed | Block execution and report the failure |

## CLI surface

```
asf_runtime --root <dir> --port <n> [--uid <u> --gid <g>] [--tier maximum|compatible|core]
            [--tcp-port <n>] [--udp-port <n>] --require-port-isolation -- <payload> [args...]
asf_runtime --probe          # prints native Landlock ABI and feature flags
```

## JS orchestration surface (`backend/asf.js`)

Same interface NexusMark exposed, so `runtime.js` and `index.js` keep their shape:

- `profileForServer(server, nexu)` → ASF profile (engine: `asf`)
- `wrapCommand(command, args, profile, options)` → `{ command, args, unit, engine, policyTier, identity }`
- `spawnOptions(baseOptions, profile)` → scrubbed env + ASF env vars
- `writeProfile(server, root, nexu)` → persists `asf/<id>/profile.json` in external panel data storage
- `kernelStatus({ refresh })` → tiered preflight (maximum / compatible / core)
- `nativeStatus()` → builds/probes `asf_runtime` binary

## What replaced what

| NexusMark | ASF |
|---|---|
| `nexusmark.c` | `asf_runtime.c` (adds net-port landlock, tiered fallback, exit contract) |
| `nexus_mark.js` | `asf.js` |
| `nexus_mark_native.js` | `asf_native.js` |
| `nexus_mark_identity.js` | `asf_identity.js` (same locked-user + ACL model) |
| `nexusmark-<id>.service` transient units | same mechanism, renamed `asf-<id>.service` |
| `data/nexus-mark/` | `data/asf/` |
| `NEXUS_MARK_*` env | `ASF_*` env |

## Network policy and compatibility

ASF uses the host network namespace. Landlock adds native TCP bind restrictions
starting at ABI 4 and UDP bind restrictions at ABI 10. On earlier kernels,
systemd's cgroup BPF socket-bind policy provides the missing restrictions.
All policy tiers retain assigned-port enforcement and CPU/memory limits.
The native launcher checks allowed and unassigned ports for both protocols before
executing the workload. Kernel-selected ephemeral ports remain available for
outbound connections. A host lacking the required enforcement fails the launch
preflight. `sudo npm run audit:asf` requires a host where that full policy can run.
