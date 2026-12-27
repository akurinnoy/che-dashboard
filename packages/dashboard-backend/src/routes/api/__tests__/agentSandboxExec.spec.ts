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

import { V1alpha2DevWorkspace } from '@devfile/api';
import {
  AGENT_SANDBOX_POD_ANNOTATION,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
} from '@eclipse-che/common';
import { V1Pod } from '@kubernetes/client-node';
import EventEmitter from 'events';
import { FastifyRequest } from 'fastify';
import WebSocket from 'ws';

import {
  AgentSandboxExecDeps,
  createAgentSandboxExecHandler,
  createDefaultAgentSandboxExecDeps,
} from '@/routes/api/agentSandboxExec';
import {
  EXEC_DENIAL,
  EXEC_SUBPROTOCOL,
  ExecDenialCode,
  ExecServerFrame,
} from '@/services/agentSandbox/exec/execProtocol';
import { ExecSessionRegistry } from '@/services/agentSandbox/exec/execSessionRegistry';
import {
  AgentSandboxClusterReader,
  AgentSandboxExecTarget,
  resolveAgentSandboxExecTarget,
} from '@/services/agentSandbox/exec/execTargetResolver';
import { decodeExecCallerIdUnchecked } from '@/services/agentSandbox/exec/getExecConnectionToken';
import { MockExecSession, startMockExecSession } from '@/services/agentSandbox/exec/mockExecPort';
import { logger } from '@/utils/logger';

const CALLER_ID = 'user-1';
const NAMESPACE = 'user-dev';
const SANDBOX_NAME = 'my-agent';
const POD_NAME = 'sandbox-pod-1234';
const OTHER_POD_NAME = 'sandbox-pod-5678';
const DEVWORKSPACE_UID = 'dw-uid-1';
// The idle and keep-alive windows are set apart, so each timer test can
// advance past one boundary without crossing the other.
const IDLE_TIMEOUT_MS = 60_000;
const KEEP_ALIVE_INTERVAL_MS = 5_000;
const SUPERVISION_SILENCE_MS = 600_000;
const SENSITIVE_INPUT = 'top-secret-terminal-input';

/** Shaped like the dashboard client's wrapped API errors: an Error with a statusCode. */
class ReaderError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ReaderError';
  }
}

/** Encodes a JWT whose payload carries the given claims. */
function buildJwt(payload: Record<string, unknown>): string {
  const encodeSegment = (value: object): string =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  return `${encodeSegment({ alg: 'none', typ: 'JWT' })}.${encodeSegment(payload)}.mock-signature`;
}

const TOKEN = buildJwt({ preferred_username: CALLER_ID });

function buildDevWorkspace(overrides?: {
  annotations?: { [key: string]: string };
  workloadKind?: string;
}): V1alpha2DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: SANDBOX_NAME,
      namespace: NAMESPACE,
      uid: DEVWORKSPACE_UID,
      annotations: overrides?.annotations ?? { [AGENT_SANDBOX_POD_ANNOTATION]: POD_NAME },
    },
    spec: {
      started: true,
      template: {
        attributes: {
          [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]:
            overrides?.workloadKind ?? AGENT_SANDBOX_WORKLOAD_KIND,
        },
        components: [],
      },
    },
  };
}

function buildPod(podName: string = POD_NAME): V1Pod {
  return {
    metadata: {
      name: podName,
      // The labels the DevWorkspace operator stamps on the pod; the
      // resolver's fail-closed cross-check requires the matching pair.
      labels: {
        'controller.devfile.io/devworkspace_id': DEVWORKSPACE_UID,
        'controller.devfile.io/creator': CALLER_ID,
      },
    },
    spec: { containers: [{ name: 'main' }] },
  };
}

type MockSocket = EventEmitter & {
  send: jest.Mock<void, [string]>;
  close: jest.Mock<void, [number]>;
  readyState: number;
};

function buildSocket(): MockSocket {
  return Object.assign(new EventEmitter(), {
    send: jest.fn<void, [string]>(),
    close: jest.fn<void, [number]>(),
    readyState: 1, // WebSocket.OPEN
  });
}

interface RequestOptions {
  headers?: Record<string, string | undefined>;
  query?: Record<string, string>;
}

function buildRequest(options: RequestOptions = {}): FastifyRequest {
  const headers: Record<string, string | undefined> = {
    host: 'che.example',
    origin: 'https://che.example',
    'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    authorization: `Bearer ${TOKEN}`,
    ...options.headers,
  };
  const query: Record<string, string> = {
    namespace: NAMESPACE,
    sandboxName: SANDBOX_NAME,
    command: 'shell',
    ...options.query,
  };
  return { headers, query } as unknown as FastifyRequest;
}

interface HandlerHarness {
  handler: (ws: WebSocket, request: FastifyRequest) => void;
  deps: AgentSandboxExecDeps;
  getDevWorkspace: jest.Mock<Promise<V1alpha2DevWorkspace>, [string, string]>;
  getPod: jest.Mock<Promise<V1Pod>, [string, string]>;
  startExec: jest.Mock<
    MockExecSession,
    [AgentSandboxExecTarget, Parameters<typeof startMockExecSession>[1]]
  >;
}

function buildHarness(overrides: Partial<AgentSandboxExecDeps> = {}): HandlerHarness {
  const getDevWorkspace = jest.fn<Promise<V1alpha2DevWorkspace>, [string, string]>();
  const getPod = jest.fn<Promise<V1Pod>, [string, string]>();
  const reader: AgentSandboxClusterReader = { getDevWorkspace, getPod };
  const startExec = jest.fn<MockExecSession, [AgentSandboxExecTarget, ExecCommandOfStartExec]>(
    (target, command) => startMockExecSession(target, command),
  );
  const deps: AgentSandboxExecDeps = {
    registry: new ExecSessionRegistry({ idleTimeoutMs: IDLE_TIMEOUT_MS }),
    resolveTarget: resolveAgentSandboxExecTarget,
    createReader: () => reader,
    startExec,
    validateToken: (): boolean => true,
    getCallerId: decodeExecCallerIdUnchecked,
    isFeatureEnabled: (): Promise<boolean> => Promise.resolve(true),
    keepAliveIntervalMs: KEEP_ALIVE_INTERVAL_MS,
    ...overrides,
  };
  return {
    handler: createAgentSandboxExecHandler(deps),
    deps,
    getDevWorkspace,
    getPod,
    startExec,
  };
}

type ExecCommandOfStartExec = Parameters<typeof startMockExecSession>[1];

function setupHappyPath(
  getDevWorkspace: jest.Mock<Promise<V1alpha2DevWorkspace>, [string, string]>,
  getPod: jest.Mock<Promise<V1Pod>, [string, string]>,
): void {
  getDevWorkspace.mockResolvedValue(buildDevWorkspace());
  getPod.mockResolvedValue(buildPod());
}

/** Lets already-queued promise continuations run without advancing the clock. */
async function flushPromises(): Promise<void> {
  for (let round = 0; round < 10; round++) {
    await Promise.resolve();
  }
}

function sentFrames(socket: MockSocket): ExecServerFrame[] {
  const frames: ExecServerFrame[] = [];
  for (const call of socket.send.mock.calls) {
    const parsed: unknown = JSON.parse(call[0]);
    frames.push(parsed as ExecServerFrame);
  }
  return frames;
}

function sentOutputData(socket: MockSocket): string[] {
  const data: string[] = [];
  for (const frame of sentFrames(socket)) {
    if (frame.op === 'output') {
      data.push(frame.data);
    }
  }
  return data;
}

interface SentDenial {
  code: ExecDenialCode;
  message: string;
}

function sentDenial(socket: MockSocket): SentDenial | undefined {
  for (const frame of sentFrames(socket)) {
    if (frame.op === 'error') {
      return { code: frame.code, message: frame.message };
    }
  }
  return undefined;
}

function sentExitCodes(socket: MockSocket): number[] {
  const codes: number[] = [];
  for (const frame of sentFrames(socket)) {
    if (frame.op === 'exit') {
      codes.push(frame.exitCode);
    }
  }
  return codes;
}

function hasKeepAliveFrame(socket: MockSocket): boolean {
  return sentFrames(socket).some(frame => frame.op === 'keep-alive');
}

/** Collects every logger call of the auto-mocked logger, for the no-payload check. */
function allLoggedCalls(): unknown[][] {
  const mocked = logger as unknown as {
    info: jest.Mock;
    error: jest.Mock;
    warn: jest.Mock;
    debug: jest.Mock;
  };
  return [
    ...mocked.info.mock.calls,
    ...mocked.error.mock.calls,
    ...mocked.warn.mock.calls,
    ...mocked.debug.mock.calls,
  ];
}

describe('Agent sandbox exec route handler', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  test('opens a session, streams the banner, and relays input, resize and close frames', async () => {
    const harness = buildHarness();
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    // The mock banner names the resolved pod and container.
    expect(sentOutputData(socket)).toHaveLength(1);
    expect(sentOutputData(socket)[0]).toContain(POD_NAME);
    expect(sentOutputData(socket)[0]).toContain('main');
    expect(harness.startExec).toHaveBeenCalledWith(
      expect.objectContaining({ podName: POD_NAME, containerName: 'main' }),
      'shell',
    );

    // Input frames reach the exec session and are echoed back as output.
    socket.emit('message', JSON.stringify({ op: 'input', data: 'echo-me' }));
    expect(sentOutputData(socket)).toHaveLength(2);
    expect(sentOutputData(socket)[1]).toBe('echo-me');

    // Resize and close frames reach the exec session, not just the socket.
    const session = harness.startExec.mock.results[0].value;
    const resizeSpy = jest.spyOn(session, 'resize');
    const closeSpy = jest.spyOn(session, 'close');
    socket.emit('message', JSON.stringify({ op: 'resize', cols: 120, rows: 40 }));
    expect(resizeSpy).toHaveBeenCalledWith(120, 40);

    socket.emit('message', JSON.stringify({ op: 'close' }));
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(sentExitCodes(socket)).toEqual([0]);
    expect(socket.close).toHaveBeenCalledWith(1000);
  });

  test('refuses an upgrade without a token with unauthenticated and closes 1008', async () => {
    const harness = buildHarness();
    const socket = buildSocket();

    harness.handler(
      socket as unknown as WebSocket,
      buildRequest({ headers: { authorization: undefined } }),
    );
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.UNAUTHENTICATED);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(harness.getDevWorkspace).not.toHaveBeenCalled();
  });

  test('refuses a foreign origin with origin-rejected', async () => {
    const harness = buildHarness();
    const socket = buildSocket();

    harness.handler(
      socket as unknown as WebSocket,
      buildRequest({ headers: { origin: 'https://evil.example' } }),
    );
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.ORIGIN_REJECTED);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(harness.getDevWorkspace).not.toHaveBeenCalled();
  });

  test('refuses an upgrade without the exec subprotocol with subprotocol-rejected', async () => {
    const harness = buildHarness();
    const socket = buildSocket();

    harness.handler(
      socket as unknown as WebSocket,
      buildRequest({ headers: { 'sec-websocket-protocol': undefined } }),
    );
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.SUBPROTOCOL_REJECTED);
    expect(socket.close).toHaveBeenCalledWith(1008);
  });

  test.each([['pod'], ['container']])(
    'refuses a client-supplied %s query parameter with client-target-refused and never resolves',
    async (param: string) => {
      const harness = buildHarness();
      const socket = buildSocket();

      harness.handler(
        socket as unknown as WebSocket,
        buildRequest({ query: { [param]: 'client-picked-pod' } }),
      );
      await flushPromises();

      expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.CLIENT_TARGET_REFUSED);
      expect(socket.close).toHaveBeenCalledWith(1008);
      // A client-supplied target can never be selected: the resolver is not
      // even invoked.
      expect(harness.getDevWorkspace).not.toHaveBeenCalled();
    },
  );

  test.each([['podName'], ['pod-name'], ['extra']])(
    'refuses any unknown %s query parameter with client-target-refused',
    async (param: string) => {
      const harness = buildHarness();
      const socket = buildSocket();

      harness.handler(
        socket as unknown as WebSocket,
        buildRequest({ query: { [param]: 'some-value' } }),
      );
      await flushPromises();

      expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.CLIENT_TARGET_REFUSED);
      expect(socket.close).toHaveBeenCalledWith(1008);
      expect(harness.getDevWorkspace).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['an unknown command', { command: 'vi' }],
    ['a missing command', { command: '' }],
    ['a missing namespace', { namespace: '' }],
    ['a missing sandbox name', { sandboxName: '' }],
  ])(
    'refuses %s with invalid-request before any cluster access',
    async (_label: string, query: Record<string, string>) => {
      const harness = buildHarness();
      const socket = buildSocket();

      harness.handler(socket as unknown as WebSocket, buildRequest({ query }));
      await flushPromises();

      expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.INVALID_REQUEST);
      expect(socket.close).toHaveBeenCalledWith(1008);
      expect(harness.getDevWorkspace).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['an invalid sandbox name', { sandboxName: 'Not_A_Valid_Name' }],
    ['an invalid namespace', { namespace: 'Not_A_Valid_Namespace' }],
  ])(
    'refuses %s with invalid-request before any cluster access',
    async (_label: string, query: Record<string, string>) => {
      const harness = buildHarness();
      setupHappyPath(harness.getDevWorkspace, harness.getPod);
      const socket = buildSocket();

      harness.handler(socket as unknown as WebSocket, buildRequest({ query }));
      await flushPromises();

      expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.INVALID_REQUEST);
      expect(socket.close).toHaveBeenCalledWith(1008);
      expect(harness.getDevWorkspace).not.toHaveBeenCalled();
    },
  );

  test('refuses an invalid or expired token with unauthenticated at connect time', async () => {
    const harness = buildHarness({ validateToken: (): boolean => false });
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.UNAUTHENTICATED);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(harness.getDevWorkspace).not.toHaveBeenCalled();
  });

  test('refuses with agent-sandbox-disabled while the feature flag is off', async () => {
    const harness = buildHarness({
      isFeatureEnabled: (): Promise<boolean> => Promise.resolve(false),
    });
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.AGENT_SANDBOX_DISABLED);
    expect(socket.close).toHaveBeenCalledWith(1008);
    // The gate holds before any cluster access and before a session slot
    // is reserved.
    expect(harness.getDevWorkspace).not.toHaveBeenCalled();
    expect(harness.deps.registry.countForUser(CALLER_ID)).toBe(0);
  });

  test('maps a failing feature-flag read to internal-error', async () => {
    const harness = buildHarness({
      isFeatureEnabled: (): Promise<boolean> => Promise.reject(new Error('config read failed')),
    });
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.INTERNAL_ERROR);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(harness.getDevWorkspace).not.toHaveBeenCalled();
  });

  test('maps a forbidden DevWorkspace read to forbidden', async () => {
    const harness = buildHarness();
    harness.getDevWorkspace.mockRejectedValue(new ReaderError(403, 'forbidden'));
    const socket = buildSocket();

    // The cross-namespace attempt is rejected by the reader's own
    // authorization: the resolver only ever reads the requested namespace.
    harness.handler(
      socket as unknown as WebSocket,
      buildRequest({ query: { namespace: 'other-ns' } }),
    );
    await flushPromises();

    expect(harness.getDevWorkspace).toHaveBeenCalledWith('other-ns', SANDBOX_NAME);
    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.FORBIDDEN);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(harness.getPod).not.toHaveBeenCalled();
  });

  test('maps an unexpected resolver failure at connect time to internal-error', async () => {
    const harness = buildHarness({
      resolveTarget: (): Promise<AgentSandboxExecTarget> =>
        Promise.reject(new Error('the cluster reader exploded')),
    });
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.INTERNAL_ERROR);
    expect(socket.close).toHaveBeenCalledWith(1008);
  });

  test('maps an unexpected failure outside the guarded steps to internal-error', async () => {
    const harness = buildHarness({
      getCallerId: (): string => {
        throw new Error('the token introspection exploded');
      },
    });
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.INTERNAL_ERROR);
    expect(socket.close).toHaveBeenCalledWith(1008);
  });

  test('maps a missing pod annotation to still-provisioning', async () => {
    const harness = buildHarness();
    harness.getDevWorkspace.mockResolvedValue(buildDevWorkspace({ annotations: {} }));
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.STILL_PROVISIONING);
    expect(socket.close).toHaveBeenCalledWith(1008);
  });

  test('maps a supervisor pod annotation to supervisor-target-refused', async () => {
    const harness = buildHarness();
    harness.getDevWorkspace.mockResolvedValue(
      buildDevWorkspace({ annotations: { [AGENT_SANDBOX_POD_ANNOTATION]: 'os-supervisor-xyz' } }),
    );
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.SUPERVISOR_TARGET_REFUSED);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(harness.getPod).not.toHaveBeenCalled();
  });

  test('refuses with session-limit-reached when the user already holds the cap', async () => {
    const harness = buildHarness();
    for (let index = 0; index < 2; index++) {
      harness.deps.registry.open({
        userId: CALLER_ID,
        sessionId: `filler-${index}`,
        touch: jest.fn(),
        close: jest.fn(),
      });
    }
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.SESSION_LIMIT_REACHED);
    expect(socket.close).toHaveBeenCalledWith(1008);
    // The cap is enforced before the target is resolved.
    expect(harness.getDevWorkspace).not.toHaveBeenCalled();

    harness.deps.registry.close('filler-0');
    harness.deps.registry.close('filler-1');
  });

  test('tears the session down with sandbox-target-changed when the annotation changes', async () => {
    jest.useFakeTimers();
    const harness = buildHarness();
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();
    expect(sentOutputData(socket)).toHaveLength(1);

    // The pod annotation changes between keep-alive ticks.
    harness.getDevWorkspace.mockResolvedValue(
      buildDevWorkspace({ annotations: { [AGENT_SANDBOX_POD_ANNOTATION]: OTHER_POD_NAME } }),
    );
    harness.getPod.mockResolvedValue(buildPod(OTHER_POD_NAME));

    await jest.advanceTimersByTimeAsync(KEEP_ALIVE_INTERVAL_MS);

    const frames = sentFrames(socket);
    const keepAliveIndex = frames.findIndex(frame => frame.op === 'keep-alive');
    expect(keepAliveIndex).toBeGreaterThanOrEqual(0);
    const denial = sentDenial(socket);
    expect(denial?.code).toBe(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);
    expect(frames.findIndex(frame => frame.op === 'error')).toBeGreaterThan(keepAliveIndex);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(harness.getDevWorkspace).toHaveBeenCalledTimes(2);
  });

  test('tears the session down with token-expired when the token dies at the tick', async () => {
    jest.useFakeTimers();
    // The token is valid at connect time and dies before the first tick:
    // only the supervision check can catch it now.
    let tokenValid = true;
    const harness = buildHarness({ validateToken: (): boolean => tokenValid });
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    tokenValid = false;
    await jest.advanceTimersByTimeAsync(KEEP_ALIVE_INTERVAL_MS);

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.TOKEN_EXPIRED);
    expect(socket.close).toHaveBeenCalledWith(1008);
    // The token check runs before the re-resolution.
    expect(harness.getDevWorkspace).toHaveBeenCalledTimes(1);
  });

  test('closes a silent session with idle-timeout and frees the slot', async () => {
    jest.useFakeTimers();
    const harness = buildHarness({ keepAliveIntervalMs: SUPERVISION_SILENCE_MS });
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    await jest.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS);

    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.IDLE_TIMEOUT);
    expect(socket.close).toHaveBeenCalledWith(1008);
    expect(hasKeepAliveFrame(socket)).toBe(false);
    expect(harness.deps.registry.countForUser(CALLER_ID)).toBe(0);
  });

  test('keeps a session alive across the idle window while output streams', async () => {
    jest.useFakeTimers();
    const session = startMockExecSession(
      {
        namespace: NAMESPACE,
        sandboxName: SANDBOX_NAME,
        podName: POD_NAME,
        containerName: 'main',
        devWorkspaceUid: DEVWORKSPACE_UID,
      },
      'shell',
    );
    let emitOutput: ((data: string) => void) | undefined;
    const sessionHandle: MockExecSession = {
      ...session,
      onOutput: (cb: (data: string) => void): void => {
        emitOutput = cb;
      },
    };
    const harness = buildHarness({
      keepAliveIntervalMs: SUPERVISION_SILENCE_MS,
      startExec: (): MockExecSession => sessionHandle,
    });
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();
    expect(emitOutput).toBeDefined();

    // Output frames keep arriving without any client input, in slices
    // shorter than the idle window: the session must survive several idle
    // windows of pure streaming.
    for (let round = 0; round < 3; round++) {
      await jest.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS - 1000);
      emitOutput?.(`streamed output ${round}`);
    }
    expect(sentDenial(socket)).toBeUndefined();
    expect(harness.deps.registry.countForUser(CALLER_ID)).toBe(1);

    // Silence, and only silence, times the session out.
    await jest.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS);
    expect(sentDenial(socket)?.code).toBe(EXEC_DENIAL.IDLE_TIMEOUT);
  });

  test.each([
    ['zero columns', { op: 'resize', cols: 0, rows: 40 }],
    ['negative rows', { op: 'resize', cols: 120, rows: -1 }],
    ['fractional columns', { op: 'resize', cols: 120.5, rows: 40 }],
    ['oversized columns', { op: 'resize', cols: 5000, rows: 40 }],
  ])('drops a resize frame with %s instead of forwarding it', async (_label, frame) => {
    const harness = buildHarness();
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();
    const session = harness.startExec.mock.results[0].value;
    const resizeSpy = jest.spyOn(session, 'resize');

    socket.emit('message', JSON.stringify(frame));

    expect(resizeSpy).not.toHaveBeenCalled();
    // The session itself stays alive: a malformed frame is dropped, not
    // punished with a teardown.
    expect(sentDenial(socket)).toBeUndefined();
    expect(harness.deps.registry.countForUser(CALLER_ID)).toBe(1);
  });

  test('drops a resize frame whose rows overflow to infinity instead of forwarding it', async () => {
    const harness = buildHarness();
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();
    const session = harness.startExec.mock.results[0].value;
    const resizeSpy = jest.spyOn(session, 'resize');

    // Sent as raw JSON text: a JS number literal this large loses
    // precision, and only the JSON parser produces the Infinity that the
    // dimension guard must reject.
    socket.emit('message', '{"op":"resize","cols":120,"rows":1e400}');

    expect(resizeSpy).not.toHaveBeenCalled();
    expect(sentDenial(socket)).toBeUndefined();
    expect(harness.deps.registry.countForUser(CALLER_ID)).toBe(1);
  });

  test('drops an input frame whose data exceeds the input cap instead of forwarding it', async () => {
    const harness = buildHarness();
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();
    const writeSpy = jest.spyOn(harness.startExec.mock.results[0].value, 'write');

    const oversized = JSON.stringify({ op: 'input', data: 'x'.repeat(200 * 1024) });
    socket.emit('message', oversized);

    expect(writeSpy).not.toHaveBeenCalled();
    expect(sentDenial(socket)).toBeUndefined();
    expect(harness.deps.registry.countForUser(CALLER_ID)).toBe(1);
  });

  test('logs the disconnect when the process exits normally', async () => {
    const harness = buildHarness();
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    socket.emit('message', JSON.stringify({ op: 'close' }));

    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: CALLER_ID,
        namespace: NAMESPACE,
        sandboxName: SANDBOX_NAME,
        podName: POD_NAME,
        containerName: 'main',
      }),
      expect.stringContaining('closed'),
    );
  });

  test('logs connect, disconnect and denial with the audit fields and no terminal payload', async () => {
    const harness = buildHarness();
    setupHappyPath(harness.getDevWorkspace, harness.getPod);
    const socket = buildSocket();

    harness.handler(socket as unknown as WebSocket, buildRequest());
    await flushPromises();

    socket.emit('message', JSON.stringify({ op: 'input', data: SENSITIVE_INPUT }));
    socket.emit('close');

    // A denied connection attempt on the same harness.
    harness.getDevWorkspace.mockRejectedValue(new ReaderError(403, 'forbidden'));
    const deniedSocket = buildSocket();
    harness.handler(deniedSocket as unknown as WebSocket, buildRequest());
    await flushPromises();

    const auditFields = {
      userId: CALLER_ID,
      namespace: NAMESPACE,
      sandboxName: SANDBOX_NAME,
      podName: POD_NAME,
      containerName: 'main',
    };
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining(auditFields),
      expect.stringContaining('opened'),
    );
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining(auditFields),
      expect.stringContaining('closed'),
    );
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: CALLER_ID,
        namespace: NAMESPACE,
        sandboxName: SANDBOX_NAME,
      }),
      expect.stringContaining(EXEC_DENIAL.FORBIDDEN),
    );

    // Terminal payload never reaches any log line.
    expect(JSON.stringify(allLoggedCalls())).not.toContain(SENSITIVE_INPUT);
  });
});

describe('createDefaultAgentSandboxExecDeps mock tripwire', () => {
  const originalLocalRun = process.env['LOCAL_RUN'];
  const originalAllowMock = process.env['AGENT_SANDBOX_EXEC_ALLOW_MOCK'];

  afterEach(() => {
    if (originalLocalRun === undefined) {
      delete process.env['LOCAL_RUN'];
    } else {
      process.env['LOCAL_RUN'] = originalLocalRun;
    }
    if (originalAllowMock === undefined) {
      delete process.env['AGENT_SANDBOX_EXEC_ALLOW_MOCK'];
    } else {
      process.env['AGENT_SANDBOX_EXEC_ALLOW_MOCK'] = originalAllowMock;
    }
    jest.clearAllMocks();
  });

  test('refuses the mock wiring outside a local run without the override', () => {
    delete process.env['LOCAL_RUN'];
    delete process.env['AGENT_SANDBOX_EXEC_ALLOW_MOCK'];

    expect(() => createDefaultAgentSandboxExecDeps()).toThrow(/AGENT_SANDBOX_EXEC_ALLOW_MOCK/);
  });

  test('builds the mock wiring on a local run and logs the mock banner', () => {
    process.env['LOCAL_RUN'] = 'true';

    const deps = createDefaultAgentSandboxExecDeps();

    expect(deps.registry).toBeDefined();
    expect(deps.keepAliveIntervalMs).toBeGreaterThan(0);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('MOCK'));
  });

  test('builds the mock wiring outside a local run when the override is set, and logs the banner', () => {
    delete process.env['LOCAL_RUN'];
    process.env['AGENT_SANDBOX_EXEC_ALLOW_MOCK'] = 'true';

    const deps = createDefaultAgentSandboxExecDeps();

    expect(deps.registry).toBeDefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('MOCK'));
  });
});
