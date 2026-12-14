# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

This is a **build/patch aggregator**, not the console source itself. It clones three upstream
OpenShift repos, applies a curated stack of `git apply` patches, and produces three container
images:

- `openshift/console` (upstream, via `patches/`) → `containers/openshift-console/Dockerfile`
- `openshift/monitoring-plugin` (upstream, via `plugins/monitoring/patches/`) → `plugins/monitoring/Dockerfile`
- `openshift/networking-console-plugin` (upstream, via `plugins/networking/patches/`) → `plugins/networking/Dockerfile`

`console/`, `plugins/*/upstream/`, and `plugins/*/dist/` are all gitignored — they are cloned or
built on demand by `make` and must never be assumed to exist or be edited directly as permanent
repo content. `console/` in particular has its **own** `CLAUDE.md` and `.git` once cloned; that
guidance applies only while working inside a checked-out `console/` tree, not to this root repo.

## Commands

All orchestration is via the root `Makefile` + `config.mk` (override values via `config.local.mk`,
gitignored, or `VAR=value` on the command line).

```bash
# Full pipeline per component: clone → patch → build → containerize → push
make build              # build-console + build-monitoring + build-networking
make build-console      # clone (git init + fetch --depth=1 + checkout), apply patches/*.patch, run console/build.sh via mise
make build-monitoring   # docker build (clone+patch happens inside the Dockerfile's builder stage)
make build-networking   # same, for networking plugin
make container-console  # docker build the console image (copies containers/openshift-console/Dockerfile in)
make push / push-console / push-monitoring / push-networking
make clean / clean-console / clean-monitoring / clean-networking   # rm -rf the cloned/upstream dirs
make print-images       # print the three resolved image:tag references
```

Monitoring/networking plugin *frontend* patches can be applied standalone (outside Docker) for
local inspection:

```bash
make frontend-source-monitoring    # clone upstream monitoring-plugin into plugins/monitoring/upstream/, apply patches/frontend/*.patch
make frontend-source-networking    # same for networking-console-plugin
```

Key `config.mk` variables: `CONSOLE_REPO_URL`/`CONSOLE_BRANCH`, `MONITORING_PLUGIN_REPO_URL`/`_REF`,
`NETWORKING_PLUGIN_REPO_URL`/`_REF`, the three `*_IMAGE` names, `ARCH`/`PLATFORM`. `TAG` defaults to
`latest` on `main`, otherwise `git-<short-sha>`.

Plugin Go backends (`plugins/monitoring/api`, `plugins/networking/api`) are ordinary Go modules —
`cd plugins/<name> && go build ./... && go test ./...` works directly without Docker.

## Patch-stack architecture

The core pattern repeated across all three components: **numbered, ordered patches applied with
`git apply` against a fresh shallow clone of a pinned upstream branch/ref**. Patches are named
`NNNN-description.patch`, applied in sort order, and must apply cleanly (`git apply --check`) —
there is no fuzzy/interactive patching step. When a patch stops applying after bumping an upstream
ref, it must be regenerated against the new base, not force-applied.

- `patches/` — patches against `openshift/console` itself (internal endpoints, user
  impersonation/roles, node-terminal-via-configmap, namespace filtering, nav visibility policy,
  Alertmanager base host, OIDC refresh-token/CLI-flag/debug-log fixes, pod-terminal-tab and
  node-terminal-tab and node-/pod-logs-tab flag-gates, a switchable Ecosystem nav section, configurable nodes-list-view label
  grouping, websocket origin checks, opt-in plugin impersonation, a date/time format and time zone
  independent of the language). If a patch stops applying
  after a `CONSOLE_BRANCH` bump, regenerate it against the new base (see "Working with patches"
  below) — the same Makefile-based workflow applies regardless of how far the base has moved.
- `patches.pending/` — patches drafted but not yet promoted into `patches/`. Currently empty.

  Two patches exist to support the `terminal` plugin (`plugins/terminal`, renamed from
  `vncviewer` — it now also provides an alternate Node Terminal tab and bundles the privileged
  `node-terminal` break-glass shim at `plugins/terminal/node-terminal`) rather than changing core
  behaviour outright. Both are the same shape: a `useFlag(TERMINAL_PLUGIN_*_ENABLED)` check in
  core's own `pages`/`pagesFor` array that hides core's built-in Terminal tab entirely once the
  matching flag is set, paired with the plugin registering its own `console.tab/horizontalNav`
  extension gated on that same flag — so exactly one of the two tabs is ever shown, and console
  stays entirely unaware of what the plugin's tab actually does (VNC, plain `exec`, xterm.js
  version, fonts, search, sixel — all internal to the plugin, not an extension contract):
  - `0019-pod-terminal-flag-gate.patch` gates `frontend/public/components/pod.tsx`'s
    `navFactory.terminal(PodConnectLoader)` entry on `TERMINAL_PLUGIN_POD_TERMINAL_ENABLED`.
  - `0020-node-terminal-flag-gate.patch` gates `NodeDetailsPage.tsx`'s equivalent entry on
    `TERMINAL_PLUGIN_NODE_TERMINAL_ENABLED`.

  An earlier design (`0019-pod-connect-transport-extension.patch`, now retired) instead had core's
  own Pod Terminal tab stay in place and merely accept a pluggable *transport* extension
  (`stei.gr/pod-connect-transport`) for its VNC entries, leaving plain per-container entries on
  core's own `exec` logic and `terminal.tsx` component — which meant xterm.js version, search,
  sixel, and font were all out of the plugin's reach for those entries. Superseded once the ask
  became "every terminal view this plugin is responsible for", which requires owning the whole tab
  the same way the Node tab already does.
  - `0020-node-terminal-flag-gate.patch` lets `NodeDetailsPage.tsx` hide its own built-in Node
    Terminal tab when the plugin sets the `TERMINAL_PLUGIN_NODE_TERMINAL_ENABLED` flag (via a
    `console.flag` extension, itself driven by an env var on the plugin's own backend) — needed
    because a plugin's `console.tab/horizontalNav` extension can only *add* a tab, never replace
    one, unlike the pod-connect extension point above. `plugins/terminal` similarly gates its Pod
    transport extension on `TERMINAL_PLUGIN_POD_TERMINAL_ENABLED`, so both tabs are independently
    switchable between "provided by the plugin" and "provided by core".

  `0024-node-logs-flag-gate.patch` and `0025-pod-logs-flag-gate.patch` are the same pair of
  one-line gates for the `logging` plugin (`plugins/logging`, renamed from `node-logging`), on
  core's Logs tabs instead of its Terminal tabs: `navFactory.logs(NodeLogs)` in
  `NodeDetailsPage.tsx` on `LOGGING_PLUGIN_NODE_LOGS_ENABLED`, and `navFactory.logs(PodLogs)` in
  `pod.tsx` on `LOGGING_PLUGIN_POD_LOGS_ENABLED`. Both flags are set from that plugin's own
  `/config.json` (`NODE_LOGS_ENABLED`/`POD_LOGS_ENABLED` env vars, chart values
  `tabs.nodeLogs`/`tabs.podLogs`) by a `console.flag` handler in `plugins/logging/src/flags.ts`,
  and both ship **off**, so an upgrade never moves a tab out from under a cluster. They are no
  longer symmetric, though: `plugins/logging` now owns a Pod Logs tab (`plugins/logging/src/logs/`,
  see that plugin's README) and turning `podLogs` on is how you get it, while it still has no Node
  Logs tab of its own — there it only repairs core's from the outside, by rerouting the kubelet
  journal requests core makes to its own backend, so turning `nodeLogs` on leaves the Node details
  page with no Logs tab at all.

  The Pod Logs tab renders JSON/ECS container logs as timestamp/level/logger/message columns
  instead of raw lines, with per-line fallback to plain text for anything that does not decode and
  a collapsed-by-default expansion for Java's `error.stack_trace`. It reads logs straight off
  console's `/api/kubernetes/` proxy under the caller's own credentials, so unlike the Node Logs
  repair it needs nothing from the plugin backend. What is worth knowing before touching it is the
  shape that keeps a 100k-line log usable: the buffer indexes line *extents* in typed arrays over
  paged text and never builds a string or an object per line, the viewer mounts only the visible
  rows and calls `JSON.parse` from the row renderer (~150 lines a frame) rather than over the
  stream, and rows are a fixed height precisely so that a row can be positioned without having been
  parsed.

  `0021-node-list-label-grouping.patch` adds a `--node-grouping-label` bridge flag (env
  `BRIDGE_NODE_GROUPING_LABEL`, wired via `charts/openshift-console`'s `config.nodeGroupingLabel`
  value), plumbed through to the frontend as `window.SERVER_FLAGS.nodeGroupingLabel`. When set, the
  nodes list view (`/k8s/cluster/nodes`) groups nodes into collapsible accordion sections keyed by
  that label's value (nodes missing the label land in a trailing "no value" section); when unset,
  the list renders exactly as upstream, unchanged. When monitoring (Prometheus) is available, each
  group's accordion header also shows aggregated per-group metrics (pod count, CPU cores used/
  available, memory used/available), summed from the same per-node metrics the flat list's own
  Pods/CPU/Memory columns already poll — no separate query, just aggregated client-side per group.

  `0008-namespace-filtering.patch` adds `--non-system-namespaces-prefix` (env
  `BRIDGE_NON_SYSTEM_NAMESPACES_PREFIX`, chart `config.nonSystemNamespacesPrefix`, a list), exposed
  as `SERVER_FLAGS.nonSystemNamespacesPrefix`, which drives what the namespace/project selector's
  "Show default projects" switch hides (`isSystemNamespace` in `console-shared`'s
  `components/namespace/filters.ts`, also behind the project list's Requester filter). Upstream's
  rules (`kube-`/`openshift-`/`kubernetes-` prefixes, `default`, `openshift`) still always count as
  system; once any prefix is configured the list becomes an allowlist, so every other namespace
  matching none of them counts as system too. With none configured only upstream's rules apply.

  `0004`'s `--user-auth-service-account-token` swaps console's service account token in only on
  `/api/kubernetes/` and `/api/graphql`, never at authentication, so `User.Token` stays the user's
  own token for every other endpoint (plugin assets, `--plugin-proxy`, monitoring, Helm). On those
  two endpoints impersonation is derived from the session and any client-supplied impersonation is
  refused, since the service account can impersonate anyone. `0022-websocket-origin-checks.patch`
  requires websocket upgrades to come from `--base-address`: the CSRF middleware now checks them
  before its GET early return (upstream never reached that check, leaving `/api/graphql`
  websockets open), and `pkg/proxy` checks the origin before dialing the backend, reading `Origin`
  before plugin proxies' `HeaderBlacklist` strips it.

  `0023-plugin-impersonation.patch` adds `--plugin-impersonation` (env `BRIDGE_PLUGIN_IMPERSONATION`,
  chart `auth.pluginImpersonation`) to opt the plugin endpoints back into that same
  service-account-token auth: `/api/plugins/` requests and the `--plugin-proxy` routes that ask to
  be authorized then carry console's service account token plus session-derived
  `Impersonate-User`/`-Group`, so a plugin backend can act as the logged-in user on a cluster whose
  apiserver doesn't accept the user's own OIDC token. Client-supplied impersonation is refused
  there as well, it is off by default, and it does nothing without
  `--user-auth-service-account-token`.

  `0024-horizontal-nav-tab-extensions-before-load.patch` and
  `0025-proxy-transport-pooling.patch` are both about how long a details page takes to become
  usable. `0024` is the tab half: a `console.tab/horizontalNav` extension is matched against the
  *live object* (`referenceFor(props.obj.data)`) while core's own tabs come from a static `pages`
  array, so a plugin's tab can only appear once the object's watch resolves. With `0019`/`0020`
  that is a hole rather than a pop-in — core drops its Terminal tab the moment the plugin's
  `console.flag` handler resolves (milliseconds, one `config.json` fetch), but the plugin's
  replacement waits for the object, so the page shows *no* Terminal tab in between. The patch
  passes the route's already-resolved model reference down from `DetailsPage` and matches
  extensions against it while `obj.data` is in flight; tab *contents* still wait, behind
  `HorizontalNav`'s own `StatusBox`. `pagesFor` pages (Node details) contribute no tabs at all
  until the object loads — the callback needs it, e.g. `isWindowsNode(node)` — so extension tabs
  are only joined on once core has contributed its own, or a Node page would briefly show a tab bar
  holding nothing but the plugin's tab.

  `0025` is the reason the object takes so long in the first place. `proxy.NewProxy` built its
  transport by hand, claiming to be "a copy of `http.DefaultTransport` with `TLSClientConfig`
  added" while dropping `ForceAttemptHTTP2`, `MaxIdleConns`, `MaxIdleConnsPerHost` and
  `IdleConnTimeout` — and since Go disables automatic HTTP/2 as soon as a custom
  `Dial`/`DialContext` or `TLSClientConfig` is set, bridge spoke HTTP/1.1 to the apiserver with
  Go's default idle pool of *two* connections per host, never reaped. Console fans out hard against
  that: API discovery issues one request per API group-version simultaneously
  (`frontend/public/module/k8s/get-resources.ts`), past a hundred on a CRD-heavy cluster, re-running
  on every CRD add/delete, and with `--user-auth-service-account-token` every one carries
  impersonation headers the apiserver must authorize. A details page mounted during such a sweep
  waits it out, because `useModelsLoaded` latches per component instance and dispatches no watch
  while discovery is in flight. The patch extracts `proxy.NewTransport` (DefaultTransport's pooling
  plus HTTP/2, per-host idle pool raised since each transport talks to exactly one host) and uses
  it for the plugin asset client in `pkg/server` too, which had no pooling configuration at all.
  Websockets don't go through this transport — `Proxy.ServeHTTP` dials upgrades itself with
  gorilla/websocket — but they were still broken by it until `0027` below, because enabling HTTP/2
  mutates the *shared* `tls.Config` the dialer also uses.

  `0026-watch-during-api-discovery.patch` is the root-cause half of that pair. `useK8sWatchResources`
  gates its whole `reduxIDs` map on `useModelsLoaded()`, which reports true only once a discovery
  sweep is *not* in flight and latches per component instance — so a page mounted while API
  discovery re-runs dispatches no watch at all (not even the initial GET) until the sweep finishes,
  even though the models it needs are already in the store (`GetResourcesInFlight` only raises the
  flag; it never clears `RESOURCES.models`, which is why core's own tabs still render during a
  sweep while the watched object doesn't). The patch dispatches a watch as soon as that resource's
  model is known — what the singular `useK8sWatchResource` already does — and keeps `modelsLoaded`
  for its other job: while discovery is in flight an unknown model may simply not have arrived yet,
  so the entry is left out and the consumer keeps loading instead of getting a `NoModelError`; once
  discovery settles an unknown model is an error again. `results` gained `?.` on the per-key lookup
  now that a key can be absent, which also closes a pre-existing hole where a falsy
  `getIDAndDispatch` would have thrown. Together with `0025` this is what the terminal/logging lag
  investigation came down to: `0025` makes each sweep cheaper, `0026` stops a sweep blocking pages
  at all, and `0024` stops the plugin's Terminal tab waiting on the object either way.

  `0027-websocket-dialer-http1.patch` repairs the websocket fallout of `0025`. `proxy.NewTransport`
  sets `ForceAttemptHTTP2`, and Go configures HTTP/2 by appending `"h2"` to the `NextProtos` of the
  `tls.Config` it was handed — in place, on the very config `Proxy.ServeHTTP` passes to
  `websocket.Dialer`. Every upgrade through `/api/kubernetes/` then offered h2 in ALPN, got an
  HTTP/2 connection instead of a `101`, and failed with `protocol "h2" was given but is not
  supported ... malformed HTTP response "\x00\x00$\x04..."` (an HTTP/2 SETTINGS frame), retrying
  in a tight loop. `NewProxy` now clones that config once and pins the dialer's copy to
  `NextProtos: ["http/1.1"]`, leaving the shared config — and the reverse proxy's HTTP/2 — alone.

  `0028-websocket-copy-error-logging.patch` and `0029-websocket-backend-ping.patch` address why
  VNC/exec/attach sessions go quiet with nothing in bridge's own logs to explain it.
  `Proxy.ServeHTTP` logged a dial failure and an upgrade failure, but once `copyMsgs`'s two
  goroutines were relaying, an error ending either leg — a reset, an apiserver restart, an idle
  conntrack entry a NAT/CNI reaped — went straight into `errc` and the select loop just returned;
  nothing was ever logged. `0028` tags each goroutine with which leg it drives
  (`"backend->frontend"` / `"frontend->backend"`) plus the request URL and logs the error that
  ends it: a clean closure (browser navigated away, an exec session ran its course, codes
  1000/1001) is as frequent as sessions ending and would drown out everything else at error level,
  so it's `V(2)`; anything else (1006 abnormal closure, a timeout, a plain network error) is
  unconditional, since that's the class of silent drop worth seeing. `0029` closes a second, more
  specific gap: the ticker in `ServeHTTP` only ever pinged the *frontend* leg ("prevent load
  balancers and other middlemen from closing the connection early") — the bridge→apiserver leg had
  no application-level keepalive at all. An idle stream (a VNC session on a static screen, a shell
  nobody is typing into) can sit on a conntrack entry that gets silently reaped; the frontend
  socket then still looks healthy (`ReadMessage` blocks, the existing ping keeps succeeding) while
  the backend is simply gone — a hang, not a drop, invisible to the user beyond a frozen screen and
  to bridge until something eventually times out. `0029` pings the backend leg on the same ticker,
  under the same `backendWriteMutex` `copyMsgs` and the exec-exit cleanup already share, so a dead
  backend now surfaces (and, via `0028`, gets logged) within one ping interval instead of hanging
  indefinitely.
  `0032-theme-colors.patch` makes the two background colors configurable per theme:
  `--theme-{light,dark}-background` (masthead, navigation sidebar, page frame — PatternFly's
  *secondary* background) and `--theme-{light,dark}-content` (the main content area — PatternFly's
  *primary* background), chart `config.theme.{light,dark}.{background,content}`. bridge refuses
  anything but a CSS hex color, since the values are written into a stylesheet verbatim, and
  exposes them as `SERVER_FLAGS.theme`. `index.html`'s head script — the one that already sets
  `pf-v6-theme-dark` before first paint — turns them into a `<style>` overriding
  `--pf-t--global--background--color--{secondary,primary}--{default,hover,clicked}` (hover/clicked
  derived with `color-mix`, darker in light and lighter in dark, as PatternFly's own are), using
  `html:root` selectors that outrank PatternFly's `:root:where(.pf-v6-theme-dark)` whatever the
  stylesheet order. Overriding the global tokens rather than the masthead/page component variables
  is deliberate: tabs, breadcrumbs, cards and console's own SCSS all derive from those two tokens,
  so the content area stays one color. The tokens PatternFly derives from the same palette steps
  are derived from the configured content color too, or menus, dropdowns and the notification
  drawer (`floating--*`), form controls (`control--default`) and nav hover (`action--plain--alt--*`)
  stay white/gray: on the content color in light, one `color-mix` step lighter in dark, as
  PatternFly's own are. Monaco (YAML and other code editors) has its own theme, which it writes as
  `--vscode-*` variables on `.monaco-editor`; those are pointed at the primary token (the secondary
  one for a read-only editor), and console's own dark-theme pin of the editor frame to gray-90 is
  undone to match. The same script creates a `theme-color` meta tag, and
  `ThemeProvider` re-points it at the computed secondary background on every theme change — a
  single JS-managed tag rather than two `media` ones, because console's theme can be set
  independently of the OS. That covers Safari 15–18 and Chromium-based browsers/PWAs; Safari 26
  dropped `theme-color` and tints from the page's top edge and body background instead, which are
  the same color. Text colors are not touched. The terminal and logging plugins have their own,
  independent color schemes (`colorScheme.light`/`.dark` in their charts, see their READMEs).

  `0033-ws-factory-send-while-connecting.patch` stops `WSFactory.send` throwing
  `InvalidStateError: Still in CONNECTING state`. It called `WebSocket.send` unguarded, and core's
  Pod Terminal (`PodConnect` in `pod-connect.tsx`) types `exit\r` into the shell, one `send` per
  character, from its effect cleanup — so unmounting it before the exec handshake finished threw
  inside a React cleanup and took the whole page into the error boundary. `0019` makes that the
  normal case on a cold load of `/k8s/ns/<ns>/pods/<pod>/terminal`: `useFlag` is `undefined` until
  the terminal plugin's `console.flag` handler has fetched its `config.json`, so core's tab mounts,
  opens an exec socket, and is dropped ~a second later when the flag turns true. `send` now queues
  while the socket is `CONNECTING` and flushes on open, before the `open` handlers run; `destroy()`
  and reconnects drop the queue, since it belongs to a session that never started. Every
  `WSFactory` caller benefits (Cloud Shell sends resize the same way). `0019` deliberately still
  treats `undefined` like `false`: `undefined` is also the permanent state on a console without the
  terminal plugin, and hiding core's tab until the flag resolves would remove it there for good.
  The cost is a short-lived exec session (and a brief flash of core's tab) on such a cold load.

  `0034-ecosystem-nav-switch.patch` makes the administrator navigation's Ecosystem section
  (Software Catalog, Installed Operators, Helm, plus any plugin entry placed in it) switchable:
  `--ecosystem-nav` (env `BRIDGE_ECOSYSTEM_NAV`, chart `config.ecosystemNav`), **on** by default,
  exposed as `SERVER_FLAGS.ecosystemNav`. It gates the section through a feature flag,
  `ECOSYSTEM_NAV`, seeded synchronously in `features.ts`'s `defaults` (like `AUTH_ENABLED`) rather
  than by a `console.flag` handler, so the section never flickers in or out on load; a missing
  `ecosystemNav` (an older bridge, off-cluster dev) counts as on. Hiding a section hides every item
  pointing at it, since only section-less items render at the top level. The admin guided tour's
  Software Catalog step points into that section, so it is dropped too when the section is off.
  The pages themselves stay reachable by URL.

  `0035-kubernetes-cluster-details.patch` gives the cluster dashboard's Details card a real
  non-OpenShift mode. "OpenShift" there now means a ClusterVersion model in API discovery, not
  `FLAGS.OPENSHIFT`: the latter only checks that `config.openshift.io` exists, which
  `charts/openshift-console-crds` makes true on any cluster (Console/Infrastructure/OAuth CRDs), so
  the card used to render its OpenShift layout with every row "Not available". Discovery rather
  than a ClusterVersion read, because a non-admin on real OpenShift gets 403 there and would
  otherwise lose the OpenShift card. Off OpenShift the card keeps its "Details" title but drops
  "View settings" and Update channel, and shows: Cluster API address / Cluster ID / Infrastructure
  provider from the Secret `kube-public/cluster-details` (keys `apiAddress`, `clusterID`,
  `infrastructureProvider`, read as the logged-in user; each row only when set, all of them
  silently absent when the Secret is missing or unreadable), the Kubernetes version from the
  apiserver's live `/version` (upstream fetched a relative `version`, which hit bridge's index
  handler and was never JSON), and "Latest version" from bridge's new
  `/api/console/kubernetes-release`. That endpoint resolves `--kubernetes-release-url` (env
  `BRIDGE_KUBERNETES_RELEASE_URL`, chart `config.kubernetesReleaseURL`, default
  `https://dl.k8s.io/release/stable.txt`) server-side and caches the result an hour (failures
  5 min, last good version kept), so it uses the pod's egress, sidesteps the CSP, and can point at
  a mirror; empty answers 404, which hides the row. The source is either an http(s) document
  holding one version or `oci://<registry>/<repository>`, whose tags are listed through the
  distribution API (anonymous bearer-token challenge, `Link` pagination, Docker Hub's
  `registry-1`/`library/` conventions; no registry client dependency) and the highest
  `ParseSemantic` version wins. Pre-releases are skipped unless their pre-release part fully
  matches the regex in `?prerelease=` -- k3s tags releases `v1.34.1-k3s1`, and "all pre-releases"
  would pick `-rc1-k3s1` tags, hence `?prerelease=k3s\d+`; the parameter is read raw because form
  decoding turns that `+` into a space. A third source, `aks://<region>`, takes the newest
  non-preview version (`?preview=true` for previews) AKS offers in that region from the AKS Release
  Tracker's feed, `releases.aks.azure.com/parsed_data.json` -- undocumented, ~22 MB, served
  uncompressed. It is never stored, not even in memory: `findAKSRegion` streams it with
  `json.Decoder.Token`, skips every unrelated section token by token (decoding into
  `json.RawMessage` would buffer them), decodes region entries one at a time and stops at the
  match, so the live heap stays within a few MB; only the derived version plus the feed's
  `ETag`/`Last-Modified` are kept, and the hourly refresh is a conditional GET that is normally a
  304. Region matching lowercases and drops spaces, mapping the feed's "West Europe" onto
  `westeurope`. The row's status (up to date / within update policy /
  update recommended) follows the same Secret's `versionPolicy` (`major`|`minor`|`patch`, default
  `patch`) and `versionsBehind` (default 0): the policy names the version part compared, finer
  parts are ignored, and lagging in a *coarser* part is always outside the policy (see
  `kubernetes-release.ts`). The chart's `clusterDetails` block can render that Secret and, by
  default, a Role/RoleBinding letting `system:authenticated` get/list/watch it by name.
  `0036-chart-tooltip-pointer-overflow.patch` keeps the hover tooltip's pointer on narrow charts
  (the cluster dashboard's utilization sparklines). `ChartLegendTooltip` (`public/components/graphs/tooltip.tsx`,
  used by every area/stack graph) put the flyout right of the cursor if it fit there, else left if
  it fit there, and otherwise let PatternFly's `constrainToVisibleArea` clamp it into the chart —
  on top of the hovered point — and hid the pointer. A sparkline is often narrower than two
  flyouts, so that dead zone covered the middle of the chart. The flyout now goes to whichever side
  has more room and overflows the chart; tooltips render into Victory's portal `<svg>`, which is
  `overflow: visible`, and console's graph styles already expect tooltips to overflow. Victory's
  clamp is therefore off, and the patch places the flyout itself via `centerOffset`/`pointerOrientation`,
  keeping the vertical clamp in step with how `ChartLegendTooltipContent` positions the label.

  `0037-date-time-format.patch` decouples how dates and times are formatted from the console
  language: two user preferences in the Language tab, *Date and time format* (`console.dateTimeLocale`:
  `language` — upstream behaviour, the default — `browser`, or a BCP 47 locale; the list offers the
  browser's own `navigator.languages` first, then a curated set, each with a live sample) and *Time
  format* (`console.hourCycle`: `auto`, `h12`, `h23`), so English UI with German dates or a 24-hour
  clock is possible. "Browser" is the locale `new Intl.DateTimeFormat()` resolves to with none given,
  which is all a page can see of the OS regional settings. Like the language itself, both are user
  settings mirrored into localStorage (`bridge/date-time-locale`, `bridge/hour-cycle`, by
  `useDateTimeFormat` in `DetectLanguage` and directly on select) because `console-shared`'s
  `utils/datetime.ts` must read them synchronously. Its formatters used to be `Intl.DateTimeFormat`
  instances built once at module load from the language; they are now lazy objects with the same
  `format`/`formatToParts`/`resolvedOptions` (arrow functions, since callers pass `format` around
  unbound as a chart `tickFormat`), resolving locale and hour cycle per call against a one-entry
  cache — so a change applies without a reload, which upstream's language switch never did for them.
  The hour cycle only applies to formats with an `hour`. Relative times ("5 minutes ago") are words
  and stay in the console language. The SDK's `Timestamp` is console's own, so plugins using it
  follow along; a plugin that formats dates itself has to read those localStorage keys too, which
  every plugin here does (see "Date and time preferences in plugins" below). The keys and the
  `console:date-time-format-change` window event are therefore a contract with plugins.

  `0038-utilization-chart-overlay-tooltip.patch` moves the dashboard utilization charts' hover
  tooltip out of the chart altogether, since even with `0036` it covers most of a 70px-tall
  sparkline. `AreaChart` gained an `overlayTooltip` prop, set by both utilization items
  (`UtilizationItem`, `MultilineUtilizationItem`), which makes it use a cursor voronoi container
  with `ChartOverlayTooltip` (`public/components/graphs/overlay-tooltip.tsx`) for single- and
  multi-series charts alike. Rather than a Victory flyout inside the SVG, that renders a PatternFly
  tooltip (`pf-v6-c-tooltip`) into `document.body`, `position: fixed`: above the plot, its arrow on
  the cursor line, flipped below when the viewport has no room above, and pushed in from the
  viewport edges with the arrow kept on the cursor (`--pf-v6-c-tooltip--m-top--InsetInlineStart`).
  Living outside the card is what lets it escape `.co-utilization-card__body`'s `overflow: hidden`,
  which would clip anything the SVG drew past the card. The placement comes from a zero-width
  `<rect>` the component draws at the cursor across the plot (`scale.y.range()`), whose
  `getBoundingClientRect()` is the only geometry it needs. Title and rows follow
  `ChartLegendTooltip`'s rules (stacked: date, every series; otherwise: main series' value and
  date, the rest listed). Other area/stack graphs keep the in-chart flyout.

  `0039-time-zone.patch` adds a third preference to `0037`'s tab, *Time zone* (`console.timeZone`:
  `browser` — the default, and what Intl uses when given none — `UTC`, or any IANA zone, from a
  typeahead over `Intl.supportedValuesOf('timeZone')`), mirrored as `bridge/time-zone` the same way.
  The lazy formatters pass it as `timeZone` unless their options fix one, so `utcDateTimeFormatter`
  (the Timestamp tooltip) stays UTC. `plugins/logging` applies it to its time column even without a
  chosen format (the compact default in that zone). `plugins/terminal` runs shells in it: Pod
  sessions set `TZ` in the exec command, Node sessions pass it to the shim, which hands `login -p -f`
  an environment of exactly `TERM` and `TZ` — see that plugin's README, "Time zone".

  `0040-details-item-description-before-swagger.patch` stops Deployment and StatefulSet details
  pages failing intermittently with `undefined is not an object (evaluating 'e.apiGroup')`.
  `PodDisruptionBudgetField` renders a `DetailsItem` with only a `description`
  (`getResourceDescription(PodDisruptionBudgetModel)`, no `obj` or `path`). That memoized lookup
  returned, and cached, `null` while the OpenAPI definitions were still being fetched; on the next
  render `DetailsItem` fell back to `getPropertyDescription(undefined, undefined)`, whose memoize
  key `referenceForModel(undefined)` throws. `0026` makes that early render the normal case, since
  pages now render during API discovery, usually before `fetchSwagger` resolves. `DetailsItem` now
  describes a property only when it has a model and a path, the swagger memoize keys tolerate a
  missing model, and `getResourceDescription`/`definitionFor` are not memoized until the
  definitions are there, so the PDB description appears once they arrive.

  `0041-oidc-token-passthrough.patch` adds `--user-auth-oidc-token-passthrough` (env
  `BRIDGE_USER_AUTH_OIDC_TOKEN_PASSTHROUGH`, chart `auth.oidcTokenPassthrough`), for a Dex that
  answers a `token_passthrough` scope with the upstream IdP's access token in
  `passthrough_access_token`/`passthrough_expires_in` -- e.g. an Entra token for the AKS audience,
  on a cluster whose apiserver accepts only that. The session's bearer token becomes that token
  instead of the id_token, which is still verified. A missing field fails the login rather than
  falling back, and the session expires at the earlier of the two lifetimes. It requires
  `--user-auth=oidc` and refuses `--user-auth-service-account-token`, the other way of reaching
  such an apiserver.

  `0042-oidc-subject-base64url.patch` fixes `0004`'s object-ID `Impersonate-User` (a non-default
  `--user-auth-preferred-user-identifier`), which base64-decodes the OIDC subject. It only took the
  padded standard alphabet, while Dex encodes subjects as unpadded Base64URL, so the decode failed,
  no `Impersonate-User` was set, the request was refused, and a successful login ended in a
  redirect loop. Both encodings, padded or not, are accepted now.

  `0043-internal-client-impersonation.patch` covers the Kubernetes clients bridge builds itself
  rather than proxying: user settings, OLM and the login metrics. With
  `--user-auth-service-account-token` they kept sending `User.Token`, which that mode exists to
  avoid, so they failed on an apiserver that doesn't accept the user's token. They now get the
  service account token plus the same session-derived `Impersonate-User`/`-Group` (group filters
  included) through `auth.ConfigureKubernetesClient`, and refuse to build a client when no user can
  be derived, rather than send the service account's token unimpersonated. `User.Token` itself is
  left alone, so nothing else starts receiving the service account token. The masthead (`useUser`)
  also prefers the stored display name over the object-ID username.

  `0044-websocket-group-headers.patch`: `Proxy.ServeHTTP` built the websocket backend handshake
  with `proxiedHeader.Set(key, r.Header.Get(key))`, which keeps only a header's first value. The
  plain HTTP path (`httputil.ReverseProxy`) copies them all, so with `0005`'s session-derived
  groups a list loaded with every `Impersonate-Group` while its watch, an `exec` or a log follow ran
  with the first group only. Every value is copied now, and `system:authenticated` is appended only
  when not already present.

  `0045-aks-workload-identity-version-lookup.patch` adds a fourth `--kubernetes-release-url`
  source, `aks://auto-discover/with-workload-identity`, for AKS clusters whose console should not
  depend on the public Release Tracker feed: IMDS supplies the node's subscription and location,
  bridge exchanges its projected service account token at Entra for an ARM token, and asks the
  regional `kubernetesVersions` API (`?preview=true` admits previews). Azure public cloud only.
  The console pod needs Azure Workload Identity (the webhook's `AZURE_CLIENT_ID`,
  `AZURE_TENANT_ID`, `AZURE_FEDERATED_TOKEN_FILE`; audience `api://AzureADTokenExchange`), an
  identity holding `Microsoft.ContainerService/locations/kubernetesversions/read` at subscription
  scope, and egress to `169.254.169.254`, `login.microsoftonline.com` and `management.azure.com`.
  Anything missing or failing logs a warning and answers 404, hiding the row instead of comparing
  against a stale version. Success is cached an hour, failures five minutes, refusals (401/403/429,
  a rejected federation, a TLS rejection) 24 hours, per bridge process. Credentials and response
  bodies are never logged, redirects are refused, and there is no fallback to another identity or
  to the public feed.
- `plugins/<name>/patches/frontend/` — patches against the plugin's upstream JS/TS source, applied
  in the Docker builder stage before `npm ci && npm run build`.
- `plugins/<name>/patches/backend/` — patches applied against **this repo's own**
  `plugins/<name>/api` Go package (not upstream) in the Docker builder stage, via
  `git apply --no-index` (no `.git` needed there).

## Monitoring plugin: Targets and silences

`plugins/monitoring/patches/frontend/0008-truncate-long-target-endpoints.patch` cuts endpoint URLs
longer than 50 characters in the Targets list with `...`, the full URL in a tooltip.
`0009-silence-creator-display-name.patch` makes the new-silence form's Creator default to the
name the masthead shows instead of the object-ID username, which stays the fallback:
`state.sdkCore.userResource.fullName` when present, else the display name console keeps in
`localStorage['name']` (trimmed the way console's `useUser` trims it). `userResource` is `null`
when bridge has no user resource to offer, which is why the stored name matters. It lives in the
plugin; console core needs no change. `0010-silence-default-critical-regex.patch` makes a fresh
new silence start with one matcher, `severity` =~ `critical` (regex checked), instead of an empty
one; silences created from an alert or edited keep their own matchers.
## Date and time preferences in plugins

Console's three date/time preferences (`0037`, `0039`: regional format, 12/24-hour clock, time
zone) reach plugins only through the localStorage keys console mirrors them into
(`bridge/date-time-locale`, `bridge/hour-cycle`, `bridge/time-zone`, plus `bridge/last-language`).
Plugins using the SDK's `Timestamp` get them for free; everywhere a plugin formats or parses a
date itself, it goes through one file, `date-time-preferences.ts`, copied into each plugin that
needs it (kubevirt's copy is reformatted to its own lint rules): `lazyDateTimeFormatter(options)`
resolves locale, hour cycle and time zone per call (same semantics as console's `datetime.ts`, a
formatter that fixes its own `timeZone` stays there), and `toWallClock`/`fromWallClock` convert
between an instant and the wall clock in the chosen zone, for date/time *inputs*, which must read
back in the zone they were shown in. Where it lives:
- monitoring (`patches/frontend/0006-console-date-time-preferences.patch`): its copy of console's
  formatters (query browser, alert/incident charts and tooltips), incident chart day buckets
  (midnight in the chosen zone), silence start/end inputs (`formatSilenceDate`/`parseSilenceDate`,
  which still accepts ISO instants) and the legacy dashboards' custom time range. Perses dashboards
  (`0007-perses-time-zone-preference.patch`) follow the *time zone* only: Perses has its own zone
  concept (`TimeZoneProvider`, the URL's `tz` from its picker, else `'local'`, a default
  `TimeRangeProviderWithQueryParams` hard-codes), so `PersesWrapper` nests a provider defaulting to
  `persesTimeZone()` (console's preference, else `'local'`), the toolbar's picker and the Lightspeed
  timeseries (was fixed UTC) use the same default, and an explicit `tz` still wins. Locale and
  12/24-hour do not reach Perses: it formats with fixed `date-fns`/ECharts patterns
  (`HH:mm:ss`, `MMM dd, yyyy - HH:mm:ss`, axis `{MM}/{dd} {HH}:{mm}`) with no option for either.
- networking (`0012-console-date-time-preferences.patch`): the area charts' time axis.
- kubevirt (`0003-console-date-time-preferences.patch`): its own Timestamp/formatters (which used
  the *browser* locale, not the console language), the VMI list's creation date, chart tooltips
  and per-day grouping, self-validation timestamps. Generated resource names (snapshot, job
  timestamps) deliberately keep local `yyyyMMdd-HHmmss`.
- filesystem: the file info dialog's modified/accessed/changed times.
- logging: its time column (explicit format choice only; see its README).
- terminal: no dates in its UI; shells get `TZ` (see its README, "Time zone").
- cert-manager, external-dns, external-secrets, flux: SDK `Timestamp` plus durations only.
- assessment: SDK `Timestamp` only.

## Plugin backend extension pattern

Both `plugins/monitoring/main.go` and `plugins/networking/main.go` follow the same shape: build a
shared `http.ServeMux`, call `api.RegisterHandlers(mux)`, then serve the plugin's static frontend
assets (built from upstream) plus any registered API routes from that mux.

`plugins/*/api/api.go` defines the registration mechanism:

```go
func Register(registrar HandlerRegistrar)   // called from a backend patch's init()
func RegisterHandlers(mux *http.ServeMux)   // called once from main.go
```

New backend behavior is added as a **new `.go` file dropped into `api/` via a backend patch**,
registering its routes in an `init()` that calls `api.Register(...)`. `plugins/monitoring/api/config.go`
is a live example: it serves `/config.json` (proxied by console at
`/api/plugins/monitoring-plugin/config.json`) so the monitoring-plugin frontend can detect a
non-CMO Prometheus-compatible backend (e.g. VictoriaMetrics) via env-configurable
`PLATFORM_PROMETHEUS_LABEL` / `PLATFORM_*_ACCESS_REVIEW_*` instead of hardcoded CMO labels/RBAC —
see [plugins/monitoring/VICTORIA-METRICS-TODO.md](plugins/monitoring/VICTORIA-METRICS-TODO.md) for
the full set of VictoriaMetrics-compatibility findings and which are/aren't fixable from this repo
(some bugs live in `openshift/console` core itself, outside what this repo builds).

## Plugin APIs: proxy path and credentials

A plugin's REST API is served over console's **plugin proxy**, not its asset route. Console proxies
`/api/proxy/plugin/<ConsolePlugin name>/api/<rest>` to the plugin Service, strips that prefix (so
the backend sees `/<rest>`, i.e. routes are registered as `/v1/...`) and passes the method, query
string and body through. That is what makes ordinary REST possible; the asset route
(`/api/plugins/<name>/...`) only ever issues a bare GET and drops the query string, which is why
these APIs used to smuggle arguments as base64url-JSON path segments and custom headers. Only
things that genuinely are static assets stay on the asset route: the frontend bundle, i18n, and the
`/config.json` files the monitoring, terminal, logging and filesystem plugins read before any flag is
set.

Each proxied plugin needs an entry in the console chart's `plugins[].proxy` (rendered into
`--plugin-proxy`/`BRIDGE_PLUGIN_PROXY`) — without it the plugin's API 404s. The plugin's own chart
declares the same thing in its `ConsolePlugin` `spec.proxy` for clusters where console-operator
reads the CR instead.

Backends authenticate with the credentials console forwards on those routes (`Authorization`, plus
`Impersonate-User`/`-Group` when console itself authenticates as its service account — see
`--plugin-impersonation`), so every API server call a plugin makes is subject to the logged-in
user's own RBAC and the plugin's ServiceAccount holds no roles. `USE_SERVICE_ACCOUNT_TOKEN=true`
(chart `useServiceAccountToken`) switches a plugin back to its own mounted token and re-renders its
RBAC. Two invariants: a request with no forwarded `Authorization` is a 401, never a silent fallback
to the plugin's own token; and the plugin's own token is never sent together with caller-supplied
`Impersonate-*` headers (the API server authorizes impersonation against the token's owner, so
forwarding both of *those* grants nothing extra, while pairing them would).

`plugins/logging` and `plugins/filesystem` are the exceptions, and for the same reason: each has a
per-node DaemonSet whose pod the backend has to find, which needs permissions a user typically
lacks. Both keep a Role scoped to that one lookup and authorize the caller separately, with a
`SelfSubjectAccessReview` built from the forwarded credentials -- `get nodes/proxy` for logging
(what console core's own Node Logs tab requires), `create pods/exec` for filesystem (what
`kubectl exec` and `kubectl cp` require, and the honest equivalent of read/write access to a
container's filesystem).

## plugins/filesystem

Adds a **Files** tab to the Pod details page (next to Terminal): a lazily-expanded tree of any
container's filesystem, with upload (drag-and-drop onto a folder), download, view, info, move,
delete, folder download as an archive, and archive extraction. Console core has no file browser,
so unlike the terminal and logging plugins this one needs **no patch in `patches/`** -- its
`console.tab/horizontalNav` extension only ever adds a tab. The flag it is gated on
(`FILESYSTEM_PLUGIN_POD_BROWSER_ENABLED`, from the backend's own `/config.json`) therefore gates
nothing in core; it exists so a cluster without the agent DaemonSet gets no tab at all rather than
one that fails on every click.

One image, three roles (the `logging` pattern, extended): `filesystem-plugin` is the unprivileged
Deployment console talks to, `filesystem-plugin agent` the privileged DaemonSet, and
`filesystem-plugin helper` a short-lived process the agent spawns *inside* a container's mount
namespace -- the only one that touches a container filesystem. All three implement the *same* gRPC
service (`plugins/filesystem/proto/filesystem/v1/filesystem.proto`), which is why `Target` names a
namespace, pod and container rather than a node and a PID: each hop answers one part of the
question the browser was able to ask.

- **Protocol.** ConnectRPC. Console's plugin proxy is an HTTP/1.1 reverse proxy, and the Connect
  protocol is the one of the three connect-go serves that works over HTTP/1.1 for both unary calls
  and server streams. Client streaming needs HTTP/2 and is unusable from a browser, so `Upload` is
  a unary call carrying `offset`/`last` and the frontend drives the sequence; `ReadFile` and
  `Archive` are server streams. backend->agent is gRPC over h2c; agent->helper is the same gRPC
  over a `socketpair(AF_UNIX, SOCK_STREAM)` -- no network, no listener, no address, and
  `net.FileConn` makes the existing h2c server work on it unchanged.
- **Authorization.** `create pods/exec` on the pod, via `SelfSubjectAccessReview` with the
  forwarded credentials. The pod itself is read as the caller too, so the backend's own
  ServiceAccount holds only `get`/`list` pods in its namespace, for the agent lookup.
- **Reaching a container.** The agent resolves the CRI container ID to a PID by scanning
  `/proc/*/cgroup` (runtime-agnostic; no CRI socket, no `k8s.io/cri-api`/grpc-go dependency) and
  spawns a helper that joins `/proc/<pid>/ns/mnt`. After that the helper's `/` *is* the container's
  root, so `internal/rootfs` is ordinary `os` calls and the kernel is the containment boundary.
  Three non-obvious things make this work, all in `internal/helper/enter_linux.go`:
  `setns(CLONE_NEWNS)` fails with EINVAL from Go because the runtime shares one `fs_struct` across
  threads (`CLONE_FS`) and `mntns_install()` wants `fs->users == 1` -- `unshare(CLONE_FS)` on a
  locked thread fixes it, with no cgo constructor or `nsexec` assembly; the kernel then moves that
  thread's root and cwd to the new namespace; and because all of that is *per-thread*, `Enter` ends
  in an `execve` (serving without it silently answers out of the agent's own filesystem). The
  re-exec is an `execveat(2)` of an fd opened on `/proc/self/exe` *before* entering, since the
  agent's binary does not exist inside the container -- which also means the helper must stay
  statically linked.
- **Helper lifetime.** A process in a container's mount namespace keeps that namespace and every
  mount in it alive after the container is gone, which is how a volume fails to detach and a pod
  sticks in Terminating. So: a `pidfd` on the container's PID 1 kills the helper the moment it
  exits, an idle grace period (`agent.helperGraceSeconds`, 15s) bounds the rest, and
  `agent.maxHelpers` caps how many a node runs. The grace period is only an optimisation --
  spawning a helper measures at ~0.6 ms, well under the two API-server round trips the backend
  already makes per request.
- **User namespaces.** A pod with `hostUsers: false` is still reachable: `mntns_install()` checks
  `ns_capable(owning_user_ns, CAP_SYS_ADMIN)` and an ancestor's capability applies in every
  descendant. What breaks is *identity* -- the helper joins only the mount namespace, so it reads
  the node's numbering -- so the agent translates through `/proc/<pid>/uid_map` and `gid_map`
  (`internal/agent/idmap.go`). The helper cannot simply join the user namespace too:
  `setns(CLONE_NEWUSER)` refuses a multithreaded caller with EINVAL.
- **Agent exposure.** The agent is root, `hostPID` and privileged by default (`runAsUser: 0` is
  load-bearing: opening another process's `/proc` entry needs ptrace-level access), never calls the
  API server (its token is not mounted), refuses to start without a shared token
  (`--agent-token`/`AGENT_TOKEN`, generated into a Secret by the chart and reused across upgrades
  via `lookup`), and is fenced by a NetworkPolicy that admits only the backend.
- **Archives.** The helper streams an *uncompressed* tar out of the container and the agent wraps
  it -- gzip, zstd, or a streaming transcode to zip -- so the bytes are compressed before they
  cross the node boundary and the namespace-joined process stays limited to syscalls and tar
  framing. Level at rollout via `--archive-compression-level` / `ARCHIVE_COMPRESSION_LEVEL` (chart
  `agent.archiveCompressionLevel`): a 0-9 scale where 0 means each codec's default, mapped onto
  deflate for zip and tar.gz and onto zstd's four encoder levels for tar.zst. `Extract` stays in
  the helper, since its destination is inside the container; it detects the format by magic number,
  not by suffix, and clamps every member inside the destination.

Generated protobuf/Connect code is committed under `gen/` (Go) and `src/gen/` (TypeScript), so
neither a build nor the Dockerfile needs `protoc`; see the plugin's README for how to regenerate.

## plugins/assessment

Lists of Trivy Operator reports (`aquasecurity.github.io/v1alpha1`, all twelve kinds) in an
**Assessments** nav section; console core needs no patch, and the backend only serves the built
assets -- every report is read by the browser through `/api/kubernetes/` as the logged-in user. The
`VulnerabilityReport` CRD is the primary control: a `console.flag/model` sets
`ASSESSMENT_PLUGIN_VULNERABILITY_REPORT`, which the section and every item require, and each item
also requires its own CRD's flag. Lists are sortable (`sort.ts`), use console's *Manage columns*,
and add Severity (default Critical+High) / Resource kind row filters plus `rowSearchFilters`
(SDK 4.22) on resource and image. The scanned object comes from the `trivy-operator.resource.*`
labels and is linked through the report's controller owner reference. Console's default details
page is used, except for ClusterComplianceReport (own page: Details = report overview plus all
controls, Report = failed controls expanded to the resources failing them, matched by check ID
against the config audit/RBAC/infra reports). Vulnerability, config audit, RBAC assessment and SBOM
reports get a **Report** tab (`console.tab/horizontalNav`, `src/components/report/`) presenting the
findings (severity filters default to Critical+High; vulnerabilities: Fixable on; checks: Failed
only; SBOM: CycloneDX components). trivy-operator has no manual compliance trigger; *Generate
report now* (a `console.action/resource-provider`, so it also re-supplies console's common actions)
moves `status.updateTimestamp` back to `creationTimestamp`, which makes the operator's next
reconcile regenerate the report (see the plugin README). Pure logic is in `src/utils/` and unit
tested with `node:test` (`npm test`).
## openshift-console-stack

`charts/openshift-console-stack` bundles the console chart, every plugin chart and
openshift-synchronizer (`projectSynchronizer`), each behind `<key>.enabled`; see its README. Its
dependencies are `file://` paths vendored by `helm dependency build` (the publish workflow runs it
before lint/package), so the published stack carries the subcharts of the same commit, and any chart
change also changes the stack's package -- bump its version too before a release. Two mechanisms
worth knowing before touching it:
- An enabled plugin reaches the console through `import-values`: its `consoleRegistration` lands in
  `console.pluginRegistry.<key>`, a map the console chart appends to `plugins`/`i18nNamespaces`.
  A disabled subchart is dropped before imports run, so it is never registered; imports read chart
  defaults only, so user overrides go to `console.pluginRegistry.<key>`.
- Its defaults reproduce the names and labels of the charts installed as separate releases:
  `fullnameOverride`, `nameOverride` (an alias replaces `.Chart.Name`, hence the label and the
  container name, which therefore use the `name` helper) and `instanceOverride`, which every chart
  takes for `app.kubernetes.io/instance` because selectors are immutable. A new plugin chart needs
  the same three plus a `consoleRegistration`, and must use its `instance` helper wherever it would
  write `.Release.Name`.

The CRD chart is deliberately not a dependency: Helm maps all objects of a release before applying
any, so a release cannot create the ConsolePlugin CRD and ConsolePlugin objects together.

## Console base path

bridge can be served under a sub-path: `--base-path` (chart `config.basePath`). `--base-address`
is scheme://host only, and bridge drops any path given there. Every bridge route, `/health` and
`/api/...` included, then lives under that prefix, so plugin frontends must never hardcode
root-relative console URLs:
- this repo's own plugins use a small `consolePath()` helper (`SERVER_FLAGS.basePath`);
- the monitoring and kubevirt frontend patches prefix `window.SERVER_FLAGS.basePath` the same way;
- networking uses relative `api/...` URLs, which resolve under console's `<base href>`.

The SDK's k8s helpers (`useK8sWatchResource`, `k8sGetResource`, ...) already handle the prefix;
hand-built WebSocket URLs don't.

## Working with patches

1. Never hand-edit files inside a cloned `console/`, `plugins/*/upstream/`, or Docker build
   context expecting it to persist — those are ephemeral. Instead, edit or add a `.patch` file.
2. To modify existing behavior, edit the relevant `.patch` file directly (patches here are hand-
   maintained unified diffs, not auto-generated from a fork branch) — or regenerate one by cloning
   upstream, applying the existing patch stack, making the change, and running
   `git diff > patches/000N-name.patch`.
3. Patch order matters — later patches may depend on files/hunks introduced by earlier ones in the
   same directory. Keep numbering dense and sequential.
4. After touching any patch, verify it still applies cleanly against the pinned ref before
   committing (`make build-console` / `make frontend-source-monitoring` / `make frontend-source-networking`,
   or `git apply --check` inside a manual clone).
