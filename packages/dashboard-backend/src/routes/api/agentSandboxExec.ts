/*
 * Copyright (c) 2018-2025 Red Hat, Inc.
 * This program and the accompanying materials are made
 * available under the terms of the Eclipse Public License 2.0
 * which is available at https://www.eclipse.org/legal/epl-2.0/
 *
 * SPDX-License-Identifier: EPL-2.0
 *
 * Contributors:
 *   Red Hat, Inc. - initial API and implementation
 */

import { randomUUID } from 'node:crypto';

import { FastifyInstance, FastifyRequest } from 'fastify';
import WebSocket from 'ws';

import { baseApiPath } from '@/constants/config';
import { isLocalRun } from '@/localRun';
import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import { getServiceAccountToken } from '@/routes/api/helpers/getServiceAccountToken';
import { resolveAgentSandboxExecConfig } from '@/services/agentSandbox/exec/execConfig';
import { assertAllowedExecUpgrade } from '@/services/agentSandbox/exec/execOriginAllowlist';
import {
  EXEC_DENIAL,
  ExecClientFrame,
  ExecCommand,
  ExecDenialCode,
  ExecServerFrame,
} from '@/services/agentSandbox/exec/execProtocol';
import { ExecSessionRegistry } from '@/services/agentSandbox/exec/execSessionRegistry';
import { startExecSupervision } from '@/services/agentSandbox/exec/execSessionSupervisor';
import {
  AgentSandboxClusterReader,
  AgentSandboxExecDeniedError,
  AgentSandboxExecTarget,
  resolveAgentSandboxExecTarget,
} from '@/services/agentSandbox/exec/execTargetResolver';
import {
  decodeExecCallerIdUnchecked,
  getExecConnectionToken,
} from '@/services/agentSandbox/exec/getExecConnectionToken';
import {
  createMockClusterReader,
  createMockTokenValidator,
  MockExecSession,
  startMockExecSession,
} from '@/services/agentSandbox/exec/mockExecPort';
import { isDns1123Label } from '@/services/agentSandbox/validation';
import { logger } from '@/utils/logger';

/**
 * The only query parameters an exec upgrade may carry. Anything else —
 * a `pod`, a `pod-name`, any future-looking variant — is refused, so a
 * client can never smuggle a hint about the exec target.
 */
const ALLOWED_QUERY_PARAMS = new Set(['namespace', 'sandboxName', 'command']);

/** The largest terminal dimension a resize frame may carry. */
const TERMINAL_DIMENSION_MAX = 1024;

/**
 * The largest `data` a single input frame may carry. The WebSocket
 * server already bounds the whole frame (see the plugin registration);
 * this second layer keeps a handler-level bound even if that one is
 * relaxed, and drops oversized frames without tearing the session down.
 */
const MAX_INPUT_FRAME_DATA_BYTES = 64 * 1024;

/** The caller and the sandbox an exec connection asks to attach to. */
export interface AgentSandboxExecRequest {
  callerId: string;
  namespace: string;
  sandboxName: string;
}

/** The collaborators an exec connection is served by, injectable for tests. */
export interface AgentSandboxExecDeps {
  /** Tracks live sessions and enforces the per-user cap and idle timeout. */
  registry: ExecSessionRegistry;
  /** Resolves the pod and container an exec connection attaches to. */
  resolveTarget(
    request: AgentSandboxExecRequest,
    reader: AgentSandboxClusterReader,
  ): Promise<AgentSandboxExecTarget>;
  /** Builds the cluster reader bound to the caller's token. */
  createReader(token: string): AgentSandboxClusterReader;
  /** Starts the exec session against the resolved target. */
  startExec(target: AgentSandboxExecTarget, command: ExecCommand): MockExecSession;
  /** Whether the caller's token is still valid, checked on every tick. */
  validateToken(token: string): boolean;
  /** The caller id the token's claims name, or undefined when they name none. */
  getCallerId(token: string): string | undefined;
  /**
   * Whether the agent sandbox feature is enabled in the cluster
   * configuration, checked per connection before anything else runs.
   */
  isFeatureEnabled(): Promise<boolean>;
  /** How often a supervised session is pinged and re-checked. */
  keepAliveIntervalMs: number;
}

/** The audit fields logged for a connection. Never terminal payload. */
interface AgentSandboxExecAuditContext {
  userId?: string;
  namespace?: string;
  sandboxName?: string;
  podName?: string;
  containerName?: string;
}

/**
 * KNOWN-OPEN, self-contained:
 * - The security review of the authentication and authorization path of
 *   this route is pending.
 * - In a multi-replica deployment, an exec connection must stay pinned to
 *   a single backend replica for its whole lifetime.
 *
 * Builds the exec connection handler from the given collaborators. The
 * handler is the whole relay: it refuses upgrades that carry no token, a
 * foreign origin, or no exec subprotocol; it takes the target from the
 * server-side resolution only (a client-named pod or container is refused
 * outright); and once the session runs, it relays frames both ways while
 * the supervisor keeps re-proving on every keep-alive tick that the
 * session may stay open.
 *
 * Every refusal is sent to the client as an `error` frame carrying the
 * machine-readable denial code, and the socket is closed with 1008. The
 * audit log records who connected to which sandbox — never what crosses
 * the terminal.
 *
 * @param deps the collaborators, injectable for tests
 * @returns the WebSocket handler of the exec route
 */
export function createAgentSandboxExecHandler(
  deps: AgentSandboxExecDeps,
): (ws: WebSocket, request: FastifyRequest) => void {
  return (ws: WebSocket, request: FastifyRequest): void => {
    void runConnection(ws, request).catch((error: unknown) => {
      // runConnection handles its own failures; this net only guards a
      // failure raised while tearing a failed connection down.
      logger.error(error, 'Agent sandbox exec: the connection could not be closed.');
    });
  };

  async function runConnection(ws: WebSocket, request: FastifyRequest): Promise<void> {
    // One unique id per connection: the registry refuses duplicates.
    const sessionId = randomUUID();
    const audit: AgentSandboxExecAuditContext = {};
    let session: MockExecSession | undefined;
    let stopSupervision: (() => void) | undefined;
    let connected = false;
    let finished = false;

    const send = (frame: ExecServerFrame): void => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(frame));
      }
    };

    // The single teardown path: stops supervision and frees the registry
    // slot. Safe to call more than once.
    const finish = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      stopSupervision?.();
      deps.registry.close(sessionId);
    };

    // Sends the denial frame, audits it, and closes the socket. Safe to
    // call more than once and after teardown.
    const deny = (code: ExecDenialCode, message: string): void => {
      if (finished) {
        return;
      }
      logger.info({ ...audit }, `Agent sandbox exec connection refused: ${code}.`);
      send({ op: 'error', code, message });
      finish();
      session?.close();
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1008);
      }
    };

    const logDisconnect = (): void => {
      if (!connected || finished) {
        return;
      }
      logger.info({ ...audit }, 'Agent sandbox exec connection closed.');
    };

    ws.on('close', () => {
      logDisconnect();
      finish();
      session?.close();
    });
    ws.on('error', (error: Error) => {
      logger.error(error, 'Agent sandbox exec: the connection failed.');
      logDisconnect();
      finish();
      session?.close();
    });
    ws.on('message', (data: WebSocket.Data) => {
      if (finished || session === undefined) {
        return;
      }
      const frame = parseClientFrame(data);
      if (!frame) {
        return;
      }
      switch (frame.op) {
        case 'input':
          session.write(frame.data);
          deps.registry.touch(sessionId);
          break;
        case 'resize':
          session.resize(frame.cols, frame.rows);
          break;
        case 'close':
          session.close();
          break;
      }
    });

    try {
      // The caller's token: the credential of every step that follows.
      const token = getExecConnectionToken(request);
      if (!token) {
        deny(EXEC_DENIAL.UNAUTHENTICATED, 'The exec connection must carry the caller token.');
        return;
      }
      // An invalid or expired token is refused here, at connect time —
      // not on the first supervision tick after the session is already
      // open.
      if (!deps.validateToken(token)) {
        deny(EXEC_DENIAL.UNAUTHENTICATED, 'The token of the exec connection is not valid.');
        return;
      }

      // The upgrade guard: the caller must be the dashboard's own site,
      // speaking the exec channel protocol.
      try {
        assertAllowedExecUpgrade(request);
      } catch (error) {
        if (error instanceof AgentSandboxExecDeniedError) {
          deny(error.code, error.message);
          return;
        }
        throw error;
      }

      // The query names a sandbox, never a pod or container: the target is
      // chosen by the server-side resolution only. Every parameter outside
      // the allowlist is refused — not just the obvious `pod` and
      // `container` spellings — so no variant can smuggle a target hint.
      const query = readQuery(request);
      for (const key of Object.keys(query)) {
        if (!ALLOWED_QUERY_PARAMS.has(key)) {
          deny(
            EXEC_DENIAL.CLIENT_TARGET_REFUSED,
            'The exec request may carry only the namespace, sandbox, and command parameters; the exec target is chosen by the server.',
          );
          return;
        }
      }
      const namespace = readStringParam(query, 'namespace');
      const sandboxName = readStringParam(query, 'sandboxName');
      const command = readStringParam(query, 'command');
      if (!namespace || !sandboxName || (command !== 'agent' && command !== 'shell')) {
        deny(
          EXEC_DENIAL.INVALID_REQUEST,
          'The exec request must name a namespace, a sandbox, and a command of "agent" or "shell".',
        );
        return;
      }
      // The same name rule the sibling REST routes enforce: a value that is
      // not a DNS-1123 label would only fail later, as an opaque apiserver
      // error, so it is refused here with a typed denial instead.
      if (!isDns1123Label(namespace) || !isDns1123Label(sandboxName)) {
        deny(
          EXEC_DENIAL.INVALID_REQUEST,
          'The namespace and the sandbox name must each be a DNS-1123 label (lowercase alphanumeric characters or "-", starting and ending with an alphanumeric, max 63 characters).',
        );
        return;
      }
      audit.namespace = namespace;
      audit.sandboxName = sandboxName;

      // The feature gate, checked per connection like the sibling mutation
      // routes check it per request: while the agent sandbox feature is
      // off in the cluster configuration, no exec connection is accepted.
      // A read that fails closes the connection too — the gate fails
      // closed.
      try {
        if (!(await deps.isFeatureEnabled())) {
          deny(
            EXEC_DENIAL.AGENT_SANDBOX_DISABLED,
            'The agent sandbox feature is disabled on this cluster (spec.agentSandbox.enabled).',
          );
          return;
        }
      } catch (error) {
        logger.error(error, 'Agent sandbox exec: reading the feature flag failed.');
        deny(EXEC_DENIAL.INTERNAL_ERROR, 'The agent sandbox feature flag could not be read.');
        return;
      }

      // The caller id the token claims.
      const callerId = deps.getCallerId(token);
      if (!callerId) {
        deny(
          EXEC_DENIAL.UNAUTHENTICATED,
          'The token of the exec connection does not name a caller.',
        );
        return;
      }
      audit.userId = callerId;

      // The session slot is reserved before the target is resolved, so the
      // per-user cap holds even while a resolution is in flight.
      try {
        deps.registry.open({
          userId: callerId,
          sessionId,
          touch: () => deps.registry.touch(sessionId),
          close: denialCode => deny(denialCode, describeTeardown(denialCode)),
        });
      } catch (error) {
        if (error instanceof AgentSandboxExecDeniedError) {
          deny(error.code, error.message);
          return;
        }
        throw error;
      }

      // The target is resolved with the caller's own reader, so every read
      // is subject to the caller's authorization.
      const reader = deps.createReader(token);
      let target: AgentSandboxExecTarget;
      try {
        target = await deps.resolveTarget({ callerId, namespace, sandboxName }, reader);
      } catch (error) {
        if (error instanceof AgentSandboxExecDeniedError) {
          deny(error.code, error.message);
          return;
        }
        logger.error(error, 'Agent sandbox exec: resolving the exec target failed.');
        deny(
          EXEC_DENIAL.INTERNAL_ERROR,
          'The exec target of the agent sandbox could not be resolved.',
        );
        return;
      }
      if (finished) {
        // The socket died while the target was being resolved.
        return;
      }
      audit.podName = target.podName;
      audit.containerName = target.containerName;

      // The session runs and its streams are wired to the socket.
      session = deps.startExec(target, command);
      // Outbound output counts as activity too: a session that streams a
      // long build log without any client keystroke must not idle out, so
      // every output frame restarts the idle window.
      session.onOutput((data: string) => {
        send({ op: 'output', data });
        deps.registry.touch(sessionId);
      });
      session.onExit((exitCode: number) => {
        if (finished) {
          return;
        }
        // A normal exit is a disconnect too: log it before finish() flips
        // the flags the disconnect log depends on.
        logDisconnect();
        send({ op: 'exit', exitCode });
        finish();
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1000);
        }
      });

      // Supervision re-proves the session on every keep-alive tick: the
      // token must still be valid and the re-resolved target must still be
      // the pod the session is attached to.
      stopSupervision = startExecSupervision(
        {
          sendKeepAlive: () => send({ op: 'keep-alive' }),
          close: denialCode => deny(denialCode, describeTeardown(denialCode)),
        },
        {
          currentPodName: target.podName,
          validateToken: () => deps.validateToken(token),
          reResolveTarget: () => deps.resolveTarget({ callerId, namespace, sandboxName }, reader),
          keepAliveIntervalMs: deps.keepAliveIntervalMs,
        },
      );

      connected = true;
      logger.info({ ...audit }, 'Agent sandbox exec connection opened.');
    } catch (error) {
      logger.error(error, 'Agent sandbox exec: the connection failed unexpectedly.');
      deny(EXEC_DENIAL.INTERNAL_ERROR, 'The exec connection failed unexpectedly.');
    }
  }
}

/** Reads the parsed query of an upgrade request as a string-valued record. */
function readQuery(request: FastifyRequest): Record<string, unknown> {
  const query: unknown = request.query;
  if (typeof query !== 'object' || query === null) {
    return {};
  }
  return query as Record<string, unknown>;
}

/** Reads a query parameter as a non-empty string, or undefined. */
function readStringParam(query: Record<string, unknown>, name: string): string | undefined {
  const value = query[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Parses a socket message into a client frame, or undefined when malformed. */
function parseClientFrame(data: WebSocket.Data): ExecClientFrame | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data.toString());
  } catch {
    return undefined;
  }
  return isExecClientFrame(parsed) ? parsed : undefined;
}

/**
 * Narrows an unknown value to a well-formed client frame. Malformed frames
 * are dropped by the caller: a frame the protocol does not define — or one
 * whose payload exceeds the bounds above — has no effect on the session.
 */
function isExecClientFrame(value: unknown): value is ExecClientFrame {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as { op?: unknown; data?: unknown; cols?: unknown; rows?: unknown };
  switch (record.op) {
    case 'input':
      return typeof record.data === 'string' && record.data.length <= MAX_INPUT_FRAME_DATA_BYTES;
    case 'resize':
      return isTerminalDimension(record.cols) && isTerminalDimension(record.rows);
    case 'close':
      return true;
    default:
      return false;
  }
}

/**
 * Whether a value is a terminal dimension a resize frame may carry: a
 * finite positive integer within the bound. Zero, negatives, fractions,
 * and infinities are never a terminal size.
 */
function isTerminalDimension(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= TERMINAL_DIMENSION_MAX
  );
}

/** The client-facing message of a teardown the server initiated. */
function describeTeardown(code: ExecDenialCode): string {
  switch (code) {
    case EXEC_DENIAL.IDLE_TIMEOUT:
      return 'The exec session stayed silent for too long and was closed.';
    case EXEC_DENIAL.TOKEN_EXPIRED:
      return 'The token of the exec connection is no longer valid.';
    case EXEC_DENIAL.SANDBOX_TARGET_CHANGED:
      return 'The exec target of the agent sandbox changed; the session was closed.';
    default:
      return 'The exec session was closed.';
  }
}

/**
 * The environment variable that force-enables the MOCK exec wiring outside
 * a local run. The mock wiring serves an effectively unauthenticated exec
 * endpoint (see the KNOWN-OPEN list on
 * {@link createDefaultAgentSandboxExecDeps}), so outside a local run it is
 * built only when this variable is explicitly set to "true" — a
 * deliberate operator action for isolated test deployments, never a
 * production configuration.
 */
export const ENV_ALLOW_MOCK = 'AGENT_SANDBOX_EXEC_ALLOW_MOCK';

/**
 * Builds the default collaborators from the environment: the registry
 * configured through the exec session variables, the target resolver, the
 * mock exec port, and the mock token validator.
 *
 * MOCK — swap-ready. Outside a local run this function REFUSES to build
 * the mock wiring unless {@link ENV_ALLOW_MOCK} is set to "true": the
 * mock wiring does not authenticate the caller (the token is only
 * decoded, never verified, and nothing sets the gateway session cookie),
 * so serving it outside a development environment would expose an
 * unauthenticated exec endpoint. The refusal terminates startup — the
 * operator must either fix the wiring or explicitly opt in.
 *
 * KNOWN-OPEN — the items that block swapping in the real wiring:
 * - the gateway's cookie bridge: nothing produces the
 *   `agent_sandbox_session` cookie the production path reads;
 * - signature/expiry/issuer/audience verification of the caller's token
 *   (today only the payload is decoded, and the mock validator checks
 *   the `exp` claim alone);
 * - the exec admission webhook and the live-cluster exec plumbing of the
 *   Kubernetes client (see the mock port module).
 *
 * Every mock collaborator logs a banner here, so a deployment that runs
 * the mock wiring is announced at startup.
 */
export function createDefaultAgentSandboxExecDeps(): AgentSandboxExecDeps {
  if (!isLocalRun() && process.env[ENV_ALLOW_MOCK] !== 'true') {
    throw new Error(
      `The agent sandbox exec route is wired to the MOCK cluster plumbing, which must not run outside a local development environment. ` +
        `Set LOCAL_RUN=true for local development, or set ${ENV_ALLOW_MOCK}=true to force-enable the mock wiring for an isolated test deployment (never production).`,
    );
  }
  logger.warn(
    'MOCK: the agent sandbox exec channel is served by mock cluster plumbing — the caller is not authenticated and no real cluster is contacted.',
  );
  const tokenValidator = createMockTokenValidator();
  const config = resolveAgentSandboxExecConfig(process.env);
  return {
    registry: new ExecSessionRegistry({
      maxSessionsPerUser: config.maxSessionsPerUser,
      idleTimeoutMs: config.idleTimeoutMs,
    }),
    resolveTarget: resolveAgentSandboxExecTarget,
    createReader: createMockClusterReader,
    startExec: startMockExecSession,
    validateToken: token => tokenValidator.isMockTokenNotExpired(token),
    getCallerId: decodeExecCallerIdUnchecked,
    isFeatureEnabled: async () => {
      // The same gate the sibling mutation routes use, read with the
      // service account's client so it works before the caller is known.
      const { serverConfigApi } = getDevWorkspaceClient(getServiceAccountToken());
      const cheCustomResource = await serverConfigApi.fetchCheCustomResource();
      return serverConfigApi.isAgentSandboxEnabled(cheCustomResource);
    },
    keepAliveIntervalMs: config.keepAliveIntervalMs,
  };
}

/**
 * Registers the exec channel: a dedicated WebSocket route, separate from
 * the object-watch channel. The handler is built here, at registration
 * time, so the mock-wiring refusal of
 * {@link createDefaultAgentSandboxExecDeps} fires when the route is
 * registered — loudly, at startup — rather than at module load.
 */
export function registerAgentSandboxExecRoute(instance: FastifyInstance): void {
  const handler = createAgentSandboxExecHandler(createDefaultAgentSandboxExecDeps());
  instance.register(async server => {
    server.get(`${baseApiPath}/agent-sandbox/exec`, { websocket: true }, handler);
  });
}
