# Pod terminal `cntr` shell mode — implementation plan

Status: proposed, nothing implemented yet.

## 1. Purpose

Today every plain container entry in the Pod **Terminal** tab opens a shell with `pods/exec`
(`sh -i -c "TERM=xterm sh"`). That fails for containers without a shell of their own: distroless
and `scratch` images, and images that have one but lack every tool worth having. This plan adds a
second way to open that same entry, the **`cntr` shell mode**. The shell's tools come from a
**toolkit image** the cluster operator chooses, while the shell itself runs inside the target
container's namespaces: same network, same process tree, same hostname, and the container's
filesystem reachable as a directory. Read-only root filesystems and non-root users are no
obstacle.

Which mode a container entry uses is decided per container: by a cluster-wide default, overridden
by a pod annotation (§3). VNC entries, the dropdown's ordering, the xterm.js wrapper, reconnect
behaviour and the Node Terminal tab are all unchanged.

The mechanism is [cntr](https://github.com/Mic92/cntr) 2.x (Jörg Thalheim, Apache-2.0/MIT): a
static Rust binary that, given a PID, builds a private mount namespace whose `/` is cntr's *own*
root (here: the toolkit image), mounts a tmpfs at `/var/lib/cntr`, enters the target's mount
namespace, captures each top-level entry of its root with `open_tree(OPEN_TREE_CLONE |
AT_RECURSIVE)` (volumes and other submounts included), attaches them under `/var/lib/cntr` with
`move_mount`, and joins the target's net/pid/ipc/uts namespaces. The container never sees any of
it. `cntr exec` chroots into the container to run the image's own binaries. cntr also moves itself
into the target's cgroup, unconditionally; this plan replaces that with a sibling cgroup (§6).

## 2. Why not `kubectl debug` (ephemeral containers)

Ephemeral containers go through the API server and would fit this repo's credential model, but:

- they never share the target's mount namespace; the target's files are only reachable through
  `/proc/<pid>/root`, which needs ptrace access: the same UID, or `CAP_SYS_PTRACE`, which Pod
  Security `baseline` and `restricted` forbid. Debugging a non-root distroless container from a
  PSA-restricted namespace therefore fails exactly where this feature is needed;
- the ephemeral container stays in the pod spec until the pod is deleted;
- the target's volume mounts are not carried over.

## 3. Choosing the mode

Two modes, per container: `exec` (today's behaviour) and `cntr`.

**Cluster default:** `POD_SHELL_MODE` on the backend (chart `podTerminal.shellMode`, default
`exec`), reported by `/config.json` as `podShellMode`, together with `cntrAvailable` (whether the
cntr agent is deployed, §5). The chart refuses `shellMode: cntr` without `cntr.enabled: true`.

**Pod annotation** `shell.container.kubernetes.io/mode`, next to the existing
`vnc.container.kubernetes.io/*` keys:

```yaml
metadata:
  annotations:
    # every container of this pod uses cntr
    shell.container.kubernetes.io/mode: cntr
    # or: only "app" uses cntr, the rest keep the cluster default
    shell.container.kubernetes.io/mode: app=cntr
    # or: pod default exec, "app" and "worker" cntr
    shell.container.kubernetes.io/mode: exec,app=cntr,worker=cntr
```

The value is a comma-separated list. A bare `MODE` sets the pod's default; `CONTAINER=MODE` sets one
container. Whitespace around items is ignored. An item naming an unknown mode or a container the pod
does not have is dropped on its own, and the rest still applies. If a container is named twice, the
last item wins. Set it in the workload's pod template, so it survives pod restarts.

**Precedence** for one container entry: its `CONTAINER=MODE` item, else the annotation's bare
default, else the cluster default.

**Fallback to `exec`**, with a one-line notice above the terminal saying why, when the resolved
mode is `cntr` but:
- the agent isn't deployed (`cntrAvailable: false`) — the annotation is then ignored;
- the caller lacks `patch pods/ephemeralcontainers` (§4) — they still get what `pods/exec` alone
  gives them today;
- the agent reports that the runtime is unsupported (§9);
- the container runs on a Windows node (`cmd` over `exec`, as today).

Any other cntr failure (agent unreachable, session limit reached) is an error with the existing
Reconnect link, not a silent switch to `exec`. Otherwise a user could not tell whether they were in
a cntr session.

The mode shows in the dropdown as a suffix on plain entries in `cntr` mode (`app (cntr)`), so the
user can see which one they are about to open. There is no per-session switch in the UI. The
annotation is the override.

The annotation grants nothing: anyone who can edit the pod can set it, but it only chooses
between two modes that each enforce their own permission check. Setting `cntr` for a user who lacks
the second permission just falls back to `exec`.

## 4. Authorization

`exec` mode is unchanged: the browser dials `pods/exec` through console's own API proxy, and the
API server checks `create pods/exec`.

A `cntr` session requires **both**, checked by the backend with `SelfSubjectAccessReview`s built
from the forwarded credentials (the `plugins/filesystem/api/credentials.go` pattern), against the
pod by name:

| verb | resource | subresource | why |
| --- | --- | --- | --- |
| `create` | `pods` | `exec` | what any shell into the container requires today |
| `patch` | `pods` | `ephemeralcontainers` | what `kubectl debug` requires: the right to run *additional* code, chosen by the caller, inside the pod's namespaces |

`patch` because that is the verb `kubectl debug` issues against the subresource; the built-in
`edit`/`admin` roles grant `patch` and `update` together, so the choice changes nothing for them.
Missing `create pods/exec` is a 403 (the user could not open an `exec` shell either); missing only
the second falls back to `exec` (§3). The pod itself is read as the caller too (`get pods`), so the
backend never reveals a pod the caller cannot see.

The pair is still weaker than what the session gets: root with full capabilities in the
container's namespaces, outside its seccomp profile, with the toolkit's tools. That is deliberate —
`patch pods/ephemeralcontainers` already lets a user add a container with an arbitrary image to
the pod, subject only to Pod Security — and is why the agent ships **off**.

## 5. Components

```
exec: browser ──ws──▶ console /api/kubernetes/ ──▶ API server pods/exec                      (unchanged)
cntr: browser ──ws──▶ console --plugin-proxy ──ws──▶ terminal backend ──ws (h1, token)──▶ cntr agent (node) ──pty──▶ cntr attach <pid>
                        (user creds forwarded)        SSARs, pod lookup,                  resolves container ID → PID,
                                                      agent lookup                         sibling cgroup, pidfd on the target
```

- **cntr agent** (new): a DaemonSet in the terminal chart, `cntr.enabled`, default `false`.
  Its image *is* the toolkit: `FROM` a toolkit base (default: a small, documented set — busybox,
  bash, coreutils, procps, iproute2, curl, strace, tcpdump, vim; no debugger), plus `cntr` and the
  agent binary. Operators who want other tools build `FROM` it. Root, `hostPID`, privileged (cntr
  needs `CAP_SYS_ADMIN` in the host user namespace and ptrace access to `/proc/<pid>`), no
  ServiceAccount token mounted, refuses to start without a shared token (`--agent-token`,
  chart-generated Secret reused across upgrades via `lookup`), fenced by a NetworkPolicy admitting
  only the backend — all as `filesystem-plugin agent` does.
- **Terminal backend** (extended): new route `/v1/cntr/{namespace}/{pod}/{container}`, served
  over console's plugin proxy, so the terminal chart needs `plugins[].proxy` /
  `ConsolePlugin.spec.proxy` and a `consoleRegistration` proxy entry in the stack chart (today the
  plugin only uses the asset route for `/config.json`). The backend's ServiceAccount gets
  `get`/`list` pods in its own namespace, to find the agent on the target's node. `/config.json`
  gains `podShellMode` and `cntrAvailable`.
- **Frontend** (extended): `src/pod/shellMode.ts` parses the annotation and resolves each
  container's mode (§3), next to `endpoints.ts`. The plain entries in `PodTerminalTab.tsx` keep
  their place in the dropdown, gain the `(cntr)` suffix, and dial the backend route instead of
  `pods/exec` when in `cntr` mode. No console patch: `0019` already makes the plugin own the whole
  tab.

### Wire protocol

The backend and agent speak the Kubernetes exec channel protocol (`v4.channel.k8s.io`, stdin /
stdout / stderr / error / resize channels) on their websockets, so `src/shared/exec.ts`'s
`ExecChannel` and the xterm wrapper (find, sixel, fonts, color schemes, resize, reconnect backoff)
work unchanged — a `cntr` entry differs from an `exec` entry only in the URL it dials. The backend
relays frames verbatim; it never interprets the stream. Fallback reasons (§3) arrive as a `Status`
on the error channel with a distinct `reason`, which is how the frontend tells "fall back" from
"fail".

### Container → PID

The agent receives the container ID from the backend (read from the pod's
`status.containerStatuses[].containerID` as the caller) and resolves it the way
`plugins/filesystem/internal/agent/container.go` does (scan `/proc/*/cgroup`, prefer a PID whose
mount namespace is not the host's, re-verify before use). That package is `internal` to another
Go module, so the resolver and the pidfd watcher are copied into `plugins/terminal`, with a header
naming the original, as `date-time-preferences.ts` is copied between plugins.

## 6. Session lifecycle

- Spawn: `cntr attach -t process-id --cgroup <sibling> <pid> -- /bin/bash -l` (fallback
  `/bin/sh`) on a fresh pty, `TERM=xterm-256color`, `TZ` from the session's time-zone preference
  (as `exec` sessions do today).
- End: websocket close or backend disconnect → `SIGHUP` to the pty's process group, `SIGKILL`
  after a grace period.
- Target exits: a `pidfd` on the target PID kills the session at once. A process holding the
  container's mounts would otherwise keep the pod in `Terminating` — the same hazard the
  filesystem helper guards against.
- Caps: `cntr.maxSessionsPerNode` (default 8), `cntr.idleTimeout` (default 30m without input).
- Audit: no API-server request carries the session, so the API server's audit log has no record of
  it. The backend logs start and end (user, groups, pod, container, node, duration) at info level,
  unconditionally.

### Sibling cgroup (CPU and memory)

A session must never be charged to the target container: a runaway `tcpdump` or `vim` on a large
file would otherwise count against the container's memory limit and get the application
OOM-killed, or eat its CPU quota. So each session runs in a **sibling** of the target's cgroup,
with limits of its own.

- cntr has no option to skip its move into the target's cgroup (`src/cgroup.rs`, called first
  thing in `attach/child.rs`). The agent image builds cntr from a pinned tag with one carried patch,
  `plugins/terminal/cntr-agent/patches/cntr/0001-cgroup-option.patch`, adding `--cgroup <path>`:
  move into that cgroup v2 directory instead (`--cgroup none`: don't move). The same change goes
  upstream as a PR, and the patch is dropped once a release carries it.
- On cgroup v2 the agent reads the target's cgroup from `/proc/<pid>/cgroup`, takes its parent —
  the pod's cgroup — and creates `<pod cgroup>/cntr-<session id>` there, writing `cpu.max` and
  `memory.max` (+ `memory.swap.max: 0`) from `cntr.sessionResources`, and `memory.oom.group: 1` so
  an OOM ends the whole session instead of leaving half of it running. Both controllers are already
  enabled in the pod cgroup's `cgroup.subtree_control`, because its containers have limits. The pod
  cgroup only has child cgroups and no processes, so adding a child obeys cgroup v2's
  no-internal-processes rule.
- The pod's own cgroup limit still bounds the sum of its children: a pod-level memory limit is the
  sum of its containers' limits, and a session's usage counts toward it. Within that, the session's
  processes get `oom_score_adj: 1000`, so a pod-level OOM picks them first, not the application.
- Teardown: once the session's processes are gone, the agent `rmdir`s the sibling. With the
  systemd cgroup driver (CRI-O here) the pod cgroup is a systemd slice, and a leftover foreign child
  directory makes the kubelet's slice removal fail. So the sibling is removed on every exit path,
  including the pidfd one, and the agent sweeps `cntr-*` cgroups left over from a previous run at
  startup.
- If the sibling cannot be created (cgroup v1, a parent without the controllers, a runtime layout
  the agent does not recognise), the session falls back to `--cgroup none`. It then stays in the
  agent pod's own cgroup and is bounded by the DaemonSet's resources. Never the target's.

## 7. Chart values (`charts/console-terminal-plugin`)

```yaml
podTerminal:
  shellMode: exec         # exec | cntr: cluster default for plain container entries (§3)

cntr:
  enabled: false          # deploys the agent; required for shellMode: cntr or the annotation to take effect
  image: {repository: ..., tag: ..., digest: ""}
  maxSessionsPerNode: 8
  idleTimeout: 30m
  sessionResources:       # the per-session sibling cgroup (§6)
    cpu: 500m             # → cpu.max "50000 100000"
    memory: 256Mi         # → memory.max
  apparmor: auto          # cntr --apparmor; "off" lets ptrace-based tools work under a strict profile
  nodeSelector: {}
  tolerations: [{operator: Exists}]
```

`podTerminal.shellMode` renders `POD_SHELL_MODE`; `cntr.enabled` renders `CNTR_AVAILABLE` on the
backend. With the agent off, the route answers 404 and `/config.json` reports
`cntrAvailable: false`. Bump the stack chart's version alongside.

## 8. Phases

1. Agent: cntr build with the `--cgroup` patch, resolver copy, sibling cgroup, pty spawn of
   `cntr attach`, exec-channel websocket, token check, pidfd and caps. Unit tests for framing and
   lifecycle; an integration test in a Lima VM (the `node-terminal/tests/lima` setup) against a
   `distroless/static` container running as UID 65532.
2. Backend: route, both SSARs and the fallback statuses, pod and agent lookup, relay,
   `/config.json` fields; tests with a fake API server as for the filesystem backend.
3. Frontend: `shellMode.ts` (annotation parsing and precedence, with tests alongside
   `endpoints.ts`'s), per-entry dialing, `(cntr)` suffix, fallback notice, i18n.
4. Charts: `podTerminal.shellMode`, DaemonSet, Secret, NetworkPolicy, proxy registration, stack
   chart bump; README sections ("Pod terminal shell mode", annotation next to the VNC opt-in
   contract).
5. Later: toolkit from an image volume (`volumes[].image`, beta and on by default since 1.35) so it
   is swappable without rebuilding the agent. This needs cntr's `/` to be that volume — a
   `pivot_root` into it with `cntr` bind-mounted in — rather than the agent's own root.
6. Later: a "native layout" option — the container's entries at `/` and the toolkit at `/nix`,
   built on cntr's tmpfs trick, so a read-only root is no obstacle — for static or Nix-closure
   toolkits.

## 9. Accepted limitations

- **Sandboxed runtimes are unsupported.** Kata (processes inside a VM) and gVisor (user-space
  kernel) give the agent no host PID for the container. The agent answers with a
  "runtime unsupported" status, and the entry falls back to `exec` (§3) with a notice saying so.

## 10. Open questions to settle in phase 1

- **Sibling cgroup under the systemd driver.** Verify on CRI-O with the systemd cgroup driver that
  a raw child directory under a pod slice is tolerated while it exists, and that the kubelet tears
  the pod down cleanly once it has been removed. If it isn't tolerated, create the sibling as a
  transient systemd scope inside the pod slice (D-Bus `StartTransientUnit`) instead.
- **User namespaces.** For `hostUsers: false` pods: whether cntr joins the pod's user namespace,
  and whether files appear with the right owners. The filesystem plugin's `idmap.go` covers the
  equivalent problem there.
- **Kernel.** cntr requires 5.2+ (`fsopen`/`fsmount`) and refuses to run on anything older; the
  agent should report the kernel version in that error.
