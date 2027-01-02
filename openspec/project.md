# Eclipse Che Dashboard - Project Specification

## Overview

Eclipse Che Dashboard is the web-based user interface for Eclipse Che, providing workspace management capabilities for developers using Kubernetes-native development environments.

## Core Features

### 1. Workspace Management

- Create workspaces from Git repositories (Factory flow)
- Start, stop, restart, and delete workspaces
- View workspace status and real-time events
- Access workspace IDE
- Restore workspaces from backup images
- Show the workspace volume (PVC), its usage, and expand it (Storage tab of Workspace Details)

### 2. Factory Flow

The factory flow enables creating workspaces from URLs:

```
/load-factory?url=https://github.com/org/repo
```

Key components:

- URL parsing and validation (including `/tree/<branch>` and file-level URLs)
- Devfile resolution via data resolver route (SSRF-protected)
- Workspace creation with DevWorkspace API
- Progress tracking with step-by-step UI
- Reuse of existing running workspaces for the same factory URL

### 3. User Preferences

- **Git configuration** — user.name, user.email, per-provider git services
- **SSH keys** — generate and manage SSH key pairs
- **Personal access tokens** — per-provider PAT management
- **Container registry credentials** — docker config secrets
- **AI provider keys** — API keys for AI assistant providers
- **Device authentication tokens** — OAuth device-flow token management

### 4. AI Tools / Assistants

- AI Registry: list and filter AI tools by cluster architecture
- AI Selector Widget: select and inject AI tools into workspaces
- AI provider key management in User Preferences

### 5. Backup and Restore

- List workspace backups
- Restore workspaces from backup images (`/restore-from-backup`)
- Backend backup-config API per namespace

### 6. Administration

- Cluster-wide workspace limits
- Allowed source URLs
- Default editor configuration
- Getting-started sample workspaces
- Air-gap sample workspace support

### 7. Agent Sandboxes

- Backend contract for agent sandboxes — OpenShell DevWorkspaces managed via a REST API (create, list, get, start, stop, delete)
- The feature is gated by the CheCluster `spec.agentSandbox.enabled` flag on create, start, and the terminal-relay exec channel — existing sandboxes remain gettable, stoppable and deletable while the flag is off, but not startable, and the exec WebSocket refuses connections with `agent-sandbox-disabled`, so operators can wind them down; the sandbox image comes from `spec.agentSandbox.image` and must be digest-pinned
- Shared constants and DTOs in the common package: workload-kind/provider attributes, sandbox pod annotation, `AgentSandboxStatus` (Starting/Running/Stopped/Failed), failure reasons, error codes
- DevWorkspace-to-sandbox status mapping, with `GatewayUnreachable` and `ProgressTimeout` failure reasons surfaced to the UI
- Terminal-relay pod ownership helper: resolves the sandbox pod name from the annotation published by the DevWorkspace operator, re-resolved per use; the annotation is writable by users holding DevWorkspace update rights, so the resolver validates its shape and the relay must verify pod ownership independently
- The routes require an operator build that accepts the `openshell` workload kind; the feature is not backward-compatible with older operators once the flag is on
- The frontend is gated by the same `spec.agentSandbox.enabled` flag via the cluster-config selector: when the flag is on, a perspective switcher in the masthead (Workspaces / Agents, PatternFly menu components) switches the sidebar between the workspaces navigation and the Agents navigation (an Agents list entry at `/agents` and a Create Agent entry at `/agents/create`)
- The Create Agent page offers a data-driven harness dropdown (only harnesses with a published provider, OpenCode currently), an Import from Git panel restricted to public HTTPS repositories (the SSRF-protected data resolver runs as a UX pre-flight only, with explicit messages for unreachable or private/internal hosts — the backend create schema is the enforcement point), and a Universal Developer Agent Image sample tile that creates a sandbox with an empty `/sandbox` and no repository; submission posts through the backend contract and navigates to the agent details page
- The Agents list page shows every OpenShell agent in the user's namespace with live status badges (Starting/Running/Stopped/Failed) — a failure renders its reason (an unreachable gateway, or an unclassified failure such as an incompatible supervisor/runtime pair), never a generic error — plus repository, harness and age columns; the row's name link is the single open affordance: clicking it starts a stopped agent first (with a visible waiting state) and then navigates to the details page; kebab Start/Stop/Delete actions open confirmation dialogs — deleting a running agent states plainly that it will be stopped and deleted, and the delete dialog offers an explicit, off-by-default skip-cleanup checkbox; live status arrives over the existing DEV_WORKSPACE websocket channel, with both the list and details watches filtering on the workload-kind attribute and routing DELETED events (the list removes the row, the details page shows a terminal "no longer exists" state)
- The agent details page at `/agents/:namespace/:agentName` renders a breadcrumb back to the Agents list, status-aware header actions (Start enabled only for a stopped or failed agent, Stop only while starting or running, Delete always available as an outlined danger button), and tabs in the order Agent · Overview · Events · Terminal with the active tab routed at `/agents/:namespace/:agentName/:tabId`; tab precedence is routed tabId > explicit user click > Starting auto-select > Overview default, so a plain visit never auto-opens an exec session; the Starting auto-select is presentation-layer only (the URL is not rewritten and remains the source of truth, and the Overview frame shown before the Starting status arrives is intentional), and leaving Starting without a routed tab or user tab choice returns to Overview; a re-click of the already-active tab is a no-op (no URL rewrite, no selection pin); Overview shows repository, the harness display label mapped from the raw provider attribute, sandbox name, image digest, the read-only admin-owned `Default (not configurable)` policy, and creation time; Events shows DevWorkspace events and keeps rendering while the sandbox is still starting; while the sandbox is Starting, the Agent, Overview and Terminal tabs render a minimal `Creating OpenShell sandbox` waiting panel naming the sandbox instead of their content
- Interactive Agent and Terminal tabs, both backed by the exec relay WebSocket route and the same terminal component: the Agent tab runs the harness TUI, the Terminal tab a plain `/bin/sh`; the xterm bundle is lazy-loaded in a dedicated async chunk (a user who never opens a terminal tab never downloads it), a terminal mounts only while its tab is active, distinct states render for still-provisioning, denial, webhook-unavailable, stopped, not-found and session-limit outcomes (never a silent blank terminal), and a reconnect starts a fresh ephemeral PTY with no scrollback persistence — session persistence and tmux-based attach are deferred, and the Terminal copy states plainly that the shell is not the agent's supervised domain
- Known limitation: the DEV_WORKSPACE websocket subscription is bootstrap-scoped to the user's default namespace — agent pages in other namespaces show a staleness indication and receive no live events
- When the flag is off there is no switcher, no agents navigation, the agent routes redirect home, and no agent-related DevWorkspace watch activity happens
- Provider credentials are out of scope

## Architecture

### Frontend (React)

```
src/
├── components/     # Reusable UI components
├── contexts/       # React contexts (WorkspaceActions, etc.)
├── pages/          # Page-level components
│   ├── AgentSpace/
│   │   ├── Create/
│   │   ├── Details/
│   │   └── List/
│   └── Workspaces/
│       ├── Details/
│       ├── GetStarted/
│       ├── List/
│       ├── Loader/
│       ├── RestoreFromBackup/
│       └── UserPreferences/
├── services/       # API clients, helpers, registry
└── store/          # Redux Toolkit state management
```

### Backend (Fastify)

```
src/
├── routes/
│   └── api/        # Route handlers (one file per resource)
├── devworkspaceClient/
│   └── services/   # Kubernetes API wrappers
├── plugins/        # Fastify plugins (cors, staticServer, swagger, webSocket)
├── services/       # Business logic (PostStartInjector, etc.)
└── helpers/        # Utility functions
```

## API Endpoints

### DevWorkspaces

- `GET /dashboard/api/namespace/:namespace/devworkspaces`
- `POST /dashboard/api/namespace/:namespace/devworkspaces`
- `GET /dashboard/api/namespace/:namespace/devworkspaces/:name`
- `PATCH /dashboard/api/namespace/:namespace/devworkspaces/:name`
- `DELETE /dashboard/api/namespace/:namespace/devworkspaces/:name`

### DevWorkspace Templates & Resources

- `GET/POST/PATCH/DELETE /dashboard/api/namespace/:namespace/devworkspacetemplates/:name`
- `GET /dashboard/api/namespace/:namespace/devworkspaceresources`

### Configuration

- `GET /dashboard/api/server-config`
- `GET /dashboard/api/cluster-config`
- `GET /dashboard/api/cluster-info`
- `GET /dashboard/api/devworkspace/running-workspaces-cluster-limit-exceeded`

### User Data

- `GET/PATCH /dashboard/api/namespace/:namespace/gitconfig`
- `GET/POST/DELETE /dashboard/api/namespace/:namespace/ssh-key`
- `GET/POST/PATCH/DELETE /dashboard/api/namespace/:namespace/personal-access-token`
- `GET/POST/DELETE /dashboard/api/namespace/:namespace/dockerconfig`
- `GET/PATCH /dashboard/api/namespace/:namespace/workspace-preferences`

### AI

- `GET /dashboard/api/ai-registry` — cluster-level AI tool registry
- `GET/POST /dashboard/api/namespace/:namespace/ai-provider-key`
- `DELETE /dashboard/api/namespace/:namespace/ai-provider-key/:toolId`

### Device Authentication

- `GET /dashboard/api/namespace/:namespace/device-auth-token`
- `DELETE /dashboard/api/namespace/:namespace/device-auth-token/:tokenName`
- `POST /dashboard/api/namespace/:namespace/device-auth-token/initiate`
- `POST /dashboard/api/namespace/:namespace/device-auth-token/poll`

### Backup

- `GET/POST /dashboard/api/namespace/:namespace/backup-config`
- `GET /dashboard/api/namespace/:namespace/backups`
- `GET /dashboard/api/namespace/:namespace/devworkspaces/:workspaceName/backup-status`

### Agent Sandboxes

- `POST /dashboard/api/namespace/:namespace/agent-sandboxes` — creates the sandbox DevWorkspace; 200 `AgentSandbox` `{ devWorkspace, status }` (matching the house style of the other create routes); a create colliding with an existing DevWorkspace name returns 409 `SandboxAlreadyExists`
- `GET /dashboard/api/namespace/:namespace/agent-sandboxes` — `AgentSandboxList` of OpenShell sandboxes only, with mapped statuses
- `GET /dashboard/api/namespace/:namespace/agent-sandboxes/:sandboxName` — `AgentSandbox`
- `POST /dashboard/api/namespace/:namespace/agent-sandboxes/:sandboxName/start` — fetches and verifies the target is an agent sandbox, then patches `spec.started` to `true`; refused with 400 `AgentSandboxDisabled` while `spec.agentSandbox.enabled` is off; `AgentSandbox`
- `POST /dashboard/api/namespace/:namespace/agent-sandboxes/:sandboxName/stop` — patches `spec.started` to `false` only (the DevWorkspace and its sandbox gateway route are kept; cleanup is the operator's); `AgentSandbox`
- `DELETE /dashboard/api/namespace/:namespace/agent-sandboxes/:sandboxName` — 204; the operator's finalizer performs the cleanup; an optional `?skipCleanup=true` query param (schema-validated to the literal string 'true' — anything else is a 400 validation failure) patches the `controller.devfile.io/openshell-skip-cleanup: "true"` annotation onto the DevWorkspace before the delete; the dashboard only sets the annotation and never implicitly — honoring it and skipping the gateway cleanup is the sandbox controller's job
- `GET /dashboard/api/agent-sandbox/exec` — WebSocket upgrade (a dedicated route, separate from the object-watch channel) speaking the `v4.channel.k8s.io` subprotocol; like create and start it is gated by the `spec.agentSandbox.enabled` flag, refusing connections with `agent-sandbox-disabled` while the flag is off (and with `internal-error` when the flag cannot be read — the gate fails closed); the client supplies only `namespace`, `sandboxName` and `command` (`agent` for the harness TUI, `shell` for a plain `/bin/sh`) — never a pod, container or pod namespace — and the backend resolves the target per connection with the caller's token: DevWorkspace read in the caller's namespace, workload-kind assertion, sandbox pod annotation (routing information only, never authorization), pod read in the same namespace, supervisor pods and containers refused, and a fail-closed label cross-check — the pod must carry the operator's `controller.devfile.io/devworkspace_id` label and it must match the sandbox's DevWorkspace uid (the `controller.devfile.io/creator` label, when present, must match the caller), so a pod without the operator's labels is refused; authorization rests on the caller's token, the namespace-scoped reads and the apiserver's RBAC. Sessions are ephemeral PTYs (a reconnect starts a fresh one), capped per user (default 2) with an idle timeout (default 30 minutes), kept alive every 30 seconds with re-resolution that tears the session down when the annotation changes or disappears or the token expires; origin/host allowlisting and subprotocol pinning protect against cross-site WebSocket hijacking; connect, disconnect and denial are audit-logged without terminal payload. The exec admission webhook, the gateway's cookie bridge and the live-cluster exec plumbing are mocked in the dashboard backend, swap-ready, with the open integration questions documented at the mock site

The by-name routes validate `sandboxName` as a DNS-1123 label (max 63 characters) before any cluster access, and verify the fetched DevWorkspace's workload-kind attribute before reading or mutating it: a DevWorkspace that is not an agent sandbox yields a typed 404, so a regular IDE workspace under the same name cannot be read, patched or deleted through the agent sandbox routes. A DevWorkspace that does not exist at all propagates the Kubernetes API 404 unchanged.

`spec.agentSandbox.enabled` gates create and start — existing sandboxes stay gettable, stoppable and deletable while the flag is off, but not startable. Request input is constrained by the JSON schema: `project` is optional — a create request without a project yields a sandbox with an empty `/sandbox` and no cloned repository; when a project is present, `repositoryUrl` must be an HTTPS URL without embedded user credentials (the URL is written verbatim into the sandbox devfile's git remote, where credentials would be readable by anyone with DevWorkspace read rights) and `revision` is charset-restricted because it flows into a git checkout. This schema is the enforcement point — the resolver call the UI makes before submitting is a UX pre-flight, and host allowlisting/egress policy is explicitly out of scope. `name`/`providerName` are capped at 63 characters (an over-long value gets Fastify's default 400 validation body).

Agent-sandbox-specific validation failures return an `AgentSandboxErrorResponse` `{ code, message }` — 404 for `SandboxNotFound`, 409 for `SandboxAlreadyExists`, 400 for every other code — with these `AgentSandboxErrorCode` keys:

- `AgentSandboxDisabled` — create and start; `spec.agentSandbox.enabled` is false
- `ImageNotConfigured` — create only; `spec.agentSandbox.image` is missing
- `ImageWithoutDigest` — create only; the configured image is not digest-pinned
- `InvalidProviderName` — create; the provider name does not match the allowed pattern
- `InvalidSandboxName` — create and the by-name routes; the name is not a DNS-1123 label
- `SandboxNotFound` — by-name routes; a DevWorkspace exists under the name but is not an agent sandbox
- `SandboxAlreadyExists` — create; a DevWorkspace already exists under the requested name
- `UnknownWorkloadKind`, `WorkloadKindImmutable`, `TooManyContainerComponents` — surface only from the defensive pre-validation of the built object (a builder regression or a future update flow), never from a well-formed request

Payload JSON-schema failures (missing or mistyped fields) produce Fastify's default 400 error body instead. The routes require an operator build that accepts the `openshell` workload kind; older operator builds reject the workload-kind attribute once the feature flag is on.

### Workspace Storage

- `GET/PATCH /dashboard/api/namespace/:namespace/devworkspaces/:workspaceName/storage` — PVC status, and expansion (`{ "size": "15Gi" }`, grow only)
- `GET /dashboard/api/namespace/:namespace/devworkspaces/:workspaceName/storage/usage` — `df` of the projects volume, running workspaces only
- `GET /dashboard/api/namespace/:namespace/devworkspaces/:workspaceName/storage/quota?size=` — checks a new size against the namespace ResourceQuotas and LimitRanges

### Cluster Operations

- `GET /dashboard/api/namespace/:namespace/pods`
- `GET /dashboard/api/namespace/:namespace/events`
- `GET /dashboard/api/namespace/:namespace/kubeconfig`
- `GET /dashboard/api/namespace/:namespace/scc-permission`

### Editors & Samples

- `GET /dashboard/api/editors/devfile`
- `GET /dashboard/api/getting-started-sample`
- `GET /dashboard/api/airgap-sample`

### Data Resolver (SSRF-protected)

- `POST /dashboard/api/data-resolver` — proxies external devfile/resource URLs through a server-side allowlist

### WebSocket

- `GET /dashboard/api/namespace/:namespace/devworkspaces` (WebSocket upgrade) — real-time workspace status updates

## Security

- **SSRF protection**: the data resolver route validates all outbound URLs against an allowlist, blocks private IP ranges (RFC 1918, loopback, IPv4-mapped IPv6, link-local), and rejects redirects to blocked destinations.
- **Workspace storage**: every call uses the user token, except two read-only fallbacks with the dashboard service account: reading a StorageClass (`allowVolumeExpansion`) when the user may not, and reading the CheCluster default PVC strategy.
- **Rate limiting**: applied to API routes via `@fastify/rate-limit`.
- **Dependency pinning**: all transitive dependencies with known CVEs are pinned via `resolutions` in the root `package.json`.
- **Agent sandboxes**: the sandbox image always comes from cluster configuration (CheCluster `spec.agentSandbox.image`), never user input, and must be digest-pinned; every DevWorkspace operation uses the caller's token, so Kubernetes RBAC enforces sandbox ownership; the by-name routes verify the workload-kind attribute, so only agent sandboxes are addressable through them; the sandbox pod name is read from the annotation published by the DevWorkspace operator rather than from the terminal-relay request, but that annotation is writable by users holding DevWorkspace update rights, so the resolver validates its shape and the exec relay verifies pod ownership through the operator's labels before using the resolved name: the pod must carry the `controller.devfile.io/devworkspace_id` label and it must match the sandbox's DevWorkspace uid (the `controller.devfile.io/creator` label, when present, must match the caller) — pods without the operator's labels are refused; provider names are pass-through values validated syntactically only — authoritative validation happens at the gateway when the sandbox starts.

## Development

See [AGENTS.md](../AGENTS.md) for development commands and conventions.
