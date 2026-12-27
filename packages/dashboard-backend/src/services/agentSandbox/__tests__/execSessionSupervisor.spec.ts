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

import { EXEC_DENIAL, ExecDenialCode } from '@/services/agentSandbox/exec/execProtocol';
import {
  DEFAULT_KEEP_ALIVE_INTERVAL_MS,
  ExecSupervisionDeps,
  startExecSupervision,
  SupervisedExecSession,
} from '@/services/agentSandbox/exec/execSessionSupervisor';
import { AgentSandboxExecTarget } from '@/services/agentSandbox/exec/execTargetResolver';

const TARGET: AgentSandboxExecTarget = {
  namespace: 'namespace-1',
  sandboxName: 'sandbox-1',
  podName: 'sandbox-pod-1',
  containerName: 'main',
  devWorkspaceUid: 'uid-1',
};

function buildSession(): SupervisedExecSession {
  return {
    sendKeepAlive: jest.fn<void, []>(),
    close: jest.fn<void, [ExecDenialCode]>(),
  };
}

function buildDeps(overrides: Partial<ExecSupervisionDeps> = {}): ExecSupervisionDeps {
  return {
    currentPodName: TARGET.podName,
    validateToken: (): boolean => true,
    reResolveTarget: (): Promise<AgentSandboxExecTarget> => Promise.resolve({ ...TARGET }),
    ...overrides,
  };
}

/** Lets already-queued promise continuations run without advancing the clock. */
async function flushPromises(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await Promise.resolve();
  }
}

describe('ExecSessionSupervisor', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('exposes the documented default keep-alive interval', () => {
    expect(DEFAULT_KEEP_ALIVE_INTERVAL_MS).toBe(30_000);
  });

  test('sends a keep-alive every interval and keeps the session open while the token is valid and the target is unchanged', async () => {
    const session = buildSession();
    const reResolveTarget = jest.fn(
      (): Promise<AgentSandboxExecTarget> => Promise.resolve({ ...TARGET }),
    );
    startExecSupervision(session, buildDeps({ reResolveTarget }));

    for (let round = 0; round < 3; round++) {
      await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    }
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(3);
    expect(reResolveTarget).toHaveBeenCalledTimes(3);
    expect(session.close).not.toHaveBeenCalled();
  });

  test('closes the session with token-expired when the token is no longer valid', async () => {
    const session = buildSession();
    const reResolveTarget = jest.fn(
      (): Promise<AgentSandboxExecTarget> => Promise.resolve({ ...TARGET }),
    );
    startExecSupervision(
      session,
      buildDeps({ validateToken: (): boolean => false, reResolveTarget }),
    );

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledWith(EXEC_DENIAL.TOKEN_EXPIRED);
    expect(reResolveTarget).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(5 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  test('closes the session with sandbox-target-changed when the re-resolved pod differs', async () => {
    const session = buildSession();
    startExecSupervision(
      session,
      buildDeps({
        reResolveTarget: (): Promise<AgentSandboxExecTarget> =>
          Promise.resolve({ ...TARGET, podName: 'sandbox-pod-2' }),
      }),
    );

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledWith(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);

    await jest.advanceTimersByTimeAsync(5 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
  });

  test('closes the session with sandbox-target-changed when the re-resolution fails', async () => {
    const session = buildSession();
    startExecSupervision(
      session,
      buildDeps({
        reResolveTarget: (): Promise<AgentSandboxExecTarget> =>
          Promise.reject(new Error('annotation disappeared')),
      }),
    );

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledWith(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);
  });

  test('a custom keepAliveIntervalMs changes the cadence', async () => {
    const session = buildSession();
    startExecSupervision(session, buildDeps({ keepAliveIntervalMs: 1000 }));

    await jest.advanceTimersByTimeAsync(999);
    expect(session.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(3000);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(4);
    expect(session.close).not.toHaveBeenCalled();
  });

  test('the stop function halts all ticks and is idempotent', async () => {
    const session = buildSession();
    const stop = startExecSupervision(session, buildDeps());

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);

    stop();
    stop();

    await jest.advanceTimersByTimeAsync(10 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(session.close).not.toHaveBeenCalled();
  });

  test('a slow re-resolve does not stack: at most one resolution runs at a time', async () => {
    const session = buildSession();
    let resolveTarget: ((target: AgentSandboxExecTarget) => void) | undefined;
    const reResolveTarget = jest.fn(
      (): Promise<AgentSandboxExecTarget> =>
        new Promise(resolve => {
          resolveTarget = resolve;
        }),
    );
    startExecSupervision(session, buildDeps({ reResolveTarget }));

    await jest.advanceTimersByTimeAsync(3 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(reResolveTarget).toHaveBeenCalledTimes(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(3);

    resolveTarget?.({ ...TARGET });
    await flushPromises();
    expect(reResolveTarget).toHaveBeenCalledTimes(2);
    expect(session.close).not.toHaveBeenCalled();

    resolveTarget?.({ ...TARGET });
    await flushPromises();
    expect(reResolveTarget).toHaveBeenCalledTimes(3);
    expect(session.close).not.toHaveBeenCalled();

    resolveTarget?.({ ...TARGET });
    await flushPromises();
    expect(reResolveTarget).toHaveBeenCalledTimes(3);
    expect(session.close).not.toHaveBeenCalled();
  });

  test('a throwing session.close during a tick is contained and stops supervision fail-closed', async () => {
    const session = buildSession();
    session.close = jest.fn<void, [ExecDenialCode]>(() => {
      throw new Error('socket already gone');
    });
    startExecSupervision(session, buildDeps({ validateToken: (): boolean => false }));

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(5 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  test('a throwing sendKeepAlive is contained and closes the session fail-closed', async () => {
    const session = buildSession();
    session.sendKeepAlive = jest.fn<void, []>(() => {
      throw new Error('stream is broken');
    });
    startExecSupervision(session, buildDeps());

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledWith(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);

    await jest.advanceTimersByTimeAsync(5 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  test('a throwing session.close during a failed re-resolve leaves no unhandled rejection and stops supervision', async () => {
    const session = buildSession();
    session.close = jest.fn<void, [ExecDenialCode]>(() => {
      throw new Error('close failed');
    });
    startExecSupervision(
      session,
      buildDeps({
        reResolveTarget: (): Promise<AgentSandboxExecTarget> =>
          Promise.reject(new Error('annotation disappeared')),
      }),
    );

    const unhandled: unknown[] = [];
    const onUnhandledRejection = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandledRejection);
    try {
      await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
      await flushPromises();
      await flushPromises();
      expect(unhandled).toEqual([]);
      expect(session.close).toHaveBeenCalledTimes(1);
      expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(5 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
      expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
      expect(session.close).toHaveBeenCalledTimes(1);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });

  test('a non-positive keepAliveIntervalMs falls back to the default interval', async () => {
    const zeroSession = buildSession();
    startExecSupervision(zeroSession, buildDeps({ keepAliveIntervalMs: 0 }));

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS - 1);
    expect(zeroSession.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(zeroSession.sendKeepAlive).toHaveBeenCalledTimes(1);

    const negativeSession = buildSession();
    startExecSupervision(negativeSession, buildDeps({ keepAliveIntervalMs: -100 }));

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS - 1);
    expect(negativeSession.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(negativeSession.sendKeepAlive).toHaveBeenCalledTimes(1);
  });

  test('a fractional keepAliveIntervalMs falls back to the default interval', async () => {
    const session = buildSession();
    startExecSupervision(session, buildDeps({ keepAliveIntervalMs: 1.5 }));

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS - 1);
    expect(session.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
  });

  test('a re-resolution that lands after the session was stopped is ignored and ticks stay halted', async () => {
    const session = buildSession();
    let resolveTarget: ((target: AgentSandboxExecTarget) => void) | undefined;
    const stop = startExecSupervision(
      session,
      buildDeps({
        reResolveTarget: (): Promise<AgentSandboxExecTarget> =>
          new Promise(resolve => {
            resolveTarget = resolve;
          }),
      }),
    );

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    stop();

    resolveTarget?.({ ...TARGET, podName: 'sandbox-pod-2' });
    await flushPromises();
    expect(session.close).not.toHaveBeenCalled();

    resolveTarget?.({ ...TARGET });
    await flushPromises();
    expect(session.close).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(5 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(session.close).not.toHaveBeenCalled();
  });

  test('a re-resolution that lands after the session was closed does not close it a second time', async () => {
    const session = buildSession();
    let resolveTarget: ((target: AgentSandboxExecTarget) => void) | undefined;
    const validateToken = jest.fn<boolean, []>();
    validateToken.mockReturnValueOnce(true).mockReturnValueOnce(false);
    startExecSupervision(
      session,
      buildDeps({
        validateToken,
        reResolveTarget: (): Promise<AgentSandboxExecTarget> =>
          new Promise(resolve => {
            resolveTarget = resolve;
          }),
      }),
    );

    await jest.advanceTimersByTimeAsync(2 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledWith(EXEC_DENIAL.TOKEN_EXPIRED);

    resolveTarget?.({ ...TARGET, podName: 'sandbox-pod-2' });
    await flushPromises();
    expect(session.close).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(5 * DEFAULT_KEEP_ALIVE_INTERVAL_MS);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(2);
  });
});

describe('ExecSessionSupervisor environment override', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
    jest.useFakeTimers();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.useRealTimers();
  });

  function loadSupervisor(): typeof import('@/services/agentSandbox/exec/execSessionSupervisor') {
    return jest.requireActual<typeof import('@/services/agentSandbox/exec/execSessionSupervisor')>(
      '@/services/agentSandbox/exec/execSessionSupervisor',
    );
  }

  test('AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS overrides the default when a positive integer', async () => {
    process.env.AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS = '1000';
    const { startExecSupervision: startWithEnv } = loadSupervisor();
    const session = buildSession();
    startWithEnv(session, buildDeps());

    await jest.advanceTimersByTimeAsync(999);
    expect(session.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
  });

  test('a zero value falls back to the default interval', async () => {
    process.env.AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS = '0';
    const { startExecSupervision: startWithEnv } = loadSupervisor();
    const session = buildSession();
    startWithEnv(session, buildDeps());

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS - 1);
    expect(session.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
  });

  test('a negative value falls back to the default interval', async () => {
    process.env.AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS = '-5000';
    const { startExecSupervision: startWithEnv } = loadSupervisor();
    const session = buildSession();
    startWithEnv(session, buildDeps());

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS - 1);
    expect(session.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
  });

  test('a non-numeric value falls back to the default interval', async () => {
    process.env.AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS = 'soon';
    const { startExecSupervision: startWithEnv } = loadSupervisor();
    const session = buildSession();
    startWithEnv(session, buildDeps());

    await jest.advanceTimersByTimeAsync(DEFAULT_KEEP_ALIVE_INTERVAL_MS - 1);
    expect(session.sendKeepAlive).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(session.sendKeepAlive).toHaveBeenCalledTimes(1);
  });
});
